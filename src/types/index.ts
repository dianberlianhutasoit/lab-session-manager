/** Role baku aplikasi: aslab (Asisten Laboratorium), asprak (Asisten Praktikum), praktikan. */
export type Role = "praktikan" | "asprak" | "aslab";

export type SessionStatus = "SCHEDULED" | "OPEN" | "CLOSED";

export type SprintSessionStatus = "SCHEDULED" | "OPEN" | "CLOSED";

export type LeaveStatus = "PENDING" | "APPROVED" | "REJECTED";

export type LeaveCategory =
  | "SAKIT"
  | "DISPENSASI"
  | "IZIN_AKADEMIK"
  | "LAINNYA";

export interface User {
  id: string;
  uid?: string;
  name: string;
  email: string;
  role: Role;
  nim?: string;
  createdAt?: string;
}

/**
 * Sprint 4 Contract — courses/{courseId} (Owned by Dev A)
 */
export interface CourseDoc {
  isActive?: boolean;
  id: string;
  code: string;
  name: string;
  /** Jumlah pertemuan praktikum dalam satu semester */
  totalMeetings?: number;
  /** Aturan keterlambatan default praktikum (toleransi & denda) */
  attendanceConfig?: LabAttendanceConfig;
  createdAt?: string;
  updatedAt?: string;
}

export interface LabLocation {
  name: string;
  address: string;
  latitude: number;
  longitude: number;
}

export interface LabAttendanceConfig {
  gracePeriodMinutes: number;
  lateFineAmount: number;
}

/**
 * Sprint 4 Contract — labs/{labId} (Owned by Dev A)
 * Tetap menyertakan field kompatibilitas maps/sesi (building, latitude, longitude, radius).
 */
export interface Lab {
  id: string;
  roomId?: string;
  courseId?: string;
  name: string;
  aslabId?: string;
  location?: LabLocation;
  radiusMeters?: number;
  attendanceConfig?: LabAttendanceConfig;
  code?: string;
  building: string;
  latitude: number;
  longitude: number;
  radius: number;
  capacity?: number;
  description?: string;
  isActive?: boolean;
  createdAt?: string;
  updatedAt?: string;
}

export interface LabDoc {
  id: string;
  courseId: string;
  /** Ruangan (rooms) tempat kelas ini dilaksanakan */
  roomId?: string;
  name: string;
  aslabId: string;
  location: LabLocation;
  radiusMeters: number;
  attendanceConfig: LabAttendanceConfig;
  // Mirror flat fields for backward compatibility with existing map/session screens
  building: string;
  latitude: number;
  longitude: number;
  radius: number;
  code?: string;
  capacity?: number;
  description?: string;
  isActive?: boolean;
  createdAt?: string;
  updatedAt?: string;
}

export interface GeofenceSnapshot {
  latitude: number;
  longitude: number;
  radiusMeters: number;
}

export type SessionSnapshot = SessionConfigSnapshot & GeofenceSnapshot;

/** Persisted V2 record; legacy aliases are derived only for existing readers. */
export interface CanonicalSession {
  labId: string;
  courseId: string;
  roomId: string;
  asprakId: string;
  substituteAsprakId?: string | null;
  /** Salinan users.name asprak, ditulis server saat jadwal dibuat/diubah (untuk tampilan praktikan) */
  asprakName?: string | null;
  substituteAsprakName?: string | null;
  rosterSnapshot?: string[];
  sessionNumber: number;
  title?: string;
  startAt: string;
  endAt: string;
  status: SessionStatus;
  snapshot?: SessionSnapshot;
  openedAt?: string;
  openedBy?: string;
  closedAt?: string;
  closedBy?: string;
  createdAt: string;
  updatedAt?: string;
  lastUpdatedBy?: string;
}

export interface RoomDoc extends GeofenceSnapshot {
  id: string;
  name: string;
  building: string;
  address?: string;
  capacity?: number;
  isActive: boolean;
  createdAt: string;
  updatedAt?: string;
}

/**
 * Sprint 4 Contract — labMembers/{labId_userId} (Owned by Dev A)
 */
export interface LabMemberDoc {
  id: string; // format: `${labId}_${userId}`
  labId: string;
  userId: string;
  role: "praktikan" | "asprak";
  assignedAt: string;
  isActive?: boolean;
  removedAt?: string | null;
}

/**
 * Sprint 4 Contract — sessions/{sessionId} (Read by Dev A, Owned by Dev B)
 */
export interface SprintSessionDoc extends CanonicalSession {
  id: string;
  title: string;
  status: SprintSessionStatus;
}

/**
 * Sprint 4 Contract — attendances/{sessionId_studentId} (Read by Dev A, Owned by Dev B)
 */
