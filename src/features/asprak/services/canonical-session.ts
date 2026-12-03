import type { CanonicalSession, Schedule, Session } from '@/types';

export function sessionDocumentId(labId: string, sessionNumber: number) {
  if (!labId || labId.includes('/') || !Number.isInteger(sessionNumber) || sessionNumber < 1 || sessionNumber > 50) {
    throw new Error('Nomor pertemuan harus 1–50 dan kelas wajib valid.');
  }
  return `${labId}_p${sessionNumber}`;
}

export function validateSessionTimes(startAt: string, endAt: string) {
  const start = new Date(startAt);
  const end = new Date(endAt);
  if (!Number.isFinite(start.valueOf()) || !Number.isFinite(end.valueOf()) ||
      start.toISOString() !== startAt || end.toISOString() !== endAt || end <= start) {
    throw new Error('Waktu mulai dan selesai sesi harus valid serta berurutan.');
  }
}

/** View adapter only. No legacy keys are written for V2 sessions. */
export function adaptSession(id: string, stored: Partial<CanonicalSession> & Partial<Session>): Session {
  if (!stored.roomId) return { ...stored, id } as Session;
  return {
    ...stored, id, scheduleId: id, classId: stored.labId,
    assistantId: stored.asprakId ?? '',
    lastUpdatedBy: stored.closedBy ?? stored.openedBy ?? stored.lastUpdatedBy,
  } as Session;
}

/** Identitas tampilan sesi dari master data (courses, labs, rooms). */
export interface SessionViewContext {
  courseCode: string;
  labName: string;
  courseName?: string;
  roomName?: string;
  building?: string;
}

/**
 * `title`/`room` dipertahankan untuk konsumen lama (judul sesi & nama kelas);
 * `courseName`, `roomName`, `building` adalah identitas yang ditampilkan ke pengguna.
 */
export function sessionScheduleView(session: Session, context: SessionViewContext): Schedule | null {
  const { courseCode, labName, courseName, roomName, building } = context;
  if (!session.roomId || !session.startAt || !session.endAt) return null;
  const wib = (iso: string) => new Date(Date.parse(iso) + 7 * 3600000).toISOString();
  if (!Number.isFinite(Date.parse(session.startAt)) || !Number.isFinite(Date.parse(session.endAt))) return null;
  const start = wib(session.startAt);
  const end = wib(session.endAt);
  return {
    id: session.id, classId: session.labId, className: labName,
    sessionNumber: session.sessionNumber, title: session.title ?? labName, topic: session.title,
    courseCode, room: labName, date: start.slice(0, 10),
    startTime: start.slice(11, 16), endTime: end.slice(11, 16),
    ...(courseName ? { courseName } : {}),
    ...(roomName ? { roomName } : {}),
    ...(building ? { building } : {}),
  };
}
