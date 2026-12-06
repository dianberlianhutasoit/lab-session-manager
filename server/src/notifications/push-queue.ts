import { FieldValue, type Firestore, type Transaction } from 'firebase-admin/firestore';

interface PushMessage {
  userId: string;
  title: string;
  body: string;
  data: Record<string, string>;
}

export const PUSH_JOBS = 'push_jobs';
const PUSH_URL = 'https://exp.host/--/api/v2/push';
const LEASE_MS = 60_000;
const MAX_TRIES = 5;
const POLL_INTERVAL_MS = 15_000;
const PROVIDER_CODES = new Set([
  'DeviceNotRegistered', 'MessageTooBig', 'MessageRateExceeded', 'MismatchSenderId',
  'InvalidCredentials', 'InvalidProviderToken', 'ExpoError', 'UNAUTHORIZED',
]);

class ExpoPushError extends Error {
  constructor(readonly httpStatus?: number, readonly providerCode?: unknown) {
    super('Permintaan Expo Push gagal.');
  }
}

// Ambil detail kegagalan
function failureDetails(error: unknown) {
  if (error instanceof ExpoPushError) {
    return {
      ...(error.httpStatus === undefined ? {} : { httpStatus: error.httpStatus }),
      providerCode: typeof error.providerCode === 'string' && PROVIDER_CODES.has(error.providerCode)
        ? error.providerCode : 'ExpoPushError',
    };
  }
  return { providerCode: error instanceof Error && error.name === 'TimeoutError' ? 'Timeout' : 'WorkerError' };
}

// Antrekan notifikasi push
export function enqueuePush(
  db: Firestore, transaction: Transaction, id: string, message: PushMessage,
) {
  transaction.create(db.collection(PUSH_JOBS).doc(id), {
    ...message, state: 'queued', attempts: 0, nextAt: Date.now(),
  });
}

// Cek token Expo
export function isExpoPushToken(token: unknown): token is string {
  return typeof token === 'string' && /^(?:Expo|Exponent)PushToken\[[\w-]+\]$/.test(token);
}

// Cek praktikan aktif
export function isActivePractitioner(member: FirebaseFirestore.DocumentData) {
  return member.role === 'praktikan' && member.isActive !== false &&
    typeof member.userId === 'string' && !!member.userId;
}

// Panggil API Expo
async function expoRequest(path: string, data: object) {
  const token = process.env.EXPO_PUSH_ACCESS_TOKEN;
  const response = await fetch(`${PUSH_URL}/${path}`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: JSON.stringify(data),
    signal: AbortSignal.timeout(10_000),
  });
  if (!response.ok) throw new ExpoPushError(response.status);
  return response.json();
}

// Proses antrean push
export async function drainPushQueue(db: Firestore, now = Date.now()) {
  const due = await db.collection(PUSH_JOBS).where('nextAt', '<=', now).limit(20).get();
  await Promise.all(due.docs.map(async (entry) => {
    const job = await db.runTransaction(async (tx) => {
      const current = (await tx.get(entry.ref)).data();
      if (!current || typeof current.nextAt !== 'number' || current.nextAt > now) return null;
      tx.update(entry.ref, { nextAt: now + LEASE_MS });
      return current;
    });
    if (!job) return;
    const device = db.collection('push_devices').doc(job.userId);
    const attempt = Number(job.attempts) + 1;
    const operation = job.state === 'receipt' ? 'receipt' : 'send';
    // Catat kegagalan push
    const logFailure = (message: string, error: unknown) =>
      console.warn(`[Push Worker] ${message}`, { jobId: entry.id, attempt, operation, ...failureDetails(error) });
    // Tandai antrean selesai
    const finish = (state: string, error?: string) => entry.ref.update({
      state, nextAt: null, sentToken: FieldValue.delete(), ...(error ? { error } : {}),
    });
    // Nonaktifkan token push
    const disableToken = async (token: string) => db.runTransaction(async (tx) => {
      const current = (await tx.get(device)).data();
      if (current?.token === token) tx.delete(device);
    });

    try {
      if (job.state === 'receipt') {
        const { data } = await expoRequest('getReceipts', { ids: [job.ticketId] });
        const receipt = data?.[job.ticketId];
        if (!receipt) {
          if (now - job.sentAt > 60 * 60_000) {
            await finish('unconfirmed', 'ReceiptUnavailable');
            console.warn('[Push Worker] Receipt belum terkonfirmasi', { jobId: entry.id, attempt });
          }
          else await entry.ref.update({ nextAt: now + 5 * 60_000 });
          return;
        }
        if (receipt.details?.error === 'DeviceNotRegistered') await disableToken(job.sentToken);
        await finish(receipt.status === 'ok' ? 'delivered' : 'failed', receipt.details?.error);
        if (receipt.status !== 'ok') logFailure('Gagal permanen', new ExpoPushError(undefined, receipt.details?.error));
        return;
      }

      const token = (await device.get()).data()?.token;
      if (!isExpoPushToken(token)) {
        await finish('skipped');
        return;
      }
      const { data } = await expoRequest('send', {
        to: token, title: job.title, body: job.body, data: job.data, sound: 'default', channelId: 'default', priority: 'high',
      });
      if (data?.status === 'ok' && typeof data.id === 'string') {
        await entry.ref.update({
          state: 'receipt', ticketId: data.id, sentToken: token, sentAt: now,
          nextAt: now + 15 * 60_000, attempts: 0,
        });
        return;
      }
      const code = data?.details?.error;
      if (code === 'DeviceNotRegistered') await disableToken(token);
      if (code && code !== 'MessageRateExceeded') {
        await finish('failed', code);
        logFailure('Gagal permanen', new ExpoPushError(undefined, code));
        return;
      }
      throw new ExpoPushError(undefined, code);
    } catch (error) {
      if (attempt >= MAX_TRIES) {
        await finish('failed', 'RetryLimit');
        logFailure('Gagal permanen, batas percobaan tercapai', error);
      } else {
        await entry.ref.update({ attempts: attempt, nextAt: now + LEASE_MS * 2 ** attempt });
        logFailure('Job gagal, retry dijadwalkan', error);
      }
    }
  }));
}

// Jalankan worker push
export function startPushWorker(db: Firestore): () => void {
  console.log(`[Push Worker] Polling interval: ${POLL_INTERVAL_MS}ms`);
  let running = false;
  // Proses satu putaran
  const tick = async () => {
    if (running) return;
    running = true;
    try {
      await drainPushQueue(db);
    } catch (error) {
      console.error('[Push Worker] Gagal memproses antrean', failureDetails(error));
    } finally {
      running = false;
    }
  };
  void tick();
  const interval = setInterval(() => void tick(), POLL_INTERVAL_MS);
  interval.unref();
  return () => clearInterval(interval);
}
