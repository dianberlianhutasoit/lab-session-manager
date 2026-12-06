import { randomBytes, timingSafeEqual } from 'node:crypto';
import { Router } from 'express';
import { getFirestore } from 'firebase-admin/firestore';
import { requireFirebaseUser } from '../payments/firebase-auth-middleware.js';
import { sessionWindow } from './attendance-helpers.js';

export const SESSION_QR = 'session_qr';
export const sessionQrRouter = Router();

// Cek token QR
export function isQrToken(value: unknown): value is string {
  return typeof value === 'string' && value.length === 43 && /^[A-Za-z0-9_-]+$/.test(value);
}

// Cocokkan token QR
export function matchesQrToken(provided: unknown, stored: unknown): boolean {
  return isQrToken(provided) && isQrToken(stored) &&
    timingSafeEqual(Buffer.from(provided, 'ascii'), Buffer.from(stored, 'ascii'));
}

class QrError extends Error {
  constructor(readonly status: number, message: string) { super(message); }
}

for (const action of ['generate', 'regenerate', 'get'] as const) {
  const method = action === 'get' ? 'get' : 'post';
  sessionQrRouter[method](action === 'get' ? '/:sessionId' : `/${action}`, requireFirebaseUser, async (req, res) => {
    res.set('Cache-Control', 'no-store');
    const sessionId = action === 'get' ? req.params.sessionId : req.body?.sessionId;
    if (typeof sessionId !== 'string' || !sessionId || sessionId.length > 128 || /[/]/.test(sessionId) ||
        sessionId === '.' || sessionId === '..') {
      res.status(400).json({ error: 'ID sesi tidak valid.' });
      return;
    }
    const uid = res.locals.authenticatedUserId as string;
    const db = getFirestore();
    try {
      const result = await db.runTransaction(async tx => {
        const ref = db.collection(SESSION_QR).doc(sessionId);
        const [sessionDoc, profile] = await tx.getAll(db.collection('sessions').doc(sessionId), db.collection('users').doc(uid));
        const session = sessionDoc.data();
        const role = profile.data()?.role;
        if (role !== 'asprak' && !(role === 'aslab' && action === 'get')) throw new QrError(403, 'Akses QR ditolak.');
        if (!session) throw new QrError(404, 'Sesi tidak ditemukan.');
        const labId = session.labId;
        if (typeof labId !== 'string' || !labId || labId.includes('/') || labId === '.' || labId === '..') {
          throw new QrError(409, 'Relasi kelas sesi tidak valid.');
        }
        if (role === 'asprak') {
          const member = (await tx.get(db.collection('labMembers').doc(`${labId}_${uid}`))).data();
          if ((session.asprakId !== uid && session.substituteAsprakId !== uid) || member?.role !== 'asprak' ||
              member.isActive !== true || member.userId !== uid || member.labId !== labId) {
            throw new QrError(403, 'Akses QR ditolak.');
          }
        }
        if (session.status !== 'OPEN' || sessionWindow(session, Date.now()) !== 'active') {
          throw new QrError(409, 'QR hanya tersedia selama waktu sesi terbuka.');
        }
        const [lab, current] = await tx.getAll(db.collection('labs').doc(labId), ref);
        if (!lab.exists) throw new QrError(409, 'Kelas sesi tidak ditemukan.');
        const qr = current.data();
        if (action !== 'regenerate' && qr) {
          if (qr.sessionId !== sessionId || qr.labId !== labId || !isQrToken(qr.token) || typeof qr.issuedAt !== 'string') {
            throw new QrError(409, 'QR sesi tidak valid. Minta Asprak membuat ulang.');
          }
          return { sessionId, token: qr.token, issuedAt: qr.issuedAt };
        }
        if (action === 'get') throw new QrError(404, 'QR belum dibuat.');
        const token = randomBytes(32).toString('base64url');
        const issuedAt = new Date().toISOString();
        tx.set(ref, { sessionId, labId, token, issuedBy: uid, issuedAt });
        return { sessionId, token, issuedAt };
      });
      res.json(result);
    } catch (error) {
      if (!(error instanceof QrError)) console.error('[Session QR] Operasi QR gagal.');
      res.status(error instanceof QrError ? error.status : 500).json({
        error: error instanceof QrError ? error.message : 'Operasi QR gagal.',
      });
    }
  });
}
