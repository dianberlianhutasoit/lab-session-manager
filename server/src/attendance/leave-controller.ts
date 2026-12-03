import { createHash } from 'node:crypto';
import type { Request, Response } from 'express';
import { getFirestore } from 'firebase-admin/firestore';

class LeaveError extends Error {
  constructor(readonly status: number, message: string) { super(message); }
}

export async function submitLeaveRequest(req: Request, res: Response) {
  const uid = res.locals.authenticatedUserId as string;
  const { sessionId, category, sentiment, aiAnalysis } = req.body ?? {};
  const reason = typeof req.body?.reason === 'string' ? req.body.reason.trim() : '';
  if (typeof sessionId !== 'string' || !sessionId || sessionId.length > 128 ||
      sessionId.includes('/') || sessionId === '.' || sessionId === '..' ||
      reason.length < 5 || reason.length > 2000 ||
      !['SAKIT', 'DISPENSASI', 'IZIN_AKADEMIK', 'LAINNYA'].includes(category) ||
      (sentiment != null && !['positif', 'netral', 'negatif'].includes(sentiment)) ||
      (aiAnalysis !== undefined && (typeof aiAnalysis !== 'string' || aiAnalysis.length > 1000))) {
    res.status(400).json({ error: 'Data pengajuan izin tidak valid.' });
    return;
  }
  const db = getFirestore();
  const requests = db.collection('leave_requests');
  const id = 'leave-' + createHash('sha256').update(JSON.stringify([sessionId, uid])).digest('hex');
  const requestRef = requests.doc(id);
  try {
    const leave = await db.runTransaction(async tx => {
      const [sessionDoc, userDoc] = await tx.getAll(db.collection('sessions').doc(sessionId), db.collection('users').doc(uid));
      const session = sessionDoc.data();
      const user = userDoc.data();
      if (user?.role !== 'praktikan') throw new LeaveError(403, 'Hanya Praktikan yang dapat mengajukan izin.');
      if (!session) throw new LeaveError(404, 'Sesi praktikum tidak ditemukan.');
      const labId = session.labId;
      if (typeof labId !== 'string' || !labId || labId.includes('/') || labId === '.' || labId === '..') {
        throw new LeaveError(409, 'Kelas sesi tidak tersedia.');
      }
      if (session.status !== 'SCHEDULED' && session.status !== 'OPEN') {
        throw new LeaveError(409, 'Sesi praktikum telah ditutup. Pengajuan izin baru tidak lagi tersedia.');
      }
      const [lab, memberDoc] = await tx.getAll(db.collection('labs').doc(labId), db.collection('labMembers').doc(`${labId}_${uid}`));
      const member = memberDoc.data();
      if (!lab.exists || member?.role !== 'praktikan' || member.isActive !== true ||
          member.userId !== uid || member.labId !== labId) {
        throw new LeaveError(403, 'Anda bukan anggota aktif kelas sesi ini.');
      }
      const [canonical, existing] = await Promise.all([
        tx.get(requestRef), tx.get(requests.where('sessionId', '==', sessionId)),
      ]);
      if (canonical.exists || existing.docs.some(doc => doc.data().userId === uid || doc.data().studentId === uid)) {
        throw new LeaveError(409, 'Anda sudah pernah mengajukan izin untuk sesi ini.');
      }
      const record = {
        id, sessionId, labId, userId: uid, reason, category, status: 'PENDING',
        submittedAt: new Date().toISOString(),
        ...(typeof user.name === 'string' ? { userName: user.name.slice(0, 120) } : {}),
        ...(typeof user.email === 'string' ? { userEmail: user.email.slice(0, 254) } : {}),
        ...(sentiment == null ? {} : { sentiment }),
        ...(aiAnalysis === undefined ? {} : { aiAnalysis }),
      };
      tx.create(requestRef, record);
      return record;
    });
    res.status(201).json(leave);
  } catch (error) {
    if (!(error instanceof LeaveError)) console.error('[Leave] Pengajuan izin gagal.');
    res.status(error instanceof LeaveError ? error.status : 500).json({
      error: error instanceof LeaveError ? error.message : 'Pengajuan izin gagal disimpan. Silakan coba lagi.',
    });
  }
}
