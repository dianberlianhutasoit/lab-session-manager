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

export function enqueuePush(
  db: Firestore, transaction: Transaction, id: string, message: PushMessage,
) {
  transaction.create(db.collection(PUSH_JOBS).doc(id), {
    ...message, state: 'queued', attempts: 0, nextAt: Date.now(),
  });
}

export function isExpoPushToken(token: unknown): token is string {
  return typeof token === 'string' && /^(?:Expo|Exponent)PushToken\[[\w-]+\]$/.test(token);
}

export function isActivePractitioner(member: FirebaseFirestore.DocumentData) {
  return member.role === 'praktikan' && member.isActive !== false &&
    typeof member.userId === 'string' && !!member.userId;
}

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
  if (!response.ok) throw new Error(`Expo Push HTTP ${response.status}`);
  return response.json();
}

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
    const finish = (state: string, error?: string) => entry.ref.update({
      state, nextAt: null, sentToken: FieldValue.delete(), ...(error ? { error } : {}),
    });
    const disableToken = async (token: string) => db.runTransaction(async (tx) => {
      const current = (await tx.get(device)).data();
      if (current?.token === token) tx.delete(device);
    });

    try {
      if (job.state === 'receipt') {
        const { data } = await expoRequest('getReceipts', { ids: [job.ticketId] });
        const receipt = data?.[job.ticketId];
        if (!receipt) {
          if (now - job.sentAt > 60 * 60_000) await finish('unconfirmed', 'ReceiptUnavailable');
          else await entry.ref.update({ nextAt: now + 5 * 60_000 });
          return;
        }
        if (receipt.details?.error === 'DeviceNotRegistered') await disableToken(job.sentToken);
        await finish(receipt.status === 'ok' ? 'delivered' : 'failed', receipt.details?.error);
        return;
      }

      const token = (await device.get()).data()?.token;
      if (!isExpoPushToken(token)) {
        await finish('skipped');
        return;
      }
      const { data } = await expoRequest('send', {
        to: token, title: job.title, body: job.body, data: job.data, sound: 'default', channelId: 'default',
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
        return;
      }
      throw new Error('Expo Push belum menerima pesan.');
    } catch {
      const attempts = Number(job.attempts) + 1;
      if (attempts >= MAX_TRIES) await finish('failed', 'RetryLimit');
      else await entry.ref.update({ attempts, nextAt: now + LEASE_MS * 2 ** attempts });
    }
  }));
}

export function startPushWorker(db: Firestore): () => void {
  let running = false;
  const tick = async () => {
    if (running) return;
    running = true;
    try {
      await drainPushQueue(db);
    } catch (error) {
      console.error('[Push Worker]', error);
    } finally {
      running = false;
    }
  };
  void tick();
  const interval = setInterval(() => void tick(), 15_000);
  interval.unref();
  return () => clearInterval(interval);
}
