import { Router } from 'express';
import { FieldValue, getFirestore, type DocumentData, type DocumentReference, type Transaction } from 'firebase-admin/firestore';
import { requireFirebaseUser } from '../payments/firebase-auth-middleware.js';
import { sessionWindow, validateCoordinates } from './attendance-helpers.js';
import { SESSION_QR, sessionQrRouter } from './session-qr.js';

export const sessionRouter = Router();
sessionRouter.use('/qr', sessionQrRouter);
const validId = (value: unknown): value is string =>
  typeof value === 'string' && value.length > 0 && value.length <= 128 && !value.includes('/');
const nonnegativeInt = (value: unknown): value is number =>
  typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
const canonicalTime = (value: unknown): value is string =>
  typeof value === 'string' && Number.isFinite(Date.parse(value)) && new Date(value).toISOString() === value;
const validDate = (value: unknown): value is string =>
  typeof value === 'string' && Number.isFinite(Date.parse(value));

class SessionError extends Error {
  constructor(message: string, readonly status: number) { super(message); }
}

/** Status soft delete sesi: dokumen tetap ada untuk histori, tetapi tidak tampil dan tidak memakai ruangan. */
const CANCELLED = 'CANCELLED';

const overlap = (first: DocumentData, second: DocumentData) =>
  first.startAt < second.endAt && first.endAt > second.startAt;

async function requireFreeRoom(tx: Transaction, roomId: string, candidates: { id: string; data: DocumentData }[]) {
  const db = getFirestore();
  const room = await tx.get(db.collection('rooms').doc(roomId));
  if (!room.exists || room.data()?.isActive !== true || !validDate(room.data()?.createdAt)) {
    throw new SessionError('Ruangan tidak aktif atau belum memenuhi skema V2.', 409);
  }
  const reserved = await tx.get(db.collection('sessions').where('roomId', '==', roomId));
  const moving = new Set(candidates.map(item => item.id));
  // Sesi yang dibatalkan (soft delete) tidak lagi memakai ruangan
  const active = reserved.docs.filter(doc => doc.data().status !== CANCELLED);
  for (const [index, candidate] of candidates.entries()) {
    if (active.some(doc => !moving.has(doc.id) && overlap(doc.data(), candidate.data)) ||
        candidates.slice(0, index).some(item => overlap(item.data, candidate.data))) {
      throw new SessionError('Jadwal bertabrakan dengan sesi lain di ruangan ini.', 409);
    }
  }
  return room;
}

/** Memastikan asprak anggota aktif kelas; mengembalikan namanya (users.name) untuk salinan tampilan di sesi. */
async function requireAsprakMember(tx: Transaction, labId: string, uid: string): Promise<string | null> {
  const db = getFirestore();
  const [profile, member] = await tx.getAll(db.collection('users').doc(uid),
    db.collection('labMembers').doc(`${labId}_${uid}`));
  const data = member.data();
  if (profile.data()?.role !== 'asprak' || data?.role !== 'asprak' ||
      data.userId !== uid || data.labId !== labId || data.isActive !== true || !validDate(data.assignedAt)) {
    throw new SessionError('Asprak harus menjadi anggota aktif kelas.', 403);
  }
  const name = profile.data()?.name;
  return typeof name === 'string' && name.trim() ? name.trim().slice(0, 200) : null;
}

