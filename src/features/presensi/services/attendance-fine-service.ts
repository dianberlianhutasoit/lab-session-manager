import { db } from "@/config/firebase";
import { COLLECTIONS, stripUndefined } from "@/services/firestore-service";
import type {
  AttendanceDoc,
  Attendance,
  FineDoc,
  LeaveStatus,
  SessionConfigSnapshot,
  SessionDoc,
} from "@/types";
import { doc, runTransaction } from "firebase/firestore";
import { requireSessionConfigSnapshot } from "@/features/asprak/services/session-snapshot-helpers";
import {
  buildAttendanceId,
  buildFineId,
} from "@/features/presensi/fine-rules";
import {
  prepareCheckInWithFine,
  prepareFineCreatedNotification,
  prepareLeaveApprovalEffects,
} from "./attendance-fine-helpers";

export interface CheckInWithFineTransactionInput {
  sessionId: string;
  studentId: string;
  labId?: string;
  checkedInAt: string;
  startAtFallback?: string;
  configFallback?: SessionConfigSnapshot;
  /** Legacy projection kept atomic during the transition to the Sprint 4 schema. */
  legacyRecord?: Attendance;
}

export interface CheckInWithFineTransactionResult {
  attendanceDoc: AttendanceDoc;
  fineDoc: FineDoc | null;
}

/**
 * Mencatat presensi praktikan (`attendances/{sessionId}_{studentId}`) sekaligus
 * mengevaluasi keterlambatan dan menerbitkan tagihan denda deterministik (`fines/{sessionId}_{studentId}`)
 * di dalam satu transaksi Firestore yang atomik dan idempoten.
 */
