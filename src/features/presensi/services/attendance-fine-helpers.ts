import type {
  AttendanceDoc,
  FineDoc,
  SessionConfigSnapshot,
} from "@/types";
import {
  applyFineWaiver,
  buildAttendanceId,
  createFinePayload,
  type FineWaiverResult,
} from "@/features/presensi/fine-rules";
import { evaluateCheckInLateness } from "@/features/presensi/late-calculation";

export interface PrepareCheckInWithFineInput {
  sessionId: string;
  studentId: string;
  labId: string;
  sessionStartAt: string;
  checkedInAt: string;
  configSnapshot: SessionConfigSnapshot;
  existingFine?: FineDoc | null;
}

export interface PreparedCheckInWithFineResult {
  attendanceDoc: AttendanceDoc;
  fineDoc: FineDoc | null;
}

// Siapkan notifikasi denda
export function prepareFineCreatedNotification(fine: FineDoc) {
  const id = `fine_${fine.id}`;
  return {
    id,
    userId: fine.studentId,
    title: "Tagihan Denda Keterlambatan",
    body: `${fine.reason}. Denda sebesar Rp${fine.amount.toLocaleString("id-ID")} telah diterbitkan.`,
    type: "fine_created" as const,
    data: {
      fineId: fine.id,
      sessionId: fine.sessionId,
      amount: fine.amount,
    },
    isRead: false,
    createdAt: fine.createdAt,
  };
}

// Siapkan presensi denda
export function prepareCheckInWithFine(
  input: PrepareCheckInWithFineInput
): PreparedCheckInWithFineResult {
  const lateness = evaluateCheckInLateness(
    input.sessionStartAt,
    input.checkedInAt,
    input.configSnapshot.gracePeriodMinutes
  );

  const deterministicId = buildAttendanceId(input.sessionId, input.studentId);

  const attendanceDoc: AttendanceDoc = {
    id: deterministicId,
    sessionId: input.sessionId.trim(),
    labId: input.labId.trim() || "lab-default",
    studentId: input.studentId.trim(),
    status: "PRESENT",
    checkedInAt: lateness.checkedInAt,
    isLate: lateness.isLate,
    lateMinutes: lateness.lateMinutes,
  };

  const fineDoc = input.existingFine
    ? null
    : createFinePayload({
        sessionId: input.sessionId,
        studentId: input.studentId,
        labId: input.labId.trim() || "lab-default",
        configSnapshot: input.configSnapshot,
        isLate: lateness.isLate,
        lateMinutes: lateness.lateMinutes,
        createdAt: lateness.checkedInAt,
      });

  return {
    attendanceDoc,
    fineDoc,
  };
}

export interface PrepareLeaveApprovalInput {
  sessionId: string;
  studentId: string;
  labId: string;
  reviewedAt: string;
  leaveRequestId?: string;
  existingAttendance?: AttendanceDoc | null;
  existingFine?: FineDoc | null;
}

export interface PreparedLeaveApprovalEffects {
  excusedAttendance: AttendanceDoc;
  fineWaiver: FineWaiverResult | null;
}

// Siapkan efek izin
export function prepareLeaveApprovalEffects(
  input: PrepareLeaveApprovalInput
): PreparedLeaveApprovalEffects {
  const deterministicId = buildAttendanceId(input.sessionId, input.studentId);

  const excusedAttendance: AttendanceDoc = input.existingAttendance
    ? {
        ...input.existingAttendance,
        status: "EXCUSED",
        ...(input.leaveRequestId ? { leaveRequestId: input.leaveRequestId } : {}),
      }
    : {
        id: deterministicId,
        sessionId: input.sessionId.trim(),
        labId: input.labId.trim() || "lab-default",
        studentId: input.studentId.trim(),
        status: "EXCUSED",
        ...(input.leaveRequestId ? { leaveRequestId: input.leaveRequestId } : {}),
        isLate: false,
        lateMinutes: 0,
      };

  const fineWaiver = input.existingFine
    ? applyFineWaiver(input.existingFine)
    : null;

  return {
    excusedAttendance,
    fineWaiver,
  };
}