async function changeSchedule(actor: string, input: DocumentData) {
  const { labId, courseId, roomId, asprakId, substituteAsprakId, sessionNumber, startAt, endAt, title, edit } = input;
  if (![labId, courseId, roomId, asprakId].every(validId) || !nonnegativeInt(sessionNumber) ||
      sessionNumber < 1 || sessionNumber > 50 || !canonicalTime(startAt) || !canonicalTime(endAt) ||
      startAt >= endAt || (title !== undefined && (typeof title !== 'string' || !title.trim() || title.length > 200)) ||
      (substituteAsprakId != null && (!validId(substituteAsprakId) || substituteAsprakId === asprakId)) ||
      typeof edit !== 'boolean') throw new SessionError('Jadwal sesi tidak valid.', 400);
  const db = getFirestore();
  const id = `${labId}_p${sessionNumber}`;
  const ref = db.collection('sessions').doc(id);
  await db.runTransaction(async tx => {
    const [user, lab, course, previous] = await tx.getAll(db.collection('users').doc(actor),
      db.collection('labs').doc(labId), db.collection('courses').doc(courseId), ref);
    if (user.data()?.role !== 'aslab') throw new SessionError('Hanya Aslab yang dapat mengatur jadwal.', 403);
    if (lab.data()?.isActive !== true || lab.data()?.courseId !== courseId || lab.data()?.roomId !== roomId ||
        course.data()?.isActive !== true || !nonnegativeInt(course.data()?.totalMeetings) ||
        sessionNumber > course.data()!.totalMeetings) throw new SessionError('Relasi kelas, ruangan, atau praktikum tidak valid.', 409);
    // Nomor pertemuan dari sesi yang dibatalkan boleh dijadwalkan ulang (dokumen ditimpa)
    const reusable = previous.exists && previous.data()?.status === CANCELLED;
    if (edit ? previous.data()?.status !== 'SCHEDULED' : previous.exists && !reusable) {
      throw new SessionError('Jadwal sudah ada atau sudah berjalan.', 409);
    }
    if (reusable && previous.data()?.cancelledBy === 'system') {
      const leaves = await tx.get(db.collection('leave_requests').where('sessionId', '==', id).limit(1));
      if (!leaves.empty) throw new SessionError('Pertemuan yang dibatalkan otomatis memiliki histori izin.', 409);
    }
    const asprakName = await requireAsprakMember(tx, labId, asprakId);
    const substituteAsprakName = substituteAsprakId
      ? await requireAsprakMember(tx, labId, substituteAsprakId)
      : null;
    const room = await requireFreeRoom(tx, roomId, [{ id, data: { startAt, endAt } }]);
    const nowMs = Date.now();
    if (Date.parse(startAt) <= nowMs) throw new SessionError('Jadwal harus dimulai setelah waktu sekarang.', 409);
    const now = new Date(nowMs).toISOString();
    // asprakName/substituteAsprakName: salinan nama untuk tampilan praktikan (praktikan tidak boleh membaca users)
    const schedule = { labId, courseId, roomId, asprakId, substituteAsprakId: substituteAsprakId ?? null,
      asprakName, substituteAsprakName,
      sessionNumber, startAt, endAt, ...(title === undefined ? {} : { title }), status: 'SCHEDULED',
      updatedAt: now, lastUpdatedBy: actor };
    if (edit) tx.update(ref, schedule);
    else if (reusable) tx.set(ref, { ...schedule, createdAt: now }); // buang field pembatalan lama
    else tx.create(ref, { ...schedule, createdAt: now });
    // All writers for this room update the same document, serializing competing reservations.
    tx.update(room.ref, { scheduleRevision: FieldValue.increment(1) });
  });
  return { id };
}

async function closeSession(
  tx: Transaction, ref: DocumentReference, data: DocumentData,
  actor: { id: string; name: string; isSubstitute: boolean }, now: string,
) {
  const db = ref.firestore;
  if (!Array.isArray(data.rosterSnapshot) || !data.rosterSnapshot.every(validId)) {
    throw new SessionError('Sesi OPEN lama tidak memiliki roster historis yang dapat diverifikasi.', 409);
  }
  const roster = [...new Set<string>(data.rosterSnapshot)];
  const records = roster.length ? await tx.getAll(...roster.map(uid =>
    db.collection('attendances').doc(`${ref.id}_${uid}`))) : [];
  for (const [index, record] of records.entries()) {
    if (!record.exists) tx.create(record.ref, { id: record.id, sessionId: ref.id, labId: data.labId,
      studentId: roster[index], status: 'ABSENT', isLate: false, lateMinutes: 0 });
  }
  const patch = { status: 'CLOSED', closedAt: now, closedBy: actor.id, updatedAt: now };
  const logRef = db.collection('session_status_logs').doc(`${ref.id}_close`);
  const log = { id: logRef.id, sessionId: ref.id, previousStatus: 'OPEN', newStatus: 'CLOSED',
    changedAt: now, changedBy: actor.id, changedByName: actor.name, isSubstitute: actor.isSubstitute };
  tx.update(ref, patch);
  tx.delete(db.collection(SESSION_QR).doc(ref.id));
  tx.create(logRef, log);
  return { session: { ...data, ...patch }, log };
}

