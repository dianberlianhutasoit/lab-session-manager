import { firebaseAuth } from '@/services/firebase';
import type { Attendance, AttendanceDoc, FineDoc } from '@/types';

export interface VerifiedCheckInResult {
  attendanceDoc: AttendanceDoc;
  fineDoc: FineDoc | null;
  legacyRecord: Attendance;
}

export async function submitVerifiedCheckIn(input: {
  sessionId: string;
  latitude: number;
  longitude: number;
  accuracy?: number | null;
}): Promise<VerifiedCheckInResult> {
  const baseUrl = process.env.EXPO_PUBLIC_PAYMENT_API_URL?.trim().replace(/\/+$/, '');
  if (!baseUrl) throw new Error('Alamat server presensi belum dikonfigurasi.');
  const user = firebaseAuth.currentUser;
  if (!user) throw new Error('Sesi login sudah berakhir. Masuk kembali lalu coba lagi.');

  const idToken = await user.getIdToken();
  const response = await fetch(`${baseUrl}/api/attendance/check-in`, {
    method: 'POST',
    headers: {
      Accept: 'application/json',
      'Content-Type': 'application/json',
      Authorization: `Bearer ${idToken}`,
    },
    body: JSON.stringify(input),
  });
  const payload = await response.json().catch(() => ({})) as Partial<VerifiedCheckInResult> & { error?: string };
  if (!response.ok) throw new Error(payload.error || `Presensi gagal disimpan (HTTP ${response.status}).`);
  if (!payload.attendanceDoc || !payload.legacyRecord) {
    throw new Error('Respons server presensi tidak lengkap.');
  }
  return {
    attendanceDoc: payload.attendanceDoc,
    fineDoc: payload.fineDoc ?? null,
    legacyRecord: payload.legacyRecord,
  };
}
