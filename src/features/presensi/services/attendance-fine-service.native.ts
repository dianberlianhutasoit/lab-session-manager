import { firestore as db } from '@/services/firebase';
import { COLLECTIONS, stripUndefined } from "@/services/firestore-service";
import type {
  AttendanceDoc,
  FineDoc,
  LeaveStatus,
} from "@/types";
import { doc, runTransaction } from "@react-native-firebase/firestore";
import {
  buildAttendanceId,
  buildFineId,
} from "@/features/presensi/fine-rules";
import {
  prepareLeaveApprovalEffects,
} from "./attendance-fine-helpers";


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
    reviewNote?: string;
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
  if (!db) throw new Error("Firestore tidak tersedia.");

  const firestoreDb = db;
  const leaveRef = doc(firestoreDb, COLLECTIONS.LEAVE_REQUESTS, input.requestId);
  const docId = buildAttendanceId(input.sessionId, input.studentId);
  const fineDocId = buildFineId(input.sessionId, input.studentId);
  const attendanceRef = doc(firestoreDb, COLLECTIONS.ATTENDANCES, docId);
  const fineRef = doc(firestoreDb, COLLECTIONS.FINES, fineDocId);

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

    if (
      input.decision === "APPROVED" &&
      fineSnap?.exists() &&
      fineSnap.data()?.status === "pending"
    ) {
      throw new Error(
        "Pengajuan izin belum dapat disetujui saat pembayaran masih diproses. Tunggu hasil pembayaran terlebih dahulu."
      );
    }

    const sessionData = input.decision === "APPROVED"
      ? (await transaction.get(doc(firestoreDb, COLLECTIONS.SESSIONS, input.sessionId))).data()
      : undefined;
    const labId = typeof sessionData?.labId === "string" ? sessionData.labId : "";
    if (input.decision === "APPROVED" && !labId) {
      throw new Error("Kelas sesi tidak tersedia untuk persetujuan izin.");
    }

    transaction.update(
        leaveRef,
        stripUndefined({
          status: input.decision,
          reviewedBy: input.metadata.reviewedBy,
          reviewedByName: input.metadata.reviewedByName,
          reviewedAt: input.metadata.reviewedAt,
          reviewNote: input.metadata.reviewNote,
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
      labId,
      reviewedAt: input.metadata.reviewedAt,
      leaveRequestId: input.requestId,
      existingAttendance,
      existingFine,
    });

    if (existingAttendance) {
      transaction.update(attendanceRef, { status: "EXCUSED", leaveRequestId: input.requestId });
    } else {
      transaction.set(attendanceRef, stripUndefined(effects.excusedAttendance));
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