export async function expireSessions(db = getFirestore(), now = Date.now(), stopped = () => false) {
  const stamp = new Date(now).toISOString();
  const query = db.collection('sessions').where('status', 'in', ['OPEN', 'SCHEDULED'])
    .where('endAt', '<=', stamp).orderBy('endAt').limit(50);
  let page = await query.get();
  while (!page.empty && !stopped()) {
    for (const entry of page.docs) {
      if (stopped()) return;
      try {
        await db.runTransaction(async tx => {
          const data = (await tx.get(entry.ref)).data();
          if (!data || sessionWindow(data, now) !== 'expired') return;
          if (data.status === 'OPEN') {
            await closeSession(tx, entry.ref, data, { id: 'system', name: 'Sistem', isSubstitute: false }, stamp);
          } else if (data.status === 'SCHEDULED') {
            const logRef = db.collection('session_status_logs').doc(`${entry.id}_cancel_expired_${now}`);
            tx.update(entry.ref, { status: CANCELLED, cancelledBy: 'system', cancelledAt: stamp,
              cancellationReason: 'Sesi tidak pernah dibuka hingga waktu berakhir.', updatedAt: stamp, lastUpdatedBy: 'system' });
            tx.delete(db.collection(SESSION_QR).doc(entry.id));
            tx.create(logRef, { id: logRef.id, sessionId: entry.id, previousStatus: 'SCHEDULED',
              newStatus: CANCELLED, changedAt: stamp, changedBy: 'system', changedByName: 'Sistem', isSubstitute: false });
          }
        });
      } catch (error) {
        console.error('[Session Worker] Gagal memproses sesi', entry.id, error instanceof SessionError ? error.message : '');
      }
    }
    if (page.size < 50 || stopped()) return;
    page = await query.startAfter(page.docs[page.size - 1]).get();
  }
}

export function startSessionWorker() {
  let stopped = false;
  let running = false;
  const tick = async () => {
    if (running || stopped) return;
    running = true;
    try {
      await expireSessions(getFirestore(), Date.now(), () => stopped);
    } catch (error) {
      console.error('[Session Worker] Pemeriksaan sesi gagal', (error as { code?: unknown })?.code);
    } finally {
      running = false;
    }
  };
  const timer = setInterval(() => void tick(), 30_000);
  timer.unref();
  void tick();
  return () => {
    stopped = true;
    clearInterval(timer);
  };
}

async function moveLab(actor: string, input: DocumentData) {
  const { labId, roomId, courseId } = input;
  if (!validId(labId) || !validId(roomId) || (courseId !== undefined && !validId(courseId))) {
    throw new SessionError('Kelas, ruangan, atau praktikum tidak valid.', 400);
  }
  const db = getFirestore();
  return db.runTransaction(async tx => {
    const [user, lab] = await tx.getAll(db.collection('users').doc(actor), db.collection('labs').doc(labId));
    if (user.data()?.role !== 'aslab') throw new SessionError('Hanya Aslab yang dapat memindahkan kelas.', 403);
    if (!lab.exists) throw new SessionError('Kelas tidak ditemukan.', 404);
    const courseChanged = courseId !== undefined && courseId !== lab.data()?.courseId;
    if (lab.data()?.roomId === roomId && !courseChanged) return { roomId };
    const sessions = await tx.get(db.collection('sessions').where('labId', '==', labId));
    const hasLiveSessions = sessions.docs.some(doc => doc.data().status !== CANCELLED);
    if (courseChanged && (hasLiveSessions ||
        (await tx.get(db.collection('courses').doc(courseId))).data()?.isActive !== true)) {
      throw new SessionError('Praktikum hanya dapat diganti untuk kelas tanpa sesi dan dengan praktikum aktif.', 409);
    }
    const scheduled = sessions.docs.filter(doc => doc.data().status === 'SCHEDULED');
    const room = await requireFreeRoom(tx, roomId, scheduled.map(doc => ({ id: doc.id, data: doc.data() })));
    const now = new Date().toISOString();
    tx.update(lab.ref, { roomId, ...(courseChanged ? { courseId } : {}), updatedAt: now });
    for (const doc of scheduled) tx.update(doc.ref, { roomId, updatedAt: now, lastUpdatedBy: actor });
    tx.update(room.ref, { scheduleRevision: FieldValue.increment(1) });
    return { roomId };
  });
}

