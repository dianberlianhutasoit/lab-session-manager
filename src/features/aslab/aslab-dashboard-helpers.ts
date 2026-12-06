import { LAB_ROOM_LOCATIONS } from '@/constants/lab-location';
import type { Attendance, FineDoc, Lab, Schedule, Session } from '@/types';
import { findLabForRoom } from '@/utils/attendance-location';
import type { AslabLabFormInput, DashboardRange } from './types';

export const ASLAB_TIMEZONE = 'Asia/Jakarta' as const;
const WIB_OFFSET_MS = 7 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

export const DASHBOARD_RANGE_OPTIONS: readonly { key: DashboardRange; label: string }[] = [
  { key: 'today', label: 'Hari ini' },
  { key: 'week', label: 'Minggu ini' },
  { key: 'month', label: 'Bulan ini' },
];

export interface DateRangeBounds {
  start: Date;
  end: Date;
  startIsoWib: string;
  endIsoWib: string;
  timeZone: typeof ASLAB_TIMEZONE;
}

// Format dua digit
function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

// Format tiga digit
function pad3(n: number): string {
  return String(n).padStart(3, '0');
}

// Format waktu WIB
function formatIsoWibFromUtcMs(utcMs: number): string {
  const shifted = new Date(utcMs + WIB_OFFSET_MS);
  const y = shifted.getUTCFullYear();
  const m = pad2(shifted.getUTCMonth() + 1);
  const d = pad2(shifted.getUTCDate());
  const hh = pad2(shifted.getUTCHours());
  const mm = pad2(shifted.getUTCMinutes());
  const ss = pad2(shifted.getUTCSeconds());
  const ms = pad3(shifted.getUTCMilliseconds());
  return `${y}-${m}-${d}T${hh}:${mm}:${ss}.${ms}+07:00`;
}

// Batas rentang tanggal
export function getDashboardDateRangeBounds(
  range: DashboardRange,
  now: Date = new Date()
): DateRangeBounds {
  const safeNowMs = Number.isNaN(now.getTime()) ? Date.now() : now.getTime();
  const wibNow = new Date(safeNowMs + WIB_OFFSET_MS);
  const year = wibNow.getUTCFullYear();
  const month = wibNow.getUTCMonth();
  const day = wibNow.getUTCDate();

  let startUtcMs: number;
  let endUtcMs: number;

  if (range === 'today') {
    startUtcMs = Date.UTC(year, month, day, 0, 0, 0, 0) - WIB_OFFSET_MS;
    endUtcMs = Date.UTC(year, month, day, 23, 59, 59, 999) - WIB_OFFSET_MS;
  } else if (range === 'week') {
    const mondayOffset = (wibNow.getUTCDay() + 6) % 7;
    const mondayStartUtcMs = Date.UTC(year, month, day, 0, 0, 0, 0) - mondayOffset * DAY_MS - WIB_OFFSET_MS;
    startUtcMs = mondayStartUtcMs;
    endUtcMs = mondayStartUtcMs + 7 * DAY_MS - 1;
  } else {
    startUtcMs = Date.UTC(year, month, 1, 0, 0, 0, 0) - WIB_OFFSET_MS;
    endUtcMs = Date.UTC(year, month + 1, 0, 23, 59, 59, 999) - WIB_OFFSET_MS;
  }

  return {
    start: new Date(startUtcMs),
    end: new Date(endUtcMs),
    startIsoWib: formatIsoWibFromUtcMs(startUtcMs),
    endIsoWib: formatIsoWibFromUtcMs(endUtcMs),
    timeZone: ASLAB_TIMEZONE,
  };
}

// Ubah waktu milidetik
export function parseTimestampMs(value?: string | Date | null): number | null {
  if (!value) return null;
  if (value instanceof Date) {
    const ms = value.getTime();
    return Number.isNaN(ms) ? null : ms;
  }
  const trimmed = value.trim();
  if (!trimmed) return null;

  const dateOnlyMatch = /^(\d{4})-(\d{2})-(\d{2})$/.exec(trimmed);
  if (dateOnlyMatch) {
    const [, y, m, d] = dateOnlyMatch;
    const ms = Date.parse(`${y}-${m}-${d}T00:00:00.000+07:00`);
    return Number.isNaN(ms) ? null : ms;
  }

  const ms = Date.parse(trimmed);
  return Number.isNaN(ms) ? null : ms;
}

