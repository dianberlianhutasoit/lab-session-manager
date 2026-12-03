import { db } from "@/config/firebase";
import { sessionDocumentId, validateSessionTimes } from "@/features/asprak/services/canonical-session";
import {
  attendance as initialAttendance,
  classes as initialClasses,
  labs as initialLabs,
  leaveRequests as initialLeaveRequests,
  schedules as initialSchedules,
  sessions as initialSessions,
  statusLogs as initialStatusLogs,
  users as initialUsers,
} from "@/data/dummy";
import type {
  Attendance,
  CanonicalSession,
  Lab,
  LabClass,
  LeaveRequest,
  LeaveStatus,
  Schedule,
  Session,
  SessionStatus,
  SessionStatusLog,
} from "@/types";
import {
  collection,
  deleteDoc,
  doc,
  getDocs,
  onSnapshot,
  query,
  runTransaction,
  setDoc,
  updateDoc,
  where,
  writeBatch,
  type Unsubscribe,
} from "firebase/firestore";

export const COLLECTIONS = {
  CLASSES: "classes",
  SCHEDULES: "schedules",
  SESSIONS: "sessions",
  STATUS_LOGS: "session_status_logs",
  ATTENDANCE: "attendance",
  ATTENDANCES: "attendances",
  LEAVE_REQUESTS: "leave_requests",
  USERS: "users",
  LABS: "labs",
  ROOMS: "rooms",
  COURSES: "courses",
  LAB_MEMBERS: "labMembers",
  FINES: "fines",
  NOTIFICATIONS: "notifications",
} as const;

/**
 * Menghapus properti bernilai undefined agar aman dikirim ke Firestore
 */
export function stripUndefined<T extends Record<string, any>>(
  obj: T,
): Record<string, any> {
  const cleaned: Record<string, any> = {};
  for (const [key, value] of Object.entries(obj)) {
    if (value !== undefined) {
      cleaned[key] = value;
    }
  }
  return cleaned;
}

/**
 * Berlangganan perubahan koleksi secara real-time dari Firestore (onSnapshot)
 */
export function subscribeToCollection<T>(
  collectionName: string,
  onData: (items: T[]) => void,
  onError?: (err: Error) => void,
  filter?: { field: string; value: string },
): Unsubscribe | null {
  if (!db) return null;

  const colRef = collection(db, collectionName);
  const source = filter
    ? query(colRef, where(filter.field, "==", filter.value))
    : colRef;
  return onSnapshot(
    source,
    (snapshot) => {
      const items: T[] = [];
      snapshot.forEach((docSnap) => {
        items.push({ id: docSnap.id, ...docSnap.data() } as T);
      });
      onData(items);
    },
    (error) => {
      console.warn(`[Firestore] Error listening to ${collectionName}:`, error);
      onError?.(error);
    },
  );
}

/**
 * SRS-09: Real-time listener presensi spesifik sesi menggunakan query + onSnapshot
 */
export function subscribeToSessionAttendance(
  sessionId: string,
  onData: (items: Attendance[]) => void,
  onError?: (err: Error) => void,
): Unsubscribe | null {
  if (!db || !sessionId) return null;

  const q = query(
    collection(db, COLLECTIONS.ATTENDANCE),
    where("sessionId", "==", sessionId),
  );

  return onSnapshot(
    q,
    (snapshot) => {
      const items: Attendance[] = [];
      snapshot.forEach((docSnap) => {
        items.push({ id: docSnap.id, ...docSnap.data() } as Attendance);
      });
      onData(items);
    },
    (error) => {
      console.warn(
        `[Firestore] Error listening to session attendance (${sessionId}):`,
        error,
      );
      onError?.(error);
    },
  );
}

/**
 * SRS-09 & SRS-10: Real-time listener pengajuan izin spesifik sesi menggunakan query + onSnapshot
 */
export function subscribeToSessionLeaveRequests(
  sessionId: string,
  onData: (items: LeaveRequest[]) => void,
  onError?: (err: Error) => void,
): Unsubscribe | null {
  if (!db || !sessionId) return null;

  const q = query(
    collection(db, COLLECTIONS.LEAVE_REQUESTS),
    where("sessionId", "==", sessionId),
  );

  return onSnapshot(
    q,
    (snapshot) => {
      const items: LeaveRequest[] = [];
      snapshot.forEach((docSnap) => {
        items.push({ id: docSnap.id, ...docSnap.data() } as LeaveRequest);
      });
      onData(items);
    },
    (error) => {
      console.warn(
        `[Firestore] Error listening to session leave requests (${sessionId}):`,
        error,
      );
      onError?.(error);
    },
  );
}

/**
 * Seed data awal ke Firestore jika koleksi classes & sessions masih kosong
 */
