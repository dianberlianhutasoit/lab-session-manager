import type {
  AttendanceDoc,
  FineStatus,
  RoomDoc,
  Schedule,
  Session,
  SessionStatus,
} from '@/types';
import { formatClassTitle } from '@/utils/class-title';

export const EMPTY_VALUE = '-';

const WIB_OFFSET_MS = 7 * 60 * 60 * 1000;

// Ambil judul kelas
export function getClassTitle(
  schedule: Pick<Schedule, 'courseName' | 'className'> | null | undefined,
  fallback = EMPTY_VALUE
): string {
  return formatClassTitle(schedule?.courseName, schedule?.className, fallback);
}

// Label nomor pertemuan
export function getMeetingLabel(sessionNumber: number | null | undefined, fallback = EMPTY_VALUE): string {
  return typeof sessionNumber === 'number' && Number.isFinite(sessionNumber) && sessionNumber > 0
    ? `Pertemuan ${sessionNumber}`
    : fallback;
}

// Label topik sesi
export function getTopicLabel(schedule: Pick<Schedule, 'topic'> | null | undefined): string | undefined {
  const topic = schedule?.topic?.trim();
  if (!topic || /^pertemuan\s*(ke\s*-?\s*)?\d+$/i.test(topic)) return undefined;
  return topic;
}

// Cari ruangan sesi
export function findSessionRoom(
  session: Pick<Session, 'roomId'> | null | undefined,
  rooms: readonly RoomDoc[]
): RoomDoc | undefined {
  return session?.roomId ? rooms.find((room) => room.id === session.roomId) : undefined;
}

// Label lokasi sesi
export function getPlaceLabel(
  room: Pick<RoomDoc, 'name' | 'building'> | null | undefined,
  schedule?: Pick<Schedule, 'roomName' | 'building'> | null,
  fallback = EMPTY_VALUE
): string {
  const name = (room?.name || schedule?.roomName || '').trim();
  const building = (room?.building || schedule?.building || '').trim();
  const parts = [name, building && building !== name ? building : ''].filter(Boolean);
  return parts.length > 0 ? parts.join(' · ') : fallback;
}

const SESSION_STATUS_LABELS: Record<SessionStatus, string> = {
  SCHEDULED: 'Terjadwal',
  OPEN: 'Berlangsung',
  CLOSED: 'Selesai',
};

// Label status sesi
export function getSessionStatusLabel(status: SessionStatus | null | undefined): string {
  return status ? SESSION_STATUS_LABELS[status] ?? EMPTY_VALUE : EMPTY_VALUE;
}

// Cek peserta sesi
export function isInSessionRoster(
  session: Pick<Session, 'rosterSnapshot'> | null | undefined,
  uid: string | null | undefined
): boolean {
  return Boolean(uid) && Array.isArray(session?.rosterSnapshot) && session.rosterSnapshot.includes(uid as string);
}

// Cari sesi aktif
export function findMyOpenSession<T extends Pick<Session, 'status' | 'rosterSnapshot' | 'openedAt'>>(
  sessions: readonly T[],
  uid: string | null | undefined
): T | undefined {
  return sessions
    .filter((session) => session.status === 'OPEN' && isInSessionRoster(session, uid))
    .sort((a, b) => (b.openedAt ?? '').localeCompare(a.openedAt ?? ''))[0];
}

export type MyAttendanceKind = 'PRESENT' | 'LATE' | 'EXCUSED' | 'ABSENT' | 'NONE';

export interface MyAttendanceStatus {
  kind: MyAttendanceKind;
  label: string;
  lateMinutes: number;
  checkedInAt?: string;
}

// Cari presensi saya
export function findMyAttendance<T extends Pick<AttendanceDoc, 'id' | 'sessionId' | 'studentId'>>(
  attendances: readonly T[],
  sessionId: string | null | undefined,
  uid: string | null | undefined
): T | undefined {
  if (!sessionId || !uid) return undefined;
  const deterministicId = `${sessionId}_${uid}`;
  return (
    attendances.find((item) => item.id === deterministicId) ??
    attendances.find((item) => item.sessionId === sessionId && item.studentId === uid)
  );
}

