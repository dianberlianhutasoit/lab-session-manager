import { firebaseAuth } from '@/services/firebase';
import type { CanonicalSession, SessionStatusLog } from '@/types';

async function requestSession<T>(path: string, input: object): Promise<T> {
  const baseUrl = process.env.EXPO_PUBLIC_PAYMENT_API_URL?.trim().replace(/\/+$/, '');
  const user = firebaseAuth?.currentUser;
  if (!baseUrl || !user) throw new Error('Server sesi atau autentikasi belum tersedia.');
  const response = await fetch(`${baseUrl}/api/sessions/${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${await user.getIdToken()}` },
    body: JSON.stringify(input),
  });
  const payload = await response.json();
  if (!response.ok) throw new Error(payload.error || `Server sesi mengembalikan HTTP ${response.status}.`);
  return payload as T;
}

export async function firestoreSaveCanonicalSession(record: CanonicalSession, edit = false): Promise<string> {
  return (await requestSession<{ id: string }>('schedule', { ...record, edit })).id;
}

export function changeCanonicalSessionStatus(sessionId: string, status: 'OPEN' | 'CLOSED') {
  return requestSession<{ session: CanonicalSession; log: SessionStatusLog }>('transition', { sessionId, status });
}

export function moveCanonicalLabRoom(labId: string, roomId: string, courseId?: string) {
  return requestSession<{ roomId: string }>('move-lab', { labId, roomId, courseId });
}
