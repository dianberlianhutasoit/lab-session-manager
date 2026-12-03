import { createHash } from 'node:crypto';
import { Router } from 'express';
import { getFirestore } from 'firebase-admin/firestore';
import { requireFirebaseUser } from '../payments/firebase-auth-middleware.js';
import { enqueuePush, isActivePractitioner, PUSH_JOBS } from './push-queue.js';

export const pushRouter = Router();

pushRouter.post('/event', requireFirebaseUser, async (req, res) => {
  const { type, sourceId } = req.body ?? {};
  if (!['session_opened', 'schedule_updated', 'leave_decision'].includes(type) ||
    typeof sourceId !== 'string' || sourceId.length > 256 || !sourceId || sourceId.includes('/')) {
    res.status(400).json({ error: 'Event notifikasi tidak valid.' });
    return;
  }
  const db = getFirestore();
  const uid = res.locals.authenticatedUserId as string;
  try {
    const isSchedule = type === 'schedule_updated';
    const isLeave = type === 'leave_decision';
    const source = (await db.collection(isSchedule ? 'sessions' :
      isLeave ? 'leave_requests' : 'session_status_logs').doc(sourceId).get()).data();
    const sessionId = isSchedule ? sourceId : source?.sessionId;
    if (!source || typeof sessionId !== 'string' || !sessionId || sessionId.includes('/')) {
      res.sendStatus(404);
      return;
    }
    const session = isSchedule ? source : (await db.collection('sessions').doc(sessionId).get()).data();
    const labId = session?.labId;
    const role = (await db.collection('users').doc(uid).get()).data()?.role;
    const assigned = role === 'asprak' && (session?.asprakId === uid || session?.substituteAsprakId === uid);
    if (!session || typeof labId !== 'string' || !labId || labId.includes('/')) {
      res.sendStatus(404);
      return;
    }
    const stamp = isSchedule ? session.updatedAt : isLeave ? source.reviewedAt : source.changedAt;
    const recent = typeof stamp === 'string' && Math.abs(Date.now() - Date.parse(stamp)) < 10 * 60_000;
    const lab = (await db.collection('labs').doc(labId).get()).data();
    const allowed = isSchedule
      ? role === 'aslab' && Boolean(lab) && session.lastUpdatedBy === uid
      : assigned && (isLeave
        ? source.reviewedBy === uid && ['APPROVED', 'REJECTED'].includes(source.status)
        : source.changedBy === uid && session.openedBy === uid && source.newStatus === 'OPEN' &&
          source.previousStatus !== 'OPEN' && session.status === 'OPEN' && session.openedAt === stamp);
    if (!allowed || !recent) {
      res.sendStatus(403);
      return;
    }
    const recipients = isLeave
      ? [source.userId].filter((id): id is string => typeof id === 'string' && Boolean(id) && !id.includes('/'))
      : [...new Set((await db.collection('labMembers').where('labId', '==', labId).get()).docs
        .map((doc) => doc.data()).filter(isActivePractitioner)
        .map((member) => member.userId as string)
        .filter(userId => isSchedule || (Array.isArray(session.rosterSnapshot) && session.rosterSnapshot.includes(userId))))];
    const title = isSchedule ? 'Jadwal Praktikum Diperbarui' :
      isLeave ? 'Keputusan Pengajuan Izin' : 'Sesi Praktikum Dibuka';
    const body = isSchedule ? 'Lihat perubahan jadwal di Labora.' : isLeave
      ? (source.status === 'APPROVED' ? 'Pengajuan izin kamu disetujui.' : 'Pengajuan izin kamu ditolak.')
      : 'Buka Labora untuk melihat sesi praktikum.';
    for (let start = 0; start < recipients.length; start += 100) {
      const entries = recipients.slice(start, start + 100).map((userId) => {
        const id = createHash('sha256').update(JSON.stringify([type, sourceId, stamp, userId])).digest('hex');
        return { userId, id, ref: db.collection(PUSH_JOBS).doc(id) };
      });
      await db.runTransaction(async (tx) => {
        const existing = await tx.getAll(...entries.map(({ ref }) => ref));
        entries.forEach(({ userId, id }, index) => {
          if (!existing[index].exists) enqueuePush(db, tx, id, { userId, title, body, data: { type, sessionId } });
        });
      });
    }
    res.sendStatus(204);
  } catch (error) {
    console.error('[Push Event]', error);
    res.status(500).json({ error: 'Gagal menjadwalkan notifikasi.' });
  }
});
