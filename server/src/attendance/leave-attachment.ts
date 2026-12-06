import { randomUUID } from 'node:crypto';
import type { Request, Response } from 'express';
import { getFirestore } from 'firebase-admin/firestore';
import { getStorage } from 'firebase-admin/storage';

export const MAX_LEAVE_ATTACHMENT_BYTES = 5 * 1024 * 1024;

export class LeaveAttachmentError extends Error {
  constructor(readonly status: number, message: string) { super(message); }
}

// Baca kiriman izin
export async function parseLeaveSubmission(req: Request) {
  if (!req.is('multipart/form-data')) return { fields: req.body ?? {}, attachment: undefined };
  try {
    const form = await new globalThis.Request('http://localhost', {
      method: 'POST', headers: { 'Content-Type': req.get('Content-Type')! }, body: new Uint8Array(req.body),
    }).formData();
    const json = form.get('data');
    const file = form.get('attachment');
    if (typeof json !== 'string' || json.length > 6000 || !file || typeof file === 'string') {
      throw new LeaveAttachmentError(400, 'Data lampiran tidak valid.');
    }
    const fields = JSON.parse(json);
    if (file.size > MAX_LEAVE_ATTACHMENT_BYTES) {
      throw new LeaveAttachmentError(413, 'Ukuran lampiran maksimal 5 MB.');
    }
    const bytes = Buffer.from(await file.arrayBuffer());
    const prefix = bytes.subarray(0, 8).toString('hex');
    const mime = prefix.startsWith('255044462d') ? 'application/pdf'
      : prefix.startsWith('ffd8ff') ? 'image/jpeg'
      : prefix === '89504e470d0a1a0a' ? 'image/png' : undefined;
    if (!mime || (file.type && file.type !== 'application/octet-stream' && file.type !== mime)) {
      throw new LeaveAttachmentError(400, 'Isi lampiran harus berupa PDF, JPG, atau PNG yang valid.');
    }
    const inputName = typeof fields?.attachmentName === 'string' ? fields.attachmentName : file.name;
    const name = inputName.replace(/[\\/\x00-\x1f\x7f]/g, '_').trim().slice(0, 255);
    if (!name) throw new LeaveAttachmentError(400, 'Nama lampiran tidak valid.');
    return { fields, attachment: { bytes, mime, name } };
  } catch (error) {
    if (error instanceof LeaveAttachmentError) throw error;
    throw new LeaveAttachmentError(400, 'Unggahan lampiran tidak dapat dibaca.');
  }
}

// Ambil bucket lampiran
function getAttachmentBucket() {
  const name = process.env.FIREBASE_STORAGE_BUCKET?.trim();
  if (!name) throw new LeaveAttachmentError(503, 'Penyimpanan lampiran belum dikonfigurasi.');
  return getStorage().bucket(name);
}

// Buat path lampiran
export function createLeaveAttachment(requestId: string) {
  const path = `leave-attachments/${requestId}/${randomUUID()}`;
  const file = getAttachmentBucket().file(path);
  return { path, file };
}

// Unduh lampiran izin
export async function downloadLeaveAttachment(req: Request, res: Response) {
  res.set('Cache-Control', 'private, no-store');
  const id = req.params.requestId;
  if (typeof id !== 'string' || !id || id.length > 128 || /[\/]/.test(id) || id === '.' || id === '..') {
    res.sendStatus(400);
    return;
  }
  const db = getFirestore();
  const uid = res.locals.authenticatedUserId as string;
  try {
    const [profile, request] = await db.getAll(db.collection('users').doc(uid), db.collection('leave_requests').doc(id));
    const leave = request.data();
    const role = profile.data()?.role;
    if (!leave) {
      res.sendStatus(404);
      return;
    }
    let allowed = role === 'praktikan' && leave.userId === uid;
    if (role === 'asprak') {
      const session = (await db.collection('sessions').doc(leave.sessionId).get()).data();
      if (session && session.labId === leave.labId && (session.asprakId === uid || session.substituteAsprakId === uid)) {
        const member = (await db.collection('labMembers').doc(`${leave.labId}_${uid}`).get()).data();
        allowed = member?.role === 'asprak' && member.isActive === true && member.userId === uid && member.labId === leave.labId;
      }
    }
    if (!allowed) {
      res.sendStatus(403);
      return;
    }
    if (typeof leave.attachmentPath !== 'string' ||
        !['application/pdf', 'image/jpeg', 'image/png'].includes(leave.attachmentMimeType) ||
        !Number.isInteger(leave.attachmentSize) || leave.attachmentSize < 1 ||
        leave.attachmentSize > MAX_LEAVE_ATTACHMENT_BYTES ||
        !leave.attachmentPath.startsWith(`leave-attachments/${id}/`) ||
        !/^[a-f0-9-]{36}$/.test(leave.attachmentPath.slice(`leave-attachments/${id}/`.length))) {
      res.sendStatus(404);
      return;
    }
    const [bytes] = await getAttachmentBucket().file(leave.attachmentPath).download();
    if (bytes.length !== leave.attachmentSize) {
      res.sendStatus(503);
      return;
    }
    res.set({
      'Content-Type': leave.attachmentMimeType,
      'Content-Disposition': 'attachment',
      'X-Content-Type-Options': 'nosniff',
    }).send(bytes);
  } catch (error) {
    res.sendStatus(error instanceof LeaveAttachmentError ? error.status : 503);
  }
}
