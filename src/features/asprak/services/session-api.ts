import { firebaseAuth } from '@/services/firebase';
import type { CanonicalSession, SessionQr, SessionStatusLog } from '@/types';

export class SessionApiError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
    this.name = 'SessionApiError';
  }
}

// Panggil API sesi
async function requestSession<T>(path: string, input?: object): Promise<T> {
  const baseUrl = process.env.EXPO_PUBLIC_PAYMENT_API_URL?.trim().replace(/\/+$/, '');
  const user = firebaseAuth?.currentUser;
  if (!baseUrl || !user) throw new Error('Server sesi atau autentikasi belum tersedia.');
  let response: Response;
  try {
    response = await fetch(`${baseUrl}/api/sessions/${path}`, {
      method: input === undefined ? 'GET' : 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${await user.getIdToken()}` },
      body: JSON.stringify(input),
    });
  } catch {
    throw new SessionApiError('Server sesi tidak dapat dihubungi. Periksa koneksi internet lalu coba lagi.', 0);
  }
  const payload = (await response.json().catch(() => null)) as { error?: string } | null;
  if (!payload) {
    throw new SessionApiError(
      'Server sesi tidak dapat dihubungi. Pastikan backend dan tunnel (ngrok) sedang berjalan.',
      503
    );
  }
  if (!response.ok) {
    throw new SessionApiError(payload.error || `Server sesi mengembalikan HTTP ${response.status}.`, response.status);
  }
  return payload as T;
}

// Buat kode QR
export function generateSessionQr(sessionId: string) {
  return requestSession<SessionQr>('qr/generate', { sessionId });
}

// Buat ulang QR
export function regenerateSessionQr(sessionId: string) {
  return requestSession<SessionQr>('qr/regenerate', { sessionId });
}

// Ambil kode QR
export async function getSessionQr(sessionId: string): Promise<SessionQr | null> {
  try {
    return await requestSession<SessionQr>(`qr/${encodeURIComponent(sessionId)}`);
  } catch (error) {
    if (error instanceof SessionApiError && error.status === 404) return null;
    throw error;
  }
}

// Batalkan sesi
export async function cancelCanonicalSession(sessionId: string): Promise<void> {
  await requestSession<{ id: string; status: string }>('cancel', { sessionId });
}

// Simpan data sesi
export async function firestoreSaveCanonicalSession(record: CanonicalSession, edit = false): Promise<string> {
  return (await requestSession<{ id: string }>('schedule', { ...record, edit })).id;
}

// Ubah status sesi
export function changeCanonicalSessionStatus(sessionId: string, status: 'OPEN' | 'CLOSED') {
  return requestSession<{ session: CanonicalSession; log: SessionStatusLog }>('transition', { sessionId, status });
}

// Pindah ruangan kelas
export function moveCanonicalLabRoom(labId: string, roomId: string, courseId?: string) {
  return requestSession<{ roomId: string }>('move-lab', { labId, roomId, courseId });
}
