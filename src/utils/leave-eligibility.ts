import type { Attendance, Session } from '@/types';

/** Izin hanya untuk pertemuan yang dimulai paling lambat 7 hari dari sekarang (sama dengan server). */
export const LEAVE_WINDOW_MS = 7 * 24 * 60 * 60 * 1000;

function parseTime(value: string | undefined): number | null {
  if (!value) return null;
  const time = Date.parse(value);
  return Number.isFinite(time) ? time : null;
}

/**
 * Alasan sesi tidak bisa diajukan izin oleh praktikan, atau null bila boleh.
 * Aturan sama dengan `server/src/attendance/leave-controller.ts`; server tetap penentu akhir.
 */
export function getLeaveBlockReason(
  session: Pick<Session, 'id' | 'status' | 'startAt' | 'endAt'>,
  userId: string,
  attendance: Pick<Attendance, 'sessionId' | 'userId' | 'status'>[],
  now: number = Date.now()
): string | null {
  if (session.status !== 'SCHEDULED' && session.status !== 'OPEN') {
    return 'Sesi praktikum telah ditutup. Pengajuan izin baru tidak lagi tersedia.';
  }
  const endAt = parseTime(session.endAt);
  if (endAt !== null && now >= endAt) {
    return 'Waktu kelas sudah berakhir. Pengajuan izin tidak lagi tersedia.';
  }
  const startAt = parseTime(session.startAt);
  if (startAt !== null && startAt > now + LEAVE_WINDOW_MS) {
    return 'Izin hanya dapat diajukan untuk pertemuan dalam 7 hari ke depan.';
  }
  const record = attendance.find((item) => item.sessionId === session.id && item.userId === userId);
  if (record && record.status !== 'ABSENT') {
    return 'Anda sudah melakukan presensi pada sesi ini, sehingga tidak dapat mengajukan izin.';
  }
  return null;
}
