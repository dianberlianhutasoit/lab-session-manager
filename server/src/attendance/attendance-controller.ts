import type { Request, Response } from 'express';
import { getFirestore } from 'firebase-admin/firestore';
import { enqueuePush } from '../notifications/push-queue.js';
import { SESSION_QR, isQrToken, matchesQrToken } from './session-qr.js';
import {
  calculateLateness,
  distanceInMeters,
  isInsideGeofence,
  sessionWindow,
  validateCoordinates,
} from './attendance-helpers.js';

class CheckInError extends Error {
  constructor(message: string, readonly statusCode: number) {
    super(message);
  }
}

// Proses presensi praktikan
export async function handleCheckIn(req: Request, res: Response) {
  try {
    const studentId = res.locals.authenticatedUserId as string | undefined;
    const sessionId = typeof req.body?.sessionId === 'string' ? req.body.sessionId.trim() : '';
    const coordinates = {
      latitude: req.body?.latitude,
      longitude: req.body?.longitude,
    };
    const accuracy = req.body?.accuracy;
    const qrToken: unknown = req.body?.qrToken;

    if (!studentId) throw new CheckInError('Autentikasi praktikan wajib.', 401);
    if (!isQrToken(qrToken)) throw new CheckInError('Token QR wajib dan harus valid.', 400);
    if (!sessionId || sessionId.length > 128 || sessionId.includes('/')) throw new CheckInError('Sesi tidak valid.', 400);
    if (!validateCoordinates(coordinates)) throw new CheckInError('Koordinat GPS tidak valid.', 400);
    if (accuracy != null && (typeof accuracy !== 'number' || !Number.isFinite(accuracy) || accuracy < 0 || accuracy > 100)) {
      throw new CheckInError('Akurasi GPS terlalu rendah untuk memverifikasi presensi.', 400);
    }

    const db = getFirestore();
    const sessionRef = db.collection('sessions').doc(sessionId);
    const userRef = db.collection('users').doc(studentId);

    const result = await db.runTransaction(async (transaction) => {
      const [sessionSnap, userSnap] = await Promise.all([
        transaction.get(sessionRef),
        transaction.get(userRef),
      ]);
      if (!userSnap.exists || userSnap.data()?.role !== 'praktikan') {
        throw new CheckInError('Presensi hanya tersedia untuk akun praktikan.', 403);
      }
      if (!sessionSnap.exists || sessionSnap.data()?.status !== 'OPEN') {
        throw new CheckInError('Sesi ini belum dibuka atau sudah ditutup.', 409);
      }

      const session = sessionSnap.data()!;
      const labId = typeof session.labId === 'string' ? session.labId : '';
      if (!labId) throw new CheckInError('Laboratorium sesi belum dikonfigurasi.', 409);
      const labRef = db.collection('labs').doc(labId);
      const membershipRef = db.collection('labMembers').doc(`${labId}_${studentId}`);
      const attendanceId = `${sessionId}_${studentId}`;
      const attendanceRef = db.collection('attendances').doc(attendanceId);
      const fineRef = db.collection('fines').doc(attendanceId);
      const [labSnap, membershipSnap, attendanceSnap, fineSnap, qrSnap] = await Promise.all([
        transaction.get(labRef),
        transaction.get(membershipRef),
        transaction.get(attendanceRef),
        transaction.get(fineRef),
        transaction.get(db.collection(SESSION_QR).doc(sessionId)),
      ]);

      if (!labSnap.exists || labSnap.data()?.isActive === false) {
        throw new CheckInError('Laboratorium sesi tidak aktif atau tidak ditemukan.', 409);
      }
      const member = membershipSnap.data();
      if (!membershipSnap.exists || member?.role !== 'praktikan' || member?.isActive !== true ||
          member?.labId !== labId || member?.userId !== studentId ||
          typeof member.assignedAt !== 'string' || !Number.isFinite(Date.parse(member.assignedAt)) ||
          !Array.isArray(session.rosterSnapshot) ||
          !session.rosterSnapshot.includes(studentId)) {
        throw new CheckInError('Anda bukan anggota aktif laboratorium sesi ini.', 403);
      }
      if (attendanceSnap.exists || fineSnap.exists) {
        throw new CheckInError('Presensi atau izin sesi ini sudah tercatat.', 409);
      }
      const qr = qrSnap.data();
      if (!qr || qr.sessionId !== sessionId || qr.labId !== labId || !matchesQrToken(qrToken, qr.token)) {
        throw new CheckInError('QR tidak berlaku untuk sesi ini.', 403);
      }

      const snapshot = session.snapshot;
      if (!session.roomId || !snapshot) {
        throw new CheckInError('Sesi belum memiliki snapshot geofence ruangan. Hubungi Asprak.', 409);
      }
      const labCoordinates = {
        latitude: snapshot.latitude,
        longitude: snapshot.longitude,
      };
      const radius = snapshot.radiusMeters;
      if (!validateCoordinates(labCoordinates) || typeof radius !== 'number' || !Number.isFinite(radius) || radius <= 0) {
        throw new CheckInError('Koordinat atau radius laboratorium belum dikonfigurasi dengan benar.', 409);
      }
      const distanceMeters = Math.round(distanceInMeters(coordinates, labCoordinates) * 10) / 10;
      if (!isInsideGeofence(coordinates, labCoordinates, radius)) {
        throw new CheckInError(`Presensi ditolak: jarak Anda ${distanceMeters} m, sedangkan radius lab ${radius} m.`, 403);
      }

      const startAt = session.startAt;
      if (!snapshot || typeof snapshot.gracePeriodMinutes !== 'number' || typeof snapshot.lateFineAmount !== 'number' || typeof startAt !== 'string') {
        throw new CheckInError('Snapshot konfigurasi dan waktu mulai sesi belum tersedia.', 409);
      }
      const checkInMs = Date.now();
      if (sessionWindow(session, checkInMs) !== 'active') {
        throw new CheckInError('Presensi hanya tersedia dalam rentang waktu sesi.', 409);
      }
      const checkedInAt = new Date(checkInMs).toISOString();
      const lateness = calculateLateness(startAt, checkedInAt, snapshot.gracePeriodMinutes);
      const attendance = {
        id: attendanceId,
        sessionId,
        labId,
        studentId,
        status: 'PRESENT',
        checkedInAt,
        isLate: lateness.isLate,
        lateMinutes: lateness.lateMinutes,
        latitude: coordinates.latitude,
        longitude: coordinates.longitude,
        accuracy: accuracy ?? null,
        distanceMeters,
        method: 'QR_LOCATION',
      };
      const existingFine = fineSnap.data();
      const fine = !existingFine && lateness.isLate && lateness.lateMinutes > 0 && snapshot.lateFineAmount > 0
        ? {
            id: attendanceId,
            studentId,
            sessionId,
            labId,
            amount: snapshot.lateFineAmount,
            reason: `Terlambat ${lateness.lateMinutes} menit`,
            status: 'unpaid',
            createdAt: checkedInAt,
          }
        : null;
      transaction.create(attendanceRef, attendance);
      if (fine) {
        transaction.create(fineRef, fine);
        enqueuePush(db, transaction, `fine_${attendanceId}`, {
          userId: studentId, title: 'Tagihan Denda Keterlambatan',
          body: 'Ada tagihan baru di Labora.', data: { type: 'fine_created', fineId: attendanceId },
        });
        transaction.create(db.collection('notifications').doc(`fine_${attendanceId}`), {
          id: `fine_${attendanceId}`,
          userId: studentId,
          title: 'Tagihan Denda Keterlambatan',
          body: `${fine.reason}. Denda sebesar Rp${fine.amount.toLocaleString('id-ID')} telah diterbitkan.`,
          type: 'fine_created',
          data: { fineId: attendanceId, sessionId, amount: fine.amount },
          isRead: false,
          createdAt: checkedInAt,
        });
      }
      return { attendance, fine };
    });

    res.status(201).json({
      attendanceDoc: result.attendance,
      fineDoc: result.fine,
    });
  } catch (error) {
    console.error('[Attendance Check-in Error]', error);
    const statusCode = error instanceof CheckInError ? error.statusCode : 500;
    res.status(statusCode).json({
      error: error instanceof Error ? error.message : 'Presensi gagal disimpan.',
    });
  }
}