export interface SprintAttendanceDoc {
  id: string;
  sessionId: string;
  labId: string;
  studentId: string;
  status: "PRESENT" | "EXCUSED" | "ABSENT";
  checkedInAt: string;
  isLate: boolean;
  lateMinutes: number;
}

/**
 * Sprint 4 Contract — fines/{sessionId_studentId} (Read by Dev A)
 */
export type FineStatus =
  | "unpaid"
  | "pending"
  | "paid"
  | "waived"
  | "BELUM_DIBAYAR"
  | "MENUNGGU"
  | "LUNAS"
  | "DIBEBASKAN";

export interface FineDoc {
  id: string;
  studentId: string;
  sessionId: string;
  labId?: string;
  amount: number;
  reason: string;
  status: FineStatus;
  createdAt: string;
  paidAt?: string;
  // UI and backward compatibility fields
  userId?: string;
  title?: string;
  courseName?: string;
  sessionFull?: string;
  tolerance?: string;
  checkInTime?: string;
  paymentDate?: string;
  paymentMethod?: string;
}

export type FineItem = FineDoc;

/**
 * Payload Form untuk Tambah / Edit Laboratorium
 */
export interface LabFormInput {
  courseId?: string;
  name: string;
  code?: string;
  building: string;
  address?: string;
  latitude: number;
  longitude: number;
  radius: number;
  gracePeriodMinutes?: number;
  lateFineAmount?: number;
  capacity?: number;
  description?: string;
}

/**
 * SRS-07: Representasi Data Kelas Praktikum (collection: classes)
 */
export interface LabClass {
  id: string;
  courseCode: string;
  title: string;
  className: string;
  room: string;
  assistantId: string;
  semester?: string;
  capacity?: number;
  createdAt?: string;
  updatedAt?: string;
}

/**
 * Representasi Jadwal Sesi Praktikum (kompatibel dengan layar Praktikan & Rekap Presensi)
 */
export interface Schedule {
  id: string;
  classId?: string;
  className?: string;
  sessionNumber?: number;
  topic?: string;
  title: string;
  courseCode: string;
  date: string;
  startTime: string;
  endTime: string;
  room: string;
  /** Nama praktikum (courses.name). Sesi V2 saja. */
  courseName?: string;
  /** Nama ruangan tempat sesi (rooms.name dari session.roomId). Sesi V2 saja. */
  roomName?: string;
  /** Gedung ruangan (rooms.building). Sesi V2 saja. */
  building?: string;
}

/**
 * SRS-07 & SRS-08: Representasi Sesi Praktikum (collection: sessions)
 */
export interface Session {
  substituteAsprakId?: string | null;
  /** Salinan nama asprak dari dokumen sesi (lihat CanonicalSession.asprakName) */
  asprakName?: string | null;
  substituteAsprakName?: string | null;
  rosterSnapshot?: string[];
  title?: string;
  sessionNumber?: number;
  roomId?: string;
  snapshot?: SessionSnapshot;
  openedBy?: string;
  closedBy?: string;
  id: string;
  classId?: string;
  labId?: string;
  courseId?: string;
  asprakId?: string;
  scheduleId: string;
  assistantId: string;
  startAt?: string;
  endAt?: string;
  status: SessionStatus;
  openedAt?: string;
  closedAt?: string;
  lastUpdatedBy?: string;
  createdAt?: string;
  updatedAt?: string;
}

/**
 * SRS-08: Catatan Riwayat Perubahan Status Sesi (OPEN / CLOSED)
 */
export interface SessionStatusLog {
  id: string;
  sessionId: string;
  previousStatus: SessionStatus;
  newStatus: SessionStatus;
  changedBy: string;
  changedByName: string;
  isSubstitute?: boolean;
  changedAt: string;
}

export interface Notification {
  id: string;
  isRead: boolean;
  [key: string]: unknown;
}

export type AttendanceMethod = "QR_LOCATION" | "LOCATION" | "QR" | "MANUAL";

export interface SessionQr {
  sessionId: string;
  token: string;
  issuedAt: string;
}

export interface Coordinates {
  latitude: number;
  longitude: number;
  accuracy?: number | null;
}

export interface LabLocationConfig {
  room: string;
  name: string;
  latitude: number;
  longitude: number;
  radiusMeters: number;
}

export interface RadiusValidationResult {
  isWithinRadius: boolean;
  distanceMeters: number;
  maxRadiusMeters: number;
  userCoordinates?: Coordinates;
  labLocation: LabLocationConfig;
}

