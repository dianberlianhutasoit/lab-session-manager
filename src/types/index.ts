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

export interface CourseDoc {
  isActive?: boolean;
  id: string;
  code: string;
  name: string;
  totalMeetings?: number;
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
  roomId?: string;
  name: string;
  aslabId: string;
  location: LabLocation;
  radiusMeters: number;
  attendanceConfig: LabAttendanceConfig;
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

export interface CanonicalSession {
  labId: string;
  courseId: string;
  roomId: string;
  asprakId: string;
  substituteAsprakId?: string | null;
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

export interface LabMemberDoc {
  id: string; // format: `${labId}_${userId}`
  labId: string;
  userId: string;
  role: "praktikan" | "asprak";
  assignedAt: string;
  isActive?: boolean;
  removedAt?: string | null;
}

export interface SprintSessionDoc extends CanonicalSession {
  id: string;
  title: string;
  status: SprintSessionStatus;
}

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
  courseName?: string;
  roomName?: string;
  building?: string;
}

export interface Session {
  substituteAsprakId?: string | null;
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
  status?: AttendanceCheckInStatus;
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

export interface LabClassFormInput {
  courseCode: string;
  title: string;
  className: string;
  room: string;
  assistantId: string;
  semester?: string;
  capacity?: number;
}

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