export async function firestoreCheckInWithFineTransaction(
  input: CheckInWithFineTransactionInput
): Promise<CheckInWithFineTransactionResult> {
  const fallbackStartAt = input.startAtFallback ?? input.checkedInAt;
  const fallbackLabId = input.labId?.trim() || "lab-default";

  if (!db) {
    const resolvedOfflineConfig = requireSessionConfigSnapshot(
      null,
      input.configFallback
    );
    return prepareCheckInWithFine({
      sessionId: input.sessionId,
      studentId: input.studentId,
      labId: fallbackLabId,
      sessionStartAt: fallbackStartAt,
      checkedInAt: input.checkedInAt,
      configSnapshot: resolvedOfflineConfig,
    });
  }

  const firestoreDb = db;
  const docId = buildAttendanceId(input.sessionId, input.studentId);
  const fineDocId = buildFineId(input.sessionId, input.studentId);
  const sessionRef = doc(firestoreDb, COLLECTIONS.SESSIONS, input.sessionId);
  const attendanceRef = doc(firestoreDb, COLLECTIONS.ATTENDANCES, docId);
  const fineRef = doc(firestoreDb, COLLECTIONS.FINES, fineDocId);
  const legacyAttendanceRef = input.legacyRecord
    ? doc(firestoreDb, COLLECTIONS.ATTENDANCE, input.legacyRecord.id)
    : null;

  return runTransaction(firestoreDb, async (transaction) => {
    const sessionSnap = await transaction.get(sessionRef);
    if (!sessionSnap.exists() || sessionSnap.data()?.status !== "OPEN") {
      throw new Error("Sesi ini sudah ditutup. Presensi tidak dapat dilakukan.");
    }

    const sessionData = sessionSnap.data() as Partial<SessionDoc> & {
      openedAt?: string;
    };
    const resolvedLabId = sessionData.labId || fallbackLabId;
    const membershipRef = doc(
      firestoreDb,
      COLLECTIONS.LAB_MEMBERS,
      `${resolvedLabId}_${input.studentId}`
    );
    const membershipSnap = await transaction.get(membershipRef);
    if (
      !membershipSnap.exists() ||
      membershipSnap.data()?.role !== "praktikan" ||
      membershipSnap.data()?.isActive === false ||
      membershipSnap.data()?.labId !== resolvedLabId ||
      membershipSnap.data()?.userId !== input.studentId
    ) {
      throw new Error("Anda bukan praktikan aktif pada laboratorium sesi ini.");
    }

    const existingAttendanceSnap = await transaction.get(attendanceRef);
    const existingAttendance = existingAttendanceSnap.exists()
      ? (existingAttendanceSnap.data() as AttendanceDoc)
      : null;

    if (existingAttendance) {
      throw new Error("Presensi atau izin Anda untuk sesi praktikum ini sudah tercatat sebelumnya.");
    }

    const existingFineSnap = await transaction.get(fineRef);
    const existingLegacyAttendanceSnap = legacyAttendanceRef
      ? await transaction.get(legacyAttendanceRef)
      : null;
    if (existingLegacyAttendanceSnap?.exists()) {
      throw new Error("Presensi Anda untuk sesi praktikum ini sudah tercatat sebelumnya.");
    }
    const existingFine = existingFineSnap.exists()
      ? ({ id: existingFineSnap.id, ...existingFineSnap.data() } as FineDoc)
      : null;

    const resolvedConfig = requireSessionConfigSnapshot(
      null,
      sessionData.configSnapshot ?? input.configFallback
    );
    const resolvedStartAt =
      sessionData.startAt || sessionData.openedAt || fallbackStartAt;
    const prepared = prepareCheckInWithFine({
      sessionId: input.sessionId,
      studentId: input.studentId,
      labId: resolvedLabId,
      sessionStartAt: resolvedStartAt,
      checkedInAt: input.checkedInAt,
      configSnapshot: resolvedConfig,
      existingFine,
    });

    transaction.set(attendanceRef, stripUndefined(prepared.attendanceDoc));
    if (legacyAttendanceRef && input.legacyRecord) {
      transaction.set(legacyAttendanceRef, stripUndefined(input.legacyRecord));
    }

    if (prepared.fineDoc && !existingFineSnap.exists()) {
      transaction.set(fineRef, stripUndefined(prepared.fineDoc));
      const fineNotificationId = `fine_${fineDocId}`;
      const fineNotificationRef = doc(
        firestoreDb,
        COLLECTIONS.NOTIFICATIONS,
        fineNotificationId
      );
      transaction.set(fineNotificationRef, {
        ...prepareFineCreatedNotification(prepared.fineDoc),
      });
    }

    return {
      attendanceDoc: prepared.attendanceDoc,
      fineDoc: prepared.fineDoc ?? existingFine,
    };
  });
}

export interface ReviewLeaveAndWaiveFineInput {
  requestId: string;
  decision: Exclude<LeaveStatus, "PENDING">;
  sessionId: string;
  studentId: string;
  labId?: string;
  metadata: {
    reviewedBy: string;
    reviewedByName: string;
    reviewedAt: string;
    reviewerNote?: string;
  };
}

export interface ReviewLeaveAndWaiveFineResult {
  excusedAttendance: AttendanceDoc | null;
  waivedFine: FineDoc | null;
}

/**
 * Meninjau pengajuan izin praktikan (`APPROVED` / `REJECTED`) di Firestore.
 * Jika disetujui (`APPROVED`), transaksi secara atomik:
 * 1. Mengubah status izin menjadi `APPROVED`.
 * 2. Mencatat/memperbarui `attendances/{sessionId}_{studentId}` menjadi `EXCUSED`.
 * 3. Membebaskan denda (`unpaid` -> `waived`) pada `fines/{sessionId}_{studentId}` bila ada.
 */