async function transition(actor: string, input: DocumentData) {
  const { sessionId, status } = input;
  if (!validId(sessionId) || !['OPEN', 'CLOSED'].includes(status)) throw new SessionError('Transisi sesi tidak valid.', 400);
  const db = getFirestore();
  const sessionRef = db.collection('sessions').doc(sessionId);
  return db.runTransaction(async tx => {
    const [session, user] = await tx.getAll(sessionRef, db.collection('users').doc(actor));
    const data = session.data();
    if (!data) throw new SessionError('Sesi tidak ditemukan.', 404);
    const isSubstitute = actor !== data.asprakId;
    if (user.data()?.role !== 'asprak' || (isSubstitute && actor !== data.substituteAsprakId)) {
      throw new SessionError('Asprak tidak ditugaskan untuk sesi ini.', 403);
    }
    await requireAsprakMember(tx, data.labId, actor);
    const previousStatus = status === 'OPEN' ? 'SCHEDULED' : 'OPEN';
    const logRef = db.collection('session_status_logs').doc(`${sessionId}_${status === 'OPEN' ? 'open' : 'close'}`);
    if (data.status !== previousStatus) {
      const previousLog = (await tx.get(logRef)).data();
      if (data.status === status && (previousLog?.changedBy === actor ||
          (status === 'CLOSED' && previousLog?.changedBy === 'system'))) return { session: data, log: previousLog };
      throw new SessionError('Status sesi tidak dapat diubah.', 409);
    }
    const actorName = typeof user.data()?.name === 'string' ? user.data()!.name : actor;
    if (status === 'CLOSED') return closeSession(tx, sessionRef, data,
      { id: actor, name: actorName, isSubstitute }, new Date().toISOString());

    const [lab, room, course] = await tx.getAll(db.collection('labs').doc(data.labId),
      db.collection('rooms').doc(data.roomId), db.collection('courses').doc(data.courseId));
    const location = room.data();
    const cfg = lab.data()?.attendanceConfig;
    const radiusMeters = location?.radiusMeters;
    if (lab.data()?.isActive !== true || lab.data()?.roomId !== data.roomId || location?.isActive !== true ||
        lab.data()?.courseId !== data.courseId || course.data()?.isActive !== true || !validDate(location.createdAt) ||
        !validateCoordinates(location) || typeof radiusMeters !== 'number' ||
        !Number.isFinite(radiusMeters) || radiusMeters <= 0 || radiusMeters > 100000 ||
        !nonnegativeInt(cfg?.gracePeriodMinutes) || !nonnegativeInt(cfg?.lateFineAmount)) {
      throw new SessionError('Konfigurasi presensi kelas belum valid.', 409);
    }
    const memberships = await tx.get(db.collection('labMembers').where('labId', '==', data.labId));
    const candidates = memberships.docs.flatMap(doc => {
      const member = doc.data();
      return member.role === 'praktikan' && member.isActive === true && validId(member.userId) && validDate(member.assignedAt) &&
        doc.id === `${data.labId}_${member.userId}` ? [member.userId] : [];
    });
    const profiles = candidates.length ? await tx.getAll(...candidates.map(uid => db.collection('users').doc(uid))) : [];
    const rosterSnapshot = profiles.filter(profile => profile.data()?.role === 'praktikan').map(profile => profile.id).sort();
    if (rosterSnapshot.length > 450) throw new SessionError('Roster melebihi batas finalisasi presensi atomik (450).', 409);
    const nowMs = Date.now();
    const window = sessionWindow(data, nowMs);
    if (window === 'early') throw new SessionError('Sesi belum dapat dibuka sebelum jam mulai.', 409);
    if (window !== 'active') throw new SessionError('Waktu sesi sudah berakhir atau jadwal tidak valid.', 409);
    const now = new Date(nowMs).toISOString();
    const patch = { status, openedAt: now, openedBy: actor, rosterSnapshot, updatedAt: now,
      snapshot: { latitude: location.latitude, longitude: location.longitude, radiusMeters,
        gracePeriodMinutes: cfg.gracePeriodMinutes, lateFineAmount: cfg.lateFineAmount } };
    const log = { id: logRef.id, sessionId, previousStatus, newStatus: status, changedAt: now, changedBy: actor,
      changedByName: typeof user.data()?.name === 'string' ? user.data()!.name : actor, isSubstitute };
    tx.update(sessionRef, patch);
    tx.create(logRef, log);
    return { session: { ...data, ...patch }, log };
  });
}