// Cek waktu rentang
export function isTimestampInRange(
  value: string | Date | null | undefined,
  range: DashboardRange,
  now: Date = new Date()
): boolean {
  const ms = parseTimestampMs(value);
  if (ms === null) return false;
  const { start, end } = getDashboardDateRangeBounds(range, now);
  return ms >= start.getTime() && ms <= end.getTime();
}

export interface FilterableSession {
  startAt?: string;
  openedAt?: string;
  createdAt?: string;
  status?: string;
  schedule?: Pick<Schedule, 'date' | 'startTime'>;
}

// Ambil waktu sesi
export function resolveSessionTimestampMs(session: FilterableSession): number | null {
  const fromStartAt = parseTimestampMs(session.startAt);
  if (fromStartAt !== null) return fromStartAt;

  const schedDate = session.schedule?.date?.trim();
  if (schedDate && /^\d{4}-\d{2}-\d{2}$/.test(schedDate)) {
    const rawTime = session.schedule?.startTime?.trim();
    const timePart = rawTime && /^\d{2}:\d{2}(:\d{2})?$/.test(rawTime)
      ? rawTime.length === 5
        ? `${rawTime}:00`
        : rawTime
      : '00:00:00';
    const ms = Date.parse(`${schedDate}T${timePart}.000+07:00`);
    if (!Number.isNaN(ms)) return ms;
  }

  const fromOpenedAt = parseTimestampMs(session.openedAt);
  if (fromOpenedAt !== null) return fromOpenedAt;

  return parseTimestampMs(session.createdAt);
}

// Saring sesi rentang
export function filterSessionsByRange<T extends FilterableSession>(
  sessions: readonly T[],
  range: DashboardRange,
  now: Date = new Date()
): T[] {
  if (!sessions || sessions.length === 0) return [];
  const { start, end } = getDashboardDateRangeBounds(range, now);
  const startMs = start.getTime();
  const endMs = end.getTime();

  return sessions.filter((sess) => {
    const ms = resolveSessionTimestampMs(sess);
    return ms !== null && ms >= startMs && ms <= endMs;
  });
}

export interface FilterableAttendance {
  checkedInAt?: string;
  recordedAt?: string;
}

// Saring presensi rentang
export function filterAttendancesByRange<T extends FilterableAttendance>(
  attendances: readonly T[],
  range: DashboardRange,
  now: Date = new Date()
): T[] {
  if (!attendances || attendances.length === 0) return [];
  const { start, end } = getDashboardDateRangeBounds(range, now);
  const startMs = start.getTime();
  const endMs = end.getTime();

  return attendances.filter((att) => {
    const ms = parseTimestampMs(att.checkedInAt ?? att.recordedAt);
    return ms !== null && ms >= startMs && ms <= endMs;
  });
}

// Ambil waktu denda
export function resolveFineEffectiveTimestamp(fine: FineDoc): string | undefined {
  if (normalizeFineStatus(fine.status) === 'paid') {
    return fine.paidAt || fine.createdAt;
  }
  return fine.createdAt;
}

// Saring denda rentang
export function filterFinesByRange(
  fines: readonly FineDoc[],
  range: DashboardRange,
  now: Date = new Date()
): FineDoc[] {
  if (!fines || fines.length === 0) return [];
  const { start, end } = getDashboardDateRangeBounds(range, now);
  const startMs = start.getTime();
  const endMs = end.getTime();

  return fines
    .filter((fine) => {
      const ms = parseTimestampMs(resolveFineEffectiveTimestamp(fine));
      return ms !== null && ms >= startMs && ms <= endMs;
    })
    .sort((a, b) => {
      const aMs = parseTimestampMs(resolveFineEffectiveTimestamp(a)) ?? 0;
      const bMs = parseTimestampMs(resolveFineEffectiveTimestamp(b)) ?? 0;
      return bMs - aMs;
    });
}

export interface RangedFinanceSummary extends FinanceSummary {
  issuedCount: number;
  paidCount: number;
  unpaidCount: number;
  waivedCount: number;
  range: DashboardRange;
  bounds: DateRangeBounds;
}

