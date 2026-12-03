import { firebaseAuth } from '@/services/firebase';
import type { LeaveRequest } from '@/types';

export async function submitLeaveRequest(input: Pick<LeaveRequest, 'sessionId' | 'reason' | 'category' | 'sentiment' | 'aiAnalysis'>): Promise<LeaveRequest> {
  const baseUrl = process.env.EXPO_PUBLIC_PAYMENT_API_URL?.trim().replace(/\/+$/, '');
  const user = firebaseAuth?.currentUser;
  if (!baseUrl || !user) throw new Error('Server izin atau autentikasi belum tersedia.');
  const response = await fetch(`${baseUrl}/api/attendance/leave-requests`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${await user.getIdToken()}` },
    body: JSON.stringify(input),
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok || !payload.id) throw new Error(payload.error || 'Pengajuan izin gagal disimpan.');
  return payload as LeaveRequest;
}