// Ambil status presensi
export function getMyAttendanceStatus(
  attendance: Pick<AttendanceDoc, 'status' | 'isLate' | 'lateMinutes' | 'checkedInAt'> | null | undefined
): MyAttendanceStatus {
  if (!attendance) return { kind: 'NONE', label: 'Belum presensi', lateMinutes: 0 };
  const lateMinutes = Math.max(0, Math.round(attendance.lateMinutes || 0));
  switch (attendance.status) {
    case 'PRESENT':
      return attendance.isLate
        ? {
            kind: 'LATE',
            label: lateMinutes > 0 ? `Terlambat ${lateMinutes} menit` : 'Terlambat',
            lateMinutes,
            checkedInAt: attendance.checkedInAt,
          }
        : { kind: 'PRESENT', label: 'Hadir', lateMinutes: 0, checkedInAt: attendance.checkedInAt };
    case 'EXCUSED':
      return { kind: 'EXCUSED', label: 'Izin', lateMinutes: 0, checkedInAt: attendance.checkedInAt };
    case 'ABSENT':
      return { kind: 'ABSENT', label: 'Tidak hadir', lateMinutes: 0 };
    default:
      return { kind: 'NONE', label: 'Belum presensi', lateMinutes: 0 };
  }
}

export type CanonicalFineStatus = 'unpaid' | 'pending' | 'paid' | 'waived';

const LEGACY_FINE_STATUS: Record<string, CanonicalFineStatus> = {
  BELUM_DIBAYAR: 'unpaid',
  MENUNGGU: 'pending',
  LUNAS: 'paid',
  DIBEBASKAN: 'waived',
};

// Normalkan status denda
export function normalizeFineStatus(status: FineStatus | string | null | undefined): CanonicalFineStatus | undefined {
  if (!status) return undefined;
  const lower = status.toLowerCase();
  if (lower === 'unpaid' || lower === 'pending' || lower === 'paid' || lower === 'waived') return lower;
  return LEGACY_FINE_STATUS[status.toUpperCase()];
}

const FINE_STATUS_LABELS: Record<CanonicalFineStatus, string> = {
  unpaid: 'Belum dibayar',
  pending: 'Menunggu',
  paid: 'Lunas',
  waived: 'Dibebaskan',
};

// Label status denda
export function getFineStatusLabel(status: FineStatus | string | null | undefined): string {
  const normalized = normalizeFineStatus(status);
  return normalized ? FINE_STATUS_LABELS[normalized] : EMPTY_VALUE;
}

// Cek denda terbuka
export function isFineOpen(status: FineStatus | string | null | undefined): boolean {
  const normalized = normalizeFineStatus(status);
  return normalized === 'unpaid' || normalized === 'pending';
}

// Kunci tanggal lokal
export function toLocalDateKey(value: Date | string | number = new Date()): string {
  const ms = value instanceof Date ? value.getTime() : new Date(value).getTime();
  if (!Number.isFinite(ms)) return '';
  return new Date(ms + WIB_OFFSET_MS).toISOString().slice(0, 10);
}

// Tambah hari tanggal
export function addDaysToDateKey(dateKey: string, days: number): string {
  const [year, month, day] = dateKey.split('-').map(Number);
  if (!year || !month || !day) return '';
  return new Date(Date.UTC(year, month - 1, day + days)).toISOString().slice(0, 10);
}

// Batas tepat waktu
export function getOnTimeDeadline(
  startTime: string | null | undefined,
  gracePeriodMinutes: number | null | undefined
): string {
  const match = /^(\d{1,2}):(\d{2})/.exec(startTime?.trim() ?? '');
  if (!match) return EMPTY_VALUE;
  const total = Number(match[1]) * 60 + Number(match[2]) + Math.max(0, gracePeriodMinutes ?? 0);
  const minutesInDay = ((total % 1440) + 1440) % 1440;
  // Tambah nol depan
  const pad = (n: number) => n.toString().padStart(2, '0');
  return `${pad(Math.floor(minutesInDay / 60))}:${pad(minutesInDay % 60)}`;
}