export async function seedInitialFirestoreDataIfEmpty(): Promise<void> {
  if (!db) return;

  try {
    const classesSnap = await getDocs(collection(db, COLLECTIONS.CLASSES));
    const sessionsSnap = await getDocs(collection(db, COLLECTIONS.SESSIONS));

    if (!classesSnap.empty || !sessionsSnap.empty) {
      // Pastikan koordinat lab selalu tersinkron ke koordinat terbaru
      await syncLabCoordinatesToFirestore();
      return;
    }

    const batch = writeBatch(db);
    const now = new Date().toISOString();

    for (const u of initialUsers) {
      batch.set(doc(db, COLLECTIONS.USERS, u.id), stripUndefined(u));
    }

    for (const cls of initialClasses) {
      batch.set(
        doc(db, COLLECTIONS.CLASSES, cls.id),
        stripUndefined({ ...cls, createdAt: now, updatedAt: now }),
      );
    }

    for (const sch of initialSchedules) {
      batch.set(doc(db, COLLECTIONS.SCHEDULES, sch.id), stripUndefined(sch));
    }

    for (const sess of initialSessions) {
      batch.set(
        doc(db, COLLECTIONS.SESSIONS, sess.id),
        stripUndefined({ ...sess, createdAt: now, updatedAt: now }),
      );
    }

    for (const log of initialStatusLogs) {
      batch.set(doc(db, COLLECTIONS.STATUS_LOGS, log.id), stripUndefined(log));
    }

    for (const att of initialAttendance) {
      batch.set(doc(db, COLLECTIONS.ATTENDANCE, att.id), stripUndefined(att));
    }

    for (const leave of initialLeaveRequests) {
      batch.set(
        doc(db, COLLECTIONS.LEAVE_REQUESTS, leave.id),
        stripUndefined(leave),
      );
    }

    for (const lab of initialLabs) {
      batch.set(doc(db, COLLECTIONS.LABS, lab.id), stripUndefined(lab));
    }

    await batch.commit();
  } catch (error) {
    console.warn("[Firestore] Gagal melakukan seed data awal:", error);
  }
}

/**
 * Sinkronkan koordinat laboratorium ke Firestore agar mengikuti konfigurasi terbaru
 */
export async function syncLabCoordinatesToFirestore(): Promise<void> {
  if (!db) return;
  try {
    const batch = writeBatch(db);
    for (const lab of initialLabs) {
      batch.set(
        doc(db, COLLECTIONS.LABS, lab.id),
        stripUndefined({
          name: lab.name,
          code: lab.code,
          building: lab.building,
          latitude: lab.latitude,
          longitude: lab.longitude,
          radius: lab.radius,
          capacity: lab.capacity,
          description: lab.description,
          isActive: lab.isActive,
        }),
        { merge: true },
      );
    }
    await batch.commit();
  } catch (error) {
    console.warn("[Firestore] Gagal menyinkronkan koordinat lab:", error);
  }
}

/**
 * SRS-07: Create Kelas Praktikum di Firestore (collection: classes)
 */
export async function firestoreCreateClass(labClass: LabClass): Promise<void> {
  if (!db) return;
  const now = new Date().toISOString();
  await setDoc(
    doc(db, COLLECTIONS.CLASSES, labClass.id),
    stripUndefined({
      ...labClass,
      createdAt: labClass.createdAt ?? now,
      updatedAt: now,
    }),
  );
}

/**
 * SRS-07: Update Kelas Praktikum & sinkronisasi ke jadwal terkait di Firestore
 */
export async function firestoreUpdateClass(
  classId: string,
  updates: Partial<LabClass>,
  relatedScheduleIds: string[],
): Promise<void> {
  if (!db) return;
  const batch = writeBatch(db);
  const now = new Date().toISOString();

  batch.update(
    doc(db, COLLECTIONS.CLASSES, classId),
    stripUndefined({
      ...updates,
      updatedAt: now,
    }),
  );

  const scheduleSyncPayload = stripUndefined({
    courseCode: updates.courseCode,
    title: updates.title,
    className: updates.className,
  });

  if (Object.keys(scheduleSyncPayload).length > 0) {
    for (const scheduleId of relatedScheduleIds) {
      batch.update(
        doc(db, COLLECTIONS.SCHEDULES, scheduleId),
        scheduleSyncPayload,
      );
    }
  }

  await batch.commit();
}

/**
 * SRS-07: Delete Kelas Praktikum di Firestore (collection: classes)
 */
export async function firestoreDeleteClass(classId: string): Promise<void> {
  if (!db) return;
  await deleteDoc(doc(db, COLLECTIONS.CLASSES, classId));
}

/**
 * SRS-07: Create Jadwal & Sesi Praktikum secara atomik di Firestore (collections: schedules & sessions)
 */
