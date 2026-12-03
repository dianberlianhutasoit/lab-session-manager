import type { LabDoc, LabMemberDoc } from '@/types';

export type DashboardRange = 'today' | 'week' | 'month';

export type BulkImportType = 'labs' | 'praktikan' | 'asprak';

export type BulkTemplateFormat = 'csv' | 'xlsx';

export type BulkRowDecision = 'accepted' | 'denied';

export interface CourseFormInput {
  name: string;
  /** Opsional: bila kosong, kode dibuat otomatis dari inisial nama */
  code?: string;
  totalMeetings: number;
  gracePeriodMinutes: number;
  lateFineAmount: number;
}

/** Form Tambah / Edit Laboratorium (ruangan). */
export interface RoomFormInput {
  name: string;
  building: string;
  address?: string;
  latitude: number;
  longitude: number;
  radiusMeters: number;
  capacity?: number;
}

export interface AslabLabFormInput {
  courseId: string;
  /** Ruangan (rooms) tempat kelas dilaksanakan */
  roomId?: string;
  name: string;
  building: string;
  address: string;
  latitude: number;
  longitude: number;
  radiusMeters: number;
  gracePeriodMinutes: number;
  lateFineAmount: number;
  capacity?: number;
  description?: string;
}

/** Baris import kelas: nama kelas (mis. A1) + ruangan dari master rooms. */
export interface BulkLabRow {
  rowId: string;
  rowNumber: number;
  decision: BulkRowDecision;
  /** Nama kelas, mis. "A1" */
  name: string;
  /** ID ruangan (rooms); diisi otomatis bila ruangan cocok dengan nama + gedung */
  roomId: string;
  roomName: string;
  building: string;
  gracePeriodMinutes: string;
  lateFineAmount: string;
  errors: string[];
}

export interface BulkMemberRow {
  rowId: string;
  rowNumber: number;
  decision: BulkRowDecision;
  userId: string;
  email: string;
  nim: string;
  name: string;
  matchedUserId: string | null;
  matchedUserName: string | null;
  matchedUserRole: string | null;
  errors: string[];
}

export interface TransferMemberPayload {
  fromLabId: string;
  toLabId: string;
  userId: string;
  role: LabMemberDoc['role'];
}

export interface LabWithStats {
  lab: LabDoc;
  courseCode: string;
  courseName: string;
  praktikanCount: number;
  asprakCount: number;
}