export async function firestoreReviewLeaveAndWaiveFineTransaction(
  input: ReviewLeaveAndWaiveFineInput
): Promise<ReviewLeaveAndWaiveFineResult> {
  if (!db) {
    if (input.decision !== "APPROVED") {
      return { excusedAttendance: null, waivedFine: null };
    }
    const effects = prepareLeaveApprovalEffects({
      sessionId: input.sessionId,
      studentId: input.studentId,
      labId: input.labId?.trim() || "lab-default",
      reviewedAt: input.metadata.reviewedAt,
    });
    return {
      excusedAttendance: effects.excusedAttendance,
      waivedFine: effects.fineWaiver?.allowed ? effects.fineWaiver.fine : null,
    };
  }

  const firestoreDb = db;
  const leaveRef = doc(firestoreDb, COLLECTIONS.LEAVE_REQUESTS, input.requestId);
  const docId = buildAttendanceId(input.sessionId, input.studentId);
  const fineDocId = buildFineId(input.sessionId, input.studentId);
  const attendanceRef = doc(firestoreDb, COLLECTIONS.ATTENDANCES, docId);
  const fineRef = doc(firestoreDb, COLLECTIONS.FINES, fineDocId);
  const legacyAttendanceRef = doc(
    firestoreDb,
    COLLECTIONS.ATTENDANCE,
    `attendance-${input.sessionId}-${input.studentId}`
  );

  return runTransaction(firestoreDb, async (transaction) => {
    const leaveSnap = await transaction.get(leaveRef);
    if (!leaveSnap.exists()) {
      throw new Error("Pengajuan izin tidak ditemukan.");
    }
    const leaveData = leaveSnap.data();
    if (
      leaveData?.status !== "PENDING" ||
      leaveData?.sessionId !== input.sessionId ||
      (leaveData?.userId ?? leaveData?.studentId) !== input.studentId
    ) {
      throw new Error("Pengajuan izin sudah diproses atau tidak sesuai dengan praktikan dan sesi.");
    }
    const attendanceSnap =
      input.decision === "APPROVED" ? await transaction.get(attendanceRef) : null;
    const fineSnap =
      input.decision === "APPROVED" ? await transaction.get(fineRef) : null;
    const legacyAttendanceSnap =
      input.decision === "APPROVED"
        ? await transaction.get(legacyAttendanceRef)
        : null;

    if (
      input.decision === "APPROVED" &&
      fineSnap?.exists() &&
      fineSnap.data()?.status === "pending"
    ) {
      throw new Error(
        "Pengajuan izin belum dapat disetujui saat pembayaran masih diproses. Tunggu hasil pembayaran terlebih dahulu."
      );
    }

    transaction.update(
        leaveRef,
        stripUndefined({
          status: input.decision,
          reviewedBy: input.metadata.reviewedBy,
          reviewedByName: input.metadata.reviewedByName,
          reviewedAt: input.metadata.reviewedAt,
          reviewerNote: input.metadata.reviewerNote,
        })
      );

    if (input.decision !== "APPROVED") {
      return { excusedAttendance: null, waivedFine: null };
    }

    const existingAttendance = attendanceSnap?.exists()
      ? ({ id: attendanceSnap.id, ...attendanceSnap.data() } as AttendanceDoc)
      : null;
    const existingFine = fineSnap?.exists()
      ? ({ id: fineSnap.id, ...fineSnap.data() } as FineDoc)
      : null;

    const effects = prepareLeaveApprovalEffects({
      sessionId: input.sessionId,
      studentId: input.studentId,
      labId: input.labId?.trim() || existingAttendance?.labId || "lab-default",
      reviewedAt: input.metadata.reviewedAt,
      existingAttendance,
      existingFine,
    });

    transaction.set(attendanceRef, stripUndefined(effects.excusedAttendance));
    if (legacyAttendanceSnap?.exists()) {
      transaction.delete(legacyAttendanceRef);
    }

    let waivedFine: FineDoc | null = null;
    if (effects.fineWaiver?.allowed && fineSnap?.exists()) {
      transaction.update(fineRef, { status: "waived" });
      waivedFine = effects.fineWaiver.fine;
    }

    return {
      excusedAttendance: effects.excusedAttendance,
      waivedFine,
    };
  });
}