export async function firestoreSaveCanonicalSession(record: CanonicalSession, edit = false): Promise<string> {
  if (!db) throw new Error("Firestore tidak tersedia.");
  const firestoreDb = db;
  const id = sessionDocumentId(record.labId, record.sessionNumber);
  validateSessionTimes(record.startAt, record.endAt);
  const ref = doc(firestoreDb, COLLECTIONS.SESSIONS, id);
  await runTransaction(firestoreDb, async (tx) => {
    const current = await tx.get(ref);
    if (edit) {
      const stored = current.data();
      if (!stored?.roomId || stored.status !== "SCHEDULED") throw new Error("Sesi tidak dapat diedit.");
      tx.update(ref, stripUndefined({
        roomId: record.roomId, asprakId: record.asprakId, title: record.title,
        startAt: record.startAt, endAt: record.endAt, updatedAt: record.updatedAt,
        lastUpdatedBy: record.lastUpdatedBy,
      }));
    } else {
      if (current.exists()) throw new Error("Nomor pertemuan sudah digunakan pada kelas ini.");
      tx.set(ref, stripUndefined(record));
    }
  });
  return id;
}

export async function firestoreCreateSessionAndSchedule(
  schedule: Schedule,
  session: Session,
): Promise<void> {
  if (!db) return;
  const batch = writeBatch(db);
  const now = new Date().toISOString();

  batch.set(
    doc(db, COLLECTIONS.SCHEDULES, schedule.id),
    stripUndefined(schedule),
  );
  batch.set(
    doc(db, COLLECTIONS.SESSIONS, session.id),
    stripUndefined({
      ...session,
      createdAt: session.createdAt ?? now,
      updatedAt: now,
    }),
  );

  await batch.commit();
}

/**
 * SRS-07: Update Jadwal & Sesi Praktikum secara atomik di Firestore
 */
export async function firestoreUpdateSessionAndSchedule(
  sessionId: string,
  scheduleId: string,
  sessionUpdates: Partial<Session>,
  scheduleUpdates: Partial<Schedule>,
): Promise<void> {
  if (!db) return;
  const batch = writeBatch(db);
  const now = new Date().toISOString();

  batch.update(
    doc(db, COLLECTIONS.SESSIONS, sessionId),
    stripUndefined({
      ...sessionUpdates,
      updatedAt: now,
    }),
  );

  batch.update(
    doc(db, COLLECTIONS.SCHEDULES, scheduleId),
    stripUndefined(scheduleUpdates),
  );

  await batch.commit();
}

/**
 * SRS-07: Delete Jadwal & Sesi Praktikum beserta presensi terkait di Firestore
 */
export async function firestoreDeleteSessionAndSchedule(
  sessionId: string,
  scheduleId: string,
  attendanceIds: string[],
): Promise<void> {
  if (!db) return;
  const batch = writeBatch(db);

  batch.delete(doc(db, COLLECTIONS.SESSIONS, sessionId));
  if (scheduleId) {
    batch.delete(doc(db, COLLECTIONS.SCHEDULES, scheduleId));
  }
  for (const attId of attendanceIds) {
    batch.delete(doc(db, COLLECTIONS.ATTENDANCE, attId));
  }

  await batch.commit();
}

/**
 * SRS-08: Update status sesi (OPEN / CLOSED) beserta metadata waktu & log audit di Firestore
 */
export async function firestoreUpdateSessionStatus(
  sessionId: string,
  status: SessionStatus,
  metadata?: {
    openedAt?: string;
    closedAt?: string;
    lastUpdatedBy?: string;
  },
  statusLog?: SessionStatusLog,
): Promise<void> {
  if (!db) return;
  const batch = writeBatch(db);
  const now = new Date().toISOString();

  batch.update(
    doc(db, COLLECTIONS.SESSIONS, sessionId),
    stripUndefined({
      status,
      openedAt: metadata?.openedAt,
      closedAt: metadata?.closedAt,
      lastUpdatedBy: metadata?.lastUpdatedBy,
      updatedAt: now,
    }),
  );

  if (statusLog) {
    batch.set(
      doc(db, COLLECTIONS.STATUS_LOGS, statusLog.id),
      stripUndefined(statusLog),
    );
  }

  await batch.commit();
}

/**
 * SRS-08: Menutup beberapa sesi terbuka sekaligus secara atomik (Batch Close)
 */
export async function firestoreBatchCloseSessions(
  sessionIds: string[],
  closedAt: string,
  lastUpdatedBy: string,
  logs: SessionStatusLog[],
): Promise<void> {
  if (!db || sessionIds.length === 0) return;
  const batch = writeBatch(db);

  for (const sessionId of sessionIds) {
    batch.update(
      doc(db, COLLECTIONS.SESSIONS, sessionId),
      stripUndefined({
        status: "CLOSED" as SessionStatus,
        closedAt,
        lastUpdatedBy,
        updatedAt: closedAt,
      }),
    );
  }

  for (const log of logs) {
    batch.set(doc(db, COLLECTIONS.STATUS_LOGS, log.id), stripUndefined(log));
  }

  await batch.commit();
}

