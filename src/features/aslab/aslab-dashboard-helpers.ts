import { LAB_ROOM_LOCATIONS } from '@/constants/lab-location';
import type { Attendance, FineDoc, Lab, Schedule, Session } from '@/types';
import { findLabForRoom } from '@/utils/attendance-location';

const normalize = (value?: string) => (value ?? '').toLowerCase().replace(/[^a-z0-9]/g, '');

/**
 * Lab dari nama ruang lewat peta alias LAB_ROOM_LOCATIONS
 * (mis. "Lab Komputer 1" → "Laboratorium Basis Data (D.203)" → lab berkode D.203).
 */
function findLabByRoomAlias(labs: Lab[], room?: string): Lab | undefined {
  const trimmed = room?.trim();
  if (!trimmed) return undefined;
  const aliasKey =
    LAB_ROOM_LOCATIONS[trimmed] !== undefined
      ? trimmed
      : Object.keys(LAB_ROOM_LOCATIONS).find((key) => normalize(trimmed).includes(normalize(key)));
  if (!aliasKey) return undefined;

  const alias = LAB_ROOM_LOCATIONS[aliasKey];
  const code = alias.name.match(/\(([^)]+)\)/)?.[1];
  if (code) {
    const byCode = labs.find((lab) => lab.code && normalize(lab.code) === normalize(code));
    if (byCode) return byCode;
  }
  return findLabForRoom(labs, alias.name.replace(/\s*\([^)]*\)\s*$/, ''));
}

/**
 * Mencari ID lab dari sebuah sesi:
 * 1. `labId` sesi, 2. nama ruang = nama/kode lab, 3. alias ruang → kode lab.
 */
export function resolveSessionLabId(
  session: Pick<Session, 'labId'> & { schedule?: Pick<Schedule, 'room'> },
  labs: Lab[]
): string | undefined {
  if (session.labId && labs.some((lab) => lab.id === session.labId)) return session.labId;
  const room = session.schedule?.room;
  return findLabForRoom(labs, room)?.id ?? findLabByRoomAlias(labs, room)?.id;
}

/** ID placeholder rute detail lab saat lab sesi tidak ditemukan (ruang dikirim via ?room=). */
export const UNKNOWN_LAB_ID = 'tidak-terdaftar';

/** Href Detail Laboratorium untuk sebuah sesi (selalu membuka halaman detail lab). */
export function getSessionLabHref(
  session: Pick<Session, 'labId'> & { schedule?: Pick<Schedule, 'room'> },
  labs: Lab[]
): string {
  const labId = resolveSessionLabId(session, labs);
  if (labId) return `/(aslab)/lab/${encodeURIComponent(labId)}`;
  const room = session.schedule?.room ?? '';
  return `/(aslab)/lab/${UNKNOWN_LAB_ID}?room=${encodeURIComponent(room)}`;
}

export function formatRupiah(amount: number): string {
  return `Rp${amount.toLocaleString('id-ID')}`;
}

export function formatShortDate(iso?: string): string {
  if (!iso) return '-';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '-';
  return d.toLocaleDateString('id-ID', { weekday: 'short', day: 'numeric', month: 'short' });
}

export function formatTimeAgo(iso?: string, now: Date = new Date()): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const diffMs = now.getTime() - d.getTime();
  if (diffMs < 60 * 1000) return 'Baru saja';
  const mins = Math.floor(diffMs / (60 * 1000));
  if (mins < 60) return `${mins} menit yang lalu`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours} jam yang lalu`;
  const days = Math.floor(hours / 24);
  if (days === 1) return 'Kemarin';
  if (days < 7) return `${days} hari yang lalu`;
  return d.toLocaleDateString('id-ID', { day: 'numeric', month: 'short' });
}

/** Format jam "09:00" → "09.00" seperti tampilan jadwal asprak. */
export function formatScheduleTime(time?: string): string {
  return time ? time.replace(':', '.') : '';
}

/** Menambahkan prefiks "Kelas" hanya bila belum ada (hindari "Kelas Kelas A"). */
export function formatClassName(raw?: string): string {
  const name = raw?.trim();
  if (!name) return 'Kelas -';
  return /^kelas\b/i.test(name) ? name : `Kelas ${name}`;
}

export type NormalizedFineStatus = 'paid' | 'waived' | 'unpaid';

/** Menyatukan status denda Sprint 4 (lowercase) dan legacy (UPPERCASE). */
export function normalizeFineStatus(status: FineDoc['status']): NormalizedFineStatus {
  if (status === 'paid' || status === 'LUNAS') return 'paid';
  if (status === 'waived' || status === 'DIBEBASKAN') return 'waived';
  return 'unpaid';
}

export const FINE_STATUS_LABEL: Record<NormalizedFineStatus, string> = {
  paid: 'Lunas',
  unpaid: 'Belum Bayar',
  waived: 'Dibebaskan',
};

export interface FinanceSummary {
  issued: number;
  paid: number;
  unpaid: number;
  waived: number;
  count: number;
}

export function summarizeFines(fines: FineDoc[]): FinanceSummary {
  const summary: FinanceSummary = { issued: 0, paid: 0, unpaid: 0, waived: 0, count: fines.length };
  for (const fine of fines) {
    const amount = Number.isFinite(fine.amount) ? fine.amount : 0;
    summary.issued += amount;
    summary[normalizeFineStatus(fine.status)] += amount;
  }
  return summary;
}

export interface SessionAttendanceMetrics {
  total: number;
  present: number;
  ontime: number;
  late: number;
  absent: number;
  percent: number;
}

const LATE_TOLERANCE_MS = 10 * 60 * 1000;

/**
 * Metrik kehadiran kartu sesi aktif — logika sama dengan beranda asprak:
 * terlambat bila presensi > jam mulai + 10 menit toleransi.
 */
export function computeSessionAttendanceMetrics(
  sessionId: string,
  startTime: string | undefined,
  attendance: Attendance[],
  totalStudents: number
): SessionAttendanceMetrics {
  const records = attendance.filter((a) => a.sessionId === sessionId);
  let late = 0;
  let ontime = 0;

  for (const record of records) {
    let isLate = false;
    if (startTime && record.recordedAt) {
      const recDate = new Date(record.recordedAt);
      const [startHour, startMin] = startTime.split(':').map(Number);
      if (!Number.isNaN(recDate.getTime()) && !Number.isNaN(startHour) && !Number.isNaN(startMin)) {
        const scheduledStart = new Date(recDate);
        scheduledStart.setHours(startHour, startMin, 0, 0);
        isLate = recDate.getTime() > scheduledStart.getTime() + LATE_TOLERANCE_MS;
      }
    }
    if (isLate) late += 1;
    else ontime += 1;
  }

  const present = records.length;
  return {
    total: totalStudents,
    present,
    ontime,
    late,
    absent: Math.max(totalStudents - present, 0),
    percent: totalStudents > 0 ? Math.round((present / totalStudents) * 100) : 0,
  };
}
