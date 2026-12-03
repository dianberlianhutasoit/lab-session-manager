import type { Request, Response } from 'express';
import { getFirestore } from 'firebase-admin/firestore';
import { enqueuePush } from '../notifications/push-queue.js';
import {
  calculateLateness,
  distanceInMeters,
  isInsideGeofence,
  validateCoordinates,
} from './attendance-helpers.js';

class CheckInError extends Error {
  constructor(message: string, readonly statusCode: number) {
    super(message);
  }
}

export async function handleCheckIn(req: Request, res: Response) {
  try {
    const studentId = res.locals.authenticatedUserId as string | undefined;
    const sessionId = typeof req.body?.sessionId === 'string' ? req.body.sessionId.trim() : '';
    const coordinates = {
      latitude: req.body?.latitude,
      longitude: req.body?.longitude,
    };
    const accuracy = req.body?.accuracy;

    if (!studentId) throw new CheckInError('Autentikasi praktikan wajib.', 401);
    if (!sessionId || sessionId.length > 128) throw new CheckInError('Sesi tidak valid.', 400);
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
      const legacyAttendanceRef = db.collection('attendance').doc(`attendance-${sessionId}-${studentId}`);
      const fineRef = db.collection('fines').doc(attendanceId);
      const [labSnap, membershipSnap, attendanceSnap, legacyAttendanceSnap, fineSnap] = await Promise.all([
        transaction.get(labRef),
        transaction.get(membershipRef),
        transaction.get(attendanceRef),
        transaction.get(legacyAttendanceRef),
        transaction.get(fineRef),
      ]);

      if (!labSnap.exists || labSnap.data()?.isActive === false) {
        throw new CheckInError('Laboratorium sesi tidak aktif atau tidak ditemukan.', 409);
      }
      const member = membershipSnap.data();
      if (!membershipSnap.exists || member?.role !== 'praktikan' || member?.isActive === false || member?.userId !== studentId) {
        throw new CheckInError('Anda bukan anggota aktif laboratorium sesi ini.', 403);
      }
      if (attendanceSnap.exists || legacyAttendanceSnap.exists || fineSnap.exists) {
        throw new CheckInError('Presensi atau izin sesi ini sudah tercatat.', 409);
      }

      const lab = labSnap.data()!;
      const geofence = session.snapshot ?? session.geofenceSnapshot;
      if ((session.roomId || lab.roomId) && !geofence) {
        throw new CheckInError('Sesi belum memiliki snapshot geofence ruangan. Hubungi Asprak.', 409);
      }
      const labCoordinates = {
        latitude: geofence ? geofence.latitude : lab.location?.latitude ?? lab.latitude,
        longitude: geofence ? geofence.longitude : lab.location?.longitude ?? lab.longitude,
      };
      const radius = geofence ? geofence.radiusMeters : lab.radiusMeters ?? lab.radius;
      if (!validateCoordinates(labCoordinates) || typeof radius !== 'number' || !Number.isFinite(radius) || radius <= 0) {
        throw new CheckInError('Koordinat atau radius laboratorium belum dikonfigurasi dengan benar.', 409);
      }
      const distanceMeters = Math.round(distanceInMeters(coordinates, labCoordinates) * 10) / 10;
      if (!isInsideGeofence(coordinates, labCoordinates, radius)) {
        throw new CheckInError(`Presensi ditolak: jarak Anda ${distanceMeters} m, sedangkan radius lab ${radius} m.`, 403);
      }

      const snapshot = session.snapshot ?? session.configSnapshot;
      const startAt = session.startAt;
      if (!snapshot || typeof snapshot.gracePeriodMinutes !== 'number' || typeof snapshot.lateFineAmount !== 'number' || typeof startAt !== 'string') {
        throw new CheckInError('Snapshot konfigurasi dan waktu mulai sesi belum tersedia.', 409);
      }
      const checkedInAt = new Date().toISOString();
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
        method: 'LOCATION',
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
      const legacyAttendance = {
        id: `attendance-${sessionId}-${studentId}`,
        sessionId,
        userId: studentId,
        userName: userSnap.data()?.name ?? 'Praktikan',
        userEmail: userSnap.data()?.email ?? '',
        recordedAt: checkedInAt,
        latitude: coordinates.latitude,
        longitude: coordinates.longitude,
        distanceMeters,
        method: 'LOCATION',
      };

      transaction.create(attendanceRef, attendance);
      transaction.create(legacyAttendanceRef, legacyAttendance);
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
      return { attendance, fine, legacyAttendance };
    });

    res.status(201).json({
      attendanceDoc: result.attendance,
      fineDoc: result.fine,
      legacyRecord: result.legacyAttendance,
    });
  } catch (error) {
    console.error('[Attendance Check-in Error]', error);
    const statusCode = error instanceof CheckInError ? error.statusCode : 500;
    res.status(statusCode).json({
      error: error instanceof Error ? error.message : 'Presensi gagal disimpan.',
    });
  }
}