export interface AttendanceLocationPayload {
  qrToken: string;
  latitude: number;
  longitude: number;
  accuracy?: number | null;
  distanceMeters?: number;
  method?: AttendanceMethod;
}

export interface Attendance {
  id: string;
  sessionId: string;
  userId: string;
  recordedAt: string;
  latitude?: number;
  longitude?: number;
  distanceMeters?: number;
  method?: AttendanceMethod;
  qrCodeToken?: string;
  /** Status dari server: PRESENT, atau EXCUSED bila hadir lalu izinnya disetujui. */
  status?: AttendanceCheckInStatus;
  /** Keterlambatan dihitung server saat check-in (toleransi dari snapshot sesi). */
  isLate?: boolean;
  lateMinutes?: number;
}

export interface AttendanceRecord {
  id: string;
  sessionId: string;
  userId: string;
  userName: string;
  userEmail: string;
  recordedAt: string;
  latitude?: number;
  longitude?: number;
  distanceMeters?: number;
  method?: AttendanceMethod;
}

// --- Modul Pengajuan Izin & Integrasi AI Sentimen ---
export type SentimentLabel = "positif" | "netral" | "negatif" | null;

export type PermissionStatus = "PENDING" | "APPROVED" | "REJECTED";

export type PermissionCategory =
  | "SAKIT"
  | "AKADEMIK"
  | "IZIN_AKADEMIK"
  | "DISPENSASI"
  | "DARURAT"
  | "LAINNYA"
  | "Unclassified";

export interface Permission {
  id: string;
  sessionId: string;
  userId: string;
  studentName: string;
  studentEmail: string;
  reason: string;
  sentiment?: SentimentLabel;
  category?: PermissionCategory;
  aiAnalysis?: string;
  status: PermissionStatus;
  createdAt: string;
}

/**
 * SRS-10: Representasi Pengajuan Izin Praktikan (collection: leave_requests)
 */
export interface LeaveRequest {
  labId?: string;
  reviewNote?: string;
  id: string;
  sessionId: string;
  userId: string;
  userName: string;
  userEmail: string;
  category: LeaveCategory;
  reason: string;
  attachmentName?: string;
  attachmentPath?: string;
  attachmentMimeType?: 'application/pdf' | 'image/jpeg' | 'image/png';
  attachmentSize?: number;
  status: LeaveStatus;
  submittedAt: string;
  reviewedBy?: string;
  reviewedByName?: string;
  reviewedAt?: string;
  reviewerNote?: string;
  sentiment?: SentimentLabel;
  aiAnalysis?: string;
}

/**
 * Payload Form untuk CRUD Kelas Praktikum (SRS-07)
 */
export interface LabClassFormInput {
  courseCode: string;
  title: string;
  className: string;
  room: string;
  assistantId: string;
  semester?: string;
  capacity?: number;
}

/**
 * Payload Form untuk CRUD Jadwal & Sesi Praktikum (SRS-07)
 */
export interface SessionScheduleFormInput {
  substituteAsprakId?: string | null;
  classId?: string;
  courseCode: string;
  title: string;
  className?: string;
  sessionNumber?: number;
  topic?: string;
  date: string;
  startTime: string;
  endTime: string;
  room: string;
  assistantId: string;
  status?: SessionStatus;
}

// Note: FineDoc, FineItem, and FineStatus are defined above.

// ==========================================
// SPRINT 4 FROZEN SCHEMA CONTRACTS
// ==========================================

export type Sprint4Role = "aslab" | "asprak" | "praktikan";

export type Sprint4SessionStatus = SessionStatus;

export type AttendanceCheckInStatus = "PRESENT" | "EXCUSED" | "ABSENT";

export interface SessionConfigSnapshot {
  gracePeriodMinutes: number;
  lateFineAmount: number;
}

export interface UserDoc {
  uid: string;
  name: string;
  email: string;
  role: Sprint4Role;
  nim?: string;
  createdAt: string;
}

export interface SessionDoc {
  geofenceSnapshot?: GeofenceSnapshot;
  id: string;
  labId: string;
  courseId: string;
  asprakId: string;
  title: string;
  sessionNumber: number;
  startAt: string;
  endAt: string;
  status: Sprint4SessionStatus;
  openedAt?: string;
  closedAt?: string;
  configSnapshot: SessionConfigSnapshot;
}

export interface AttendanceDoc {
  latitude?: number;
  longitude?: number;
  accuracy?: number | null;
  distanceMeters?: number;
  method?: AttendanceMethod;
  id: string;
  sessionId: string;
  labId: string;
  studentId: string;
  status: AttendanceCheckInStatus;
  leaveRequestId?: string;
  checkedInAt?: string;
  isLate: boolean;
  lateMinutes: number;
}
