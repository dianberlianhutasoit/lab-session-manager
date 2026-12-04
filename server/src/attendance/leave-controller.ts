import { createHash } from 'node:crypto';
import type { Request, Response } from 'express';
import { getFirestore } from 'firebase-admin/firestore';
import { createLeaveAttachment, LeaveAttachmentError, parseLeaveSubmission } from './leave-attachment.js';

class LeaveError extends Error {
  constructor(readonly status: number, message: string) { super(message); }
}

/** Izin hanya untuk pertemuan yang dimulai paling lambat 7 hari dari sekarang. */
export const LEAVE_WINDOW_MS = 7 * 24 * 60 * 60 * 1000;

function parseTime(value: unknown): number | null {
  if (typeof value !== 'string') return null;
  const time = Date.parse(value);
  return Number.isFinite(time) ? time : null;
}

export async function submitLeaveRequest(req: Request, res: Response) {
  const uid = res.locals.authenticatedUserId as string;
  const submission = await parseLeaveSubmission(req).catch((error: LeaveAttachmentError) => {
    res.status(error.status).json({ error: error.message });
    return null;
  });
  if (!submission) return;
  const { sessionId, category, sentiment, aiAnalysis, reason: inputReason } = submission.fields ?? {};
  const reason = typeof inputReason === 'string' ? inputReason.trim() : '';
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
  const { attachment } = submission;
  let object: ReturnType<typeof createLeaveAttachment> | undefined;
  let upload: Promise<void> | undefined;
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
      const now = Date.now();
      const endAt = parseTime(session.endAt);
      if (endAt !== null && now >= endAt) {
        throw new LeaveError(409, 'Waktu kelas sudah berakhir. Pengajuan izin tidak lagi tersedia.');
      }
      const startAt = parseTime(session.startAt);
      if (startAt !== null && startAt > now + LEAVE_WINDOW_MS) {
        throw new LeaveError(409, 'Izin hanya dapat diajukan untuk pertemuan dalam 7 hari ke depan.');
      }
      const [lab, memberDoc, attendanceDoc] = await tx.getAll(
        db.collection('labs').doc(labId),
        db.collection('labMembers').doc(`${labId}_${uid}`),
        db.collection('attendances').doc(`${sessionId}_${uid}`),
      );
      const member = memberDoc.data();
      if (!lab.exists || member?.role !== 'praktikan' || member.isActive !== true ||
          member.userId !== uid || member.labId !== labId) {
        throw new LeaveError(403, 'Anda bukan anggota aktif kelas sesi ini.');
      }
      // Sudah presensi (PRESENT atau EXCUSED) tidak bisa izin; ABSENT hanya ada setelah sesi ditutup
      const attendanceStatus = attendanceDoc.data()?.status;
      if (attendanceDoc.exists && attendanceStatus !== 'ABSENT') {
        throw new LeaveError(409, 'Anda sudah melakukan presensi pada sesi ini, sehingga tidak dapat mengajukan izin.');
      }
      const [canonical, existing] = await Promise.all([
        tx.get(requestRef), tx.get(requests.where('sessionId', '==', sessionId)),
      ]);
      if (canonical.exists || existing.docs.some(doc => doc.data().userId === uid || doc.data().studentId === uid)) {
        throw new LeaveError(409, 'Anda sudah pernah mengajukan izin untuk sesi ini.');
      }
      if (attachment) {
        object ??= createLeaveAttachment(id);
        // Reuse this upload if Firestore retries the transaction.
        upload ??= object.file.save(attachment.bytes, {
          resumable: false,
          metadata: { contentType: attachment.mime, cacheControl: 'private, no-store' },
          preconditionOpts: { ifGenerationMatch: 0 },
        }).catch(() => { throw new LeaveAttachmentError(503, 'Lampiran gagal diunggah. Coba lagi.'); });
        await upload;
      }
      const record = {
        id, sessionId, labId, userId: uid, reason, category, status: 'PENDING',
        submittedAt: new Date().toISOString(),
        ...(typeof user.name === 'string' ? { userName: user.name.slice(0, 120) } : {}),
        ...(typeof user.email === 'string' ? { userEmail: user.email.slice(0, 254) } : {}),
        ...(sentiment == null ? {} : { sentiment }),
        ...(aiAnalysis === undefined ? {} : { aiAnalysis }),
        ...(attachment && object ? { attachmentName: attachment.name, attachmentPath: object.path,
          attachmentMimeType: attachment.mime, attachmentSize: attachment.bytes.length } : {}),
      };
      tx.create(requestRef, record);
      return record;
    });
    res.status(201).json(leave);
  } catch (error) {
    if (object) {
      try {
        const saved = (await requestRef.get()).data();
        if (saved?.attachmentPath !== object.path) await object.file.delete({ ignoreNotFound: true });
      } catch {
        console.error('[Leave] Lampiran memerlukan rekonsiliasi penyimpanan.');
      }
    }
    const expected = error instanceof LeaveError || error instanceof LeaveAttachmentError;
    if (!expected) console.error('[Leave] Pengajuan izin gagal.');
    res.status(expected ? error.status : 500).json({
      error: expected ? error.message : 'Pengajuan izin gagal disimpan. Silakan coba lagi.',
    });
  }
}
