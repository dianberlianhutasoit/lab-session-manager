import { isFirebaseConfigured } from '@/config/firebase';
import { firestore as db } from '@/services/firebase';
import { COLLECTIONS, stripUndefined } from "@/services/firestore-service";
import type {
  AttendanceDoc,
  Attendance,
  FineDoc,
  LeaveStatus,
  SessionConfigSnapshot,
} from "@/types";
import { doc, runTransaction } from "@react-native-firebase/firestore";
import { requireSessionConfigSnapshot } from "@/features/asprak/services/session-snapshot-helpers";
import { submitVerifiedCheckIn } from './attendance-api';
import {
  buildAttendanceId,
  buildFineId,
} from "@/features/presensi/fine-rules";
import {
  prepareCheckInWithFine,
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
  legacyRecord: Attendance;
  location: { latitude: number; longitude: number; accuracy?: number | null };
}

export interface CheckInWithFineTransactionResult {
  attendanceDoc: AttendanceDoc;
  fineDoc: FineDoc | null;
  legacyRecord: Attendance;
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

  if (!isFirebaseConfigured || !db) {
    if (isFirebaseConfigured) throw new Error('Firebase Firestore belum siap.');
    const resolvedOfflineConfig = requireSessionConfigSnapshot(
      null,
      input.configFallback
    );
    return {
      ...prepareCheckInWithFine({
        sessionId: input.sessionId,
        studentId: input.studentId,
        labId: fallbackLabId,
        sessionStartAt: fallbackStartAt,
        checkedInAt: input.checkedInAt,
        configSnapshot: resolvedOfflineConfig,
      }),
      legacyRecord: input.legacyRecord,
    };
  }

  return submitVerifiedCheckIn({ sessionId: input.sessionId, ...input.location });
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
  if (!isFirebaseConfigured || !db) {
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
      leaveRequestId: input.requestId,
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