// Ringkas denda rentang
export function summarizeFinesByRange(
  fines: readonly FineDoc[],
  range: DashboardRange,
  now: Date = new Date()
): RangedFinanceSummary {
  const bounds = getDashboardDateRangeBounds(range, now);
  const startMs = bounds.start.getTime();
  const endMs = bounds.end.getTime();

  const summary: RangedFinanceSummary = {
    issued: 0,
    paid: 0,
    unpaid: 0,
    waived: 0,
    count: 0,
    issuedCount: 0,
    paidCount: 0,
    unpaidCount: 0,
    waivedCount: 0,
    range,
    bounds,
  };

  if (!fines || fines.length === 0) return summary;

  for (const fine of fines) {
    const amount = Number.isFinite(fine.amount) && fine.amount > 0 ? fine.amount : 0;
    const normalized = normalizeFineStatus(fine.status);
    const createdMs = parseTimestampMs(fine.createdAt);
    const createdInRange = createdMs !== null && createdMs >= startMs && createdMs <= endMs;

    if (createdInRange) {
      summary.issued += amount;
      summary.issuedCount += 1;
    }

    if (normalized === 'paid') {
      const paidMs = parseTimestampMs(fine.paidAt || fine.createdAt);
      if (paidMs !== null && paidMs >= startMs && paidMs <= endMs) {
        summary.paid += amount;
        summary.paidCount += 1;
        summary.count += 1;
      }
    } else if (normalized === 'waived') {
      if (createdInRange) {
        summary.waived += amount;
        summary.waivedCount += 1;
        summary.count += 1;
      }
    } else if (createdInRange) {
      summary.unpaid += amount;
      summary.unpaidCount += 1;
      summary.count += 1;
    }
  }

  return summary;
}

export interface AslabDashboardPeriodMetrics<TSession extends FilterableSession = FilterableSession> {
  range: DashboardRange;
  bounds: DateRangeBounds;
  sessions: TSession[];
  totalSessionsCount: number;
  openSessionsCount: number;
  scheduledSessionsCount: number;
  closedSessionsCount: number;
  attendanceCount: number;
  fines: FineDoc[];
  finance: RangedFinanceSummary;
}

// Ringkas dashboard rentang
export function summarizeAslabDashboardByRange<TSession extends FilterableSession>(
  input: {
    sessions: readonly TSession[];
    fines: readonly FineDoc[];
    attendances?: readonly FilterableAttendance[];
  },
  range: DashboardRange,
  now: Date = new Date()
): AslabDashboardPeriodMetrics<TSession> {
  const bounds = getDashboardDateRangeBounds(range, now);
  const rangedSessions = filterSessionsByRange(input.sessions, range, now);
  const rangedFines = filterFinesByRange(input.fines, range, now);
  const finance = summarizeFinesByRange(input.fines, range, now);
  const rangedAttendances = input.attendances
    ? filterAttendancesByRange(input.attendances, range, now)
    : [];

  let openSessionsCount = 0;
  let scheduledSessionsCount = 0;
  let closedSessionsCount = 0;

  for (const sess of rangedSessions) {
    if (sess.status === 'OPEN') openSessionsCount += 1;
    else if (sess.status === 'CLOSED') closedSessionsCount += 1;
    else scheduledSessionsCount += 1;
  }

  return {
    range,
    bounds,
    sessions: rangedSessions,
    totalSessionsCount: rangedSessions.length,
    openSessionsCount,
    scheduledSessionsCount,
    closedSessionsCount,
    attendanceCount: rangedAttendances.length,
    fines: rangedFines,
    finance,
  };
}

export interface LabConfigValidationResult {
  valid: boolean;
  errors: string[];
}