/**
 * Soft delete sesi: hanya Aslab, hanya sesi SCHEDULED, dan hanya jika belum ada dependensi
 * (presensi, denda, atau pengajuan izin yang belum ditolak). Dokumen tetap ada berstatus CANCELLED.
 */
async function cancelSession(actor: string, input: DocumentData) {
  const { sessionId } = input;
  if (!validId(sessionId)) throw new SessionError('Sesi tidak valid.', 400);
  const db = getFirestore();
  const sessionRef = db.collection('sessions').doc(sessionId);
  return db.runTransaction(async tx => {
    const [session, user] = await tx.getAll(sessionRef, db.collection('users').doc(actor));
    if (user.data()?.role !== 'aslab') throw new SessionError('Hanya Aslab yang dapat menghapus sesi.', 403);
    const data = session.data();
    if (!data) throw new SessionError('Sesi tidak ditemukan.', 404);
    if (data.status === CANCELLED) return { id: sessionId, status: CANCELLED };
    if (data.status !== 'SCHEDULED') {
      throw new SessionError('Hanya sesi yang belum dibuka (Terjadwal) yang dapat dihapus.', 409);
    }
    const [attendances, fines, leaves] = await Promise.all([
      tx.get(db.collection('attendances').where('sessionId', '==', sessionId).limit(1)),
      tx.get(db.collection('fines').where('sessionId', '==', sessionId).limit(1)),
      tx.get(db.collection('leave_requests').where('sessionId', '==', sessionId)),
    ]);
    if (!attendances.empty || !fines.empty) {
      throw new SessionError('Sesi sudah memiliki presensi atau denda sehingga tidak dapat dihapus.', 409);
    }
    if (leaves.docs.some(doc => doc.data().status !== 'REJECTED')) {
      throw new SessionError('Sesi masih memiliki pengajuan izin. Proses pengajuan tersebut terlebih dahulu.', 409);
    }
    const now = new Date().toISOString();
    const logRef = db.collection('session_status_logs').doc(`${sessionId}_cancel_${Date.now()}`);
    tx.update(sessionRef, { status: CANCELLED, cancelledAt: now, cancelledBy: actor, updatedAt: now, lastUpdatedBy: actor });
    tx.create(logRef, { id: logRef.id, sessionId, previousStatus: 'SCHEDULED', newStatus: CANCELLED, changedAt: now,
      changedBy: actor, changedByName: typeof user.data()?.name === 'string' ? user.data()!.name : actor, isSubstitute: false });
    return { id: sessionId, status: CANCELLED };
  });
}

for (const [path, handler] of [['/schedule', changeSchedule], ['/move-lab', moveLab], ['/transition', transition],
  ['/cancel', cancelSession]] as const) {
  sessionRouter.post(path, requireFirebaseUser, async (req, res) => {
    try {
      res.json(await handler(res.locals.authenticatedUserId as string, req.body ?? {}));
    } catch (error) {
      if (!(error instanceof SessionError)) console.error('[Session]', error);
      res.status(error instanceof SessionError ? error.status : 500).json({
        error: error instanceof SessionError ? error.message : 'Sesi tidak dapat disimpan. Coba kembali.',
      });
    }
  });
}
