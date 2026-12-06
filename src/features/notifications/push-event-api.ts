import { firebaseAuth } from '@/services/firebase';

// Antrekan notifikasi push
export async function queuePushEvent(
  type: 'schedule_updated' | 'session_opened' | 'leave_decision',
  sourceId: string,
) {
  const baseUrl = process.env.EXPO_PUBLIC_PAYMENT_API_URL?.trim().replace(/\/+$/, '');
  const user = firebaseAuth?.currentUser;
  if (!baseUrl || !user) return;
  const token = await user.getIdToken();
  const response = await fetch(`${baseUrl}/api/push/event`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: JSON.stringify({ type, sourceId }),
  });
  if (!response.ok) throw new Error(`Gagal menjadwalkan push (HTTP ${response.status}).`);
}