// Validasi konfigurasi kelas
export function validateAslabLabConfig(
  input: Partial<AslabLabFormInput>
): LabConfigValidationResult {
  const errors: string[] = [];

  if (!input.name || !input.name.trim()) {
    errors.push('Nama laboratorium wajib diisi.');
  }
  if (!input.building || !input.building.trim()) {
    errors.push('Gedung/lokasi wajib diisi.');
  }
  if (
    typeof input.latitude !== 'number' ||
    !Number.isFinite(input.latitude) ||
    input.latitude < -90 ||
    input.latitude > 90
  ) {
    errors.push('Latitude harus berupa angka valid antara -90 dan 90.');
  }
  if (
    typeof input.longitude !== 'number' ||
    !Number.isFinite(input.longitude) ||
    input.longitude < -180 ||
    input.longitude > 180
  ) {
    errors.push('Longitude harus berupa angka valid antara -180 dan 180.');
  }
  if (
    typeof input.radiusMeters !== 'number' ||
    !Number.isFinite(input.radiusMeters) ||
    input.radiusMeters <= 0
  ) {
    errors.push('Radius presensi (radiusMeters) harus lebih besar dari 0 meter.');
  }
  if (
    typeof input.gracePeriodMinutes !== 'number' ||
    !Number.isFinite(input.gracePeriodMinutes) ||
    !Number.isInteger(input.gracePeriodMinutes) ||
    input.gracePeriodMinutes < 0
  ) {
    errors.push('Toleransi keterlambatan (gracePeriodMinutes) harus bilangan bulat >= 0.');
  }
  if (
    typeof input.lateFineAmount !== 'number' ||
    !Number.isFinite(input.lateFineAmount) ||
    !Number.isInteger(input.lateFineAmount) ||
    input.lateFineAmount < 0
  ) {
    errors.push('Nominal denda (lateFineAmount) harus bilangan bulat >= 0.');
  }
  if (
    input.capacity !== undefined &&
    (typeof input.capacity !== 'number' ||
      !Number.isFinite(input.capacity) ||
      !Number.isInteger(input.capacity) ||
      input.capacity <= 0)
  ) {
    errors.push('Kapasitas kursi harus berupa bilangan bulat positif.');
  }

  return { valid: errors.length === 0, errors };
}

// Normalkan teks
const normalize = (value?: string) => (value ?? '').toLowerCase().replace(/[^a-z0-9]/g, '');

// Cari kelas ruangan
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

// Ambil ID kelas
export function resolveSessionLabId(
  session: Pick<Session, 'labId'> & { schedule?: Pick<Schedule, 'room'> },
  labs: Lab[]
): string | undefined {
  if (session.labId && labs.some((lab) => lab.id === session.labId)) return session.labId;
  const room = session.schedule?.room;
  return findLabForRoom(labs, room)?.id ?? findLabByRoomAlias(labs, room)?.id;
}

// Tautan kelas sesi
export function getSessionLabHref(
  session: Pick<Session, 'labId'> & { schedule?: Pick<Schedule, 'room'> },
  labs: Lab[],
  activeClassIds: Set<string>
): string {
  const labId = resolveSessionLabId(session, labs);
  if (labId && activeClassIds.has(labId)) return `/(aslab)/kelas/${encodeURIComponent(labId)}`;
  return '/(aslab)/laboratorium?tab=jadwal';
}

// Format mata uang
export function formatRupiah(amount: number): string {
  return `Rp${amount.toLocaleString('id-ID')}`;
}

// Format tanggal singkat
export function formatShortDate(iso?: string): string {
  if (!iso) return '-';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '-';
  return d.toLocaleDateString('id-ID', { weekday: 'short', day: 'numeric', month: 'short' });
}

// Format waktu relatif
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

// Format jam jadwal
export function formatScheduleTime(time?: string): string {
  return time ? time.replace(':', '.') : '';
}

// Format nama kelas
export function formatClassName(raw?: string): string {
  const name = raw?.trim();
  if (!name) return 'Kelas -';
  return /^kelas\b/i.test(name) ? name : `Kelas ${name}`;
}

export type NormalizedFineStatus = 'paid' | 'waived' | 'unpaid';

// Normalkan status denda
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

// Ringkas data denda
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

// Hitung statistik presensi
export function computeSessionAttendanceMetrics(
  sessionId: string,
  attendance: Attendance[],
  totalStudents: number
): SessionAttendanceMetrics {
  const records = attendance.filter(
    (a) => a.sessionId === sessionId && (a.status === undefined || a.status === 'PRESENT')
  );
  let late = 0;
  let ontime = 0;

  for (const record of records) {
    if (record.isLate === true) late += 1;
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