/**
 * SRS-04 & SRS-05: Catat presensi praktikan di Firestore dengan composite ID dan transaksi atomik:
 * 1. Validasi status sesi OPEN di dalam transaksi (SRS-04)
 * 2. Cegah presensi ganda melalui composite ID (${sessionId}_${userId}) & verifikasi keberadaan dokumen (SRS-05)
 */
export async function firestoreRecordAttendance(
  record: Attendance,
): Promise<void> {
  if (!db) return;

  const compositeDocId = record.id.startsWith("attendance-")
    ? record.id
    : `${record.sessionId}_${record.userId}`;

  const attendanceRef = doc(db, COLLECTIONS.ATTENDANCE, compositeDocId);
  const sessionRef = doc(db, COLLECTIONS.SESSIONS, record.sessionId);

  await runTransaction(db, async (transaction) => {
    // 1. Validasi status sesi di tingkat transaksi (SRS-04)
    const sessionSnapshot = await transaction.get(sessionRef);
    if (
      !sessionSnapshot.exists() ||
      sessionSnapshot.data()?.status !== "OPEN"
    ) {
      throw new Error(
        "Sesi ini sudah ditutup. Presensi tidak dapat dilakukan.",
      );
    }

    // 2. Cegah presensi ganda melalui composite document ID (SRS-05)
    const existingSnap = await transaction.get(attendanceRef);
    if (existingSnap.exists()) {
      throw new Error(
        "Presensi Anda untuk sesi praktikum ini sudah tercatat sebelumnya.",
      );
    }

    transaction.set(
      attendanceRef,
      stripUndefined({
        ...record,
        id: compositeDocId,
      }),
    );
  });
}

/**
 * SRS-11: Simpan pengajuan izin baru praktikan ke Firestore (collection: leave_requests)
 */
export async function firestoreSubmitLeaveRequest(
  request: LeaveRequest,
): Promise<void> {
  if (!db) return;
  await setDoc(
    doc(db, COLLECTIONS.LEAVE_REQUESTS, request.id),
    stripUndefined(request),
  );
}

/**
 * SRS-10: Simpan keputusan peninjauan izin praktikan (APPROVED / REJECTED) di Firestore
 */
export async function firestoreReviewLeaveRequest(
  requestId: string,
  decision: LeaveStatus,
  metadata: {
    reviewedBy: string;
    reviewedByName: string;
    reviewedAt: string;
    reviewerNote?: string;
  },
): Promise<void> {
  if (!db) return;
  await updateDoc(
    doc(db, COLLECTIONS.LEAVE_REQUESTS, requestId),
    stripUndefined({
      status: decision,
      reviewedBy: metadata.reviewedBy,
      reviewedByName: metadata.reviewedByName,
      reviewedAt: metadata.reviewedAt,
      reviewerNote: metadata.reviewerNote,
    }),
  );
}

/**
 * SRS-07 Sprint 3: Tambah data laboratorium baru ke Firestore (collection: labs)
 */
export async function firestoreCreateLab(lab: Lab): Promise<void> {
  if (!db) return;
  const now = new Date().toISOString();
  await setDoc(
    doc(db, COLLECTIONS.LABS, lab.id),
    stripUndefined({
      ...lab,
      createdAt: lab.createdAt || now,
      updatedAt: now,
    }),
  );
}

/**
 * SRS-07 Sprint 3: Perbarui data laboratorium di Firestore (collection: labs)
 */
export async function firestoreUpdateLab(
  labId: string,
  updates: Partial<Lab>,
): Promise<void> {
  if (!db) return;
  const now = new Date().toISOString();
  await updateDoc(
    doc(db, COLLECTIONS.LABS, labId),
    stripUndefined({
      ...updates,
      updatedAt: now,
    }),
  );
}

/**
 * SRS-07 Sprint 3: Hapus laboratorium dari Firestore (collection: labs)
 */
export async function firestoreDeleteLab(labId: string): Promise<void> {
  if (!db) return;
  await deleteDoc(doc(db, COLLECTIONS.LABS, labId));
}

/**
 * Update status pembayaran denda di Firestore (collection: fines)
 */
export async function firestorePayFine(
  fineId: string,
  paymentMethod: string = "QRIS Laboratorium",
): Promise<void> {
  if (!db) return;
  const today = new Date().toLocaleDateString("id-ID", {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
  await updateDoc(
    doc(db, COLLECTIONS.FINES, fineId),
    stripUndefined({
      status: "LUNAS",
      paymentDate: today,
      paymentMethod,
      updatedAt: new Date().toISOString(),
    }),
  );
}
