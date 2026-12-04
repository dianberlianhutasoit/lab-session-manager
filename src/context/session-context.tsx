import { submitLeaveRequest, type LeaveAttachmentInput } from '@/features/presensi/services/leave-api';
import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState
} from 'react';

import type { LabClassWithDetails } from "@/components/asisten/class-card";
import { isFirebaseConfigured } from "@/config/firebase";
import { useAuth } from "@/context/auth-context";
import { isAsprakRole } from "@/features/asprak/role-utils";
import {
  buildSessionAttendanceRoster,
  isAsprakAssignedToSession,
  type SessionRosterItem,
} from "@/features/asprak/asprak-dashboard-helpers";
import {
  resolveSessionConfigSnapshotOptional,
} from "@/features/asprak/services/session-snapshot-helpers";
import { changeCanonicalSessionStatus, firestoreSaveCanonicalSession } from "@/features/asprak/services/session-api";
import {
  adaptSession,
  sessionScheduleView,
  type SessionViewContext,
} from "@/features/asprak/services/canonical-session";
import { buildFineId } from "@/features/presensi/fine-rules";
import {
  firestoreReviewLeaveAndWaiveFineTransaction,
} from "@/features/presensi/services/attendance-fine-service";
import { submitVerifiedCheckIn } from "@/features/presensi/services/attendance-api";
import {
  COLLECTIONS,
  firestoreCreateLab,
  firestoreDeleteLab,
  firestorePayFine,
  firestoreUpdateLab,
  subscribeToCollection,
} from '@/services/firestore-service';
import { queuePushEvent } from "@/features/notifications/push-event-api";
import type {
  Attendance,
  AttendanceDoc,
  AttendanceLocationPayload,
  AttendanceRecord,
  CourseDoc,
  CanonicalSession,
  FineDoc,
  Lab,
  LabClass,
  LabFormInput,
  LabMemberDoc,
  RoomDoc,
  LeaveRequest,
  LeaveStatus,
  Permission,
  PermissionCategory,
  Schedule,
  SentimentLabel,
  Session,
  SessionScheduleFormInput,
  SessionStatus,
  SessionStatusLog,
  User,
} from '@/types';
import { normalizeRoomDoc, resolveActiveRoom, roomMirror } from "@/utils/attendance-location";
import { getLeaveBlockReason } from "@/utils/leave-eligibility";

function getSessionScheduleTimes(input: SessionScheduleFormInput) {
  const date = input.date.trim();
  const parseWib = (time: string) => {
    const localTime = `${date}T${time.trim()}`;
    const value = Date.parse(`${localTime}:00+07:00`);
    if (!Number.isFinite(value) ||
      new Date(value + 7 * 60 * 60 * 1000).toISOString().slice(0, 16) !== localTime) {
      throw new Error('Tanggal atau jam sesi tidak valid.');
    }
    return value;
  };
  const start = parseWib(input.startTime);
  const end = parseWib(input.endTime);
  if (end <= start) throw new Error('Jam selesai harus lebih besar dari jam mulai.');
  if (start <= Date.now()) throw new Error('Jadwal harus dimulai setelah waktu sekarang (WIB).');
  return { startAt: new Date(start).toISOString(), endAt: new Date(end).toISOString() };
}

function queueCommittedPush(type: Parameters<typeof queuePushEvent>[0], sourceId: string) {
  void queuePushEvent(type, sourceId).catch((error) => {
    console.warn("[SessionContext] Gagal menjadwalkan push:", error);
  });
}

export interface SessionWithDetails extends Session {
  schedule?: Schedule;
  assistant?: User;
  lastUpdatedByUser?: User;
  attendanceCount: number;
}

interface SessionContextValue {
  classes: LabClass[];
  sessions: Session[];
  schedules: Schedule[];
  statusLogs: SessionStatusLog[];
  updatingSessionIds: string[];
  users: User[];
  attendance: Attendance[];
  leaveRequests: LeaveRequest[];
  reviewingLeaveIds: string[];
  lastRealtimeSyncAt: string;
  realtimeEventCount: number;
  loading: boolean;
  error: string | null;
  isFirestoreConnected: boolean;
  currentAssistantId: string;
  setCurrentAssistantId: (id: string) => void;
  // SRS-07: CRUD Kelas Praktikum (classes)
  // SRS-07: CRUD Jadwal & Sesi Praktikum (schedules & sessions)
  createSessionSchedule: (input: SessionScheduleFormInput) => Promise<SessionWithDetails>;
  updateSessionSchedule: (
    sessionId: string,
    input: SessionScheduleFormInput
  ) => Promise<boolean>;
  deleteSessionSchedule: (sessionId: string) => Promise<boolean>;
  // SRS-08: Kontrol Status Pembukaan/Penutupan Sesi (OPEN / CLOSED)
  openSession: (sessionId: string, actorAssistantId?: string) => Promise<boolean>;
  closeSession: (sessionId: string, actorAssistantId?: string) => Promise<boolean>;
  toggleSessionStatus: (sessionId: string, actorAssistantId?: string) => Promise<boolean>;
  closeAllOpenSessions: (
    assistantIdFilter?: string,
    actorAssistantId?: string
  ) => Promise<number>;
  isSessionUpdating: (sessionId: string) => boolean;
  getSessionStatusLogs: (sessionId: string) => SessionStatusLog[];
  // SRS-09 & SRS-10: Rekap Presensi Real-Time (onSnapshot) & Keputusan Izin (APPROVED / REJECTED)
  recordAttendance: (
    sessionId: string,
    userId: string,
    recordedAt: string,
    location?: AttendanceLocationPayload
  ) => Promise<boolean>;
  reviewLeaveRequest: (
    requestId: string,
    decision: LeaveStatus,
    reviewerNote?: string,
    actorAssistantId?: string
  ) => Promise<boolean>;
  getSessionLeaveRequests: (sessionId: string) => LeaveRequest[];
  getLeaveSession: (sessionId: string) => Session | undefined;
  // Helper queries
  getClassById: (classId: string) => LabClass | undefined;
  getScheduleById: (scheduleId: string) => Schedule | undefined;
  getAssistantById: (assistantId: string) => User | undefined;
  getAttendanceCount: (sessionId: string) => number;
  getClassesWithDetails: () => LabClassWithDetails[];
  getSessionsWithDetails: () => SessionWithDetails[];
  getSessionAttendanceRecords: (sessionId: string) => AttendanceRecord[];
  getPractitioners: () => User[];
  // SRS-11 s/d SRS-13: Pengajuan Izin & Integrasi AI
  permissions: Permission[];
  currentStudentId: string;
  setCurrentStudentId: (id: string) => void;
  addPermission: (data: {
    attachment?: LeaveAttachmentInput;
    sessionId: string;
    reason: string;
    sentiment?: SentimentLabel;
    category?: PermissionCategory;
    aiAnalysis?: string;
  }) => Promise<Permission>;
  getPermissionsByUser: (userId: string) => Permission[];
  // SRS-07 & SRS-10 Sprint 3: Lokasi & Aktivitas Laboratorium
  labs: Lab[];
  rooms: RoomDoc[];
  createLab: (input: LabFormInput) => Promise<Lab>;
  updateLab: (labId: string, input: Partial<LabFormInput>) => Promise<boolean>;
  deleteLab: (labId: string) => Promise<boolean>;
  getLabById: (labId: string) => Lab | undefined;
  getLabActivity: (labNameOrId: string) => {
    ongoing: { session: Session; schedule: Schedule } | null;
    next: { session: Session; schedule: Schedule } | null;
  };
  // Tagihan & Denda Praktikan
  fines: FineDoc[];
  payFine: (fineId: string, paymentMethod?: string) => Promise<boolean>;
  // Sprint 4 Dev B: Presensi terlambat, configSnapshot sesi, tagihan denda real-time & read-only master
  attendances: AttendanceDoc[];
  courses: CourseDoc[];
  labMembers: LabMemberDoc[];
  actionError: string | null;
  clearActionError: () => void;
  getCourseById: (courseId?: string) => CourseDoc | undefined;
  getSessionAttendanceDocs: (sessionId: string) => AttendanceDoc[];
  getSessionFines: (sessionId: string) => FineDoc[];
  getStudentFineForSession: (sessionId: string, studentId: string) => FineDoc | undefined;
  getSessionRoster: (sessionId: string) => SessionRosterItem[];
}

const SessionContext = createContext<SessionContextValue | undefined>(undefined);

export function SessionProvider({ children }: { children: React.ReactNode }) {
  const { profile } = useAuth();
  const profileId = profile?.id;
  const profileRole = profile?.role;

  const [sessions, setSessions] = useState<Session[]>([]);
  const [cancelledSessions, setCancelledSessions] = useState<Session[]>([]);
  const [statusLogs, setStatusLogs] = useState<SessionStatusLog[]>([]);
  const [updatingSessionIds, setUpdatingSessionIds] = useState<string[]>([]);
  const [users, setUsers] = useState<User[]>([]);
  const [attendances, setAttendances] = useState<AttendanceDoc[]>([]);
  // Adaptasi bentuk untuk layar yang masih memakai userId/recordedAt. Status dan keterlambatan
  // dibawa dari server agar semua layar memakai isLate yang sama (bukan menghitung ulang).
  const attendance = useMemo<Attendance[]>(() => attendances.flatMap(item => item.checkedInAt ? [{
    id: item.id, sessionId: item.sessionId, userId: item.studentId, recordedAt: item.checkedInAt,
    latitude: item.latitude, longitude: item.longitude, distanceMeters: item.distanceMeters, method: item.method,
    status: item.status, isLate: item.isLate === true,
    lateMinutes: typeof item.lateMinutes === 'number' ? item.lateMinutes : 0,
  }] : []), [attendances]);
  const [fines, setFines] = useState<FineDoc[]>([]);
  const [courses, setCourses] = useState<CourseDoc[]>([]);
  const [labMembers, setLabMembers] = useState<LabMemberDoc[]>([]);
  const [actionError, setActionError] = useState<string | null>(null);
  const [labRecords, setLabs] = useState<Lab[]>([]);
  const [rooms, setRooms] = useState<RoomDoc[]>([]);
  const labs = useMemo(() => labRecords.flatMap(lab => {
    if (!lab.roomId) return [lab];
    const room = resolveActiveRoom(rooms, lab.roomId);
    return room ? [{ ...lab, ...roomMirror(room) }] : [];
  }), [labRecords, rooms]);
  const classes = useMemo<LabClass[]>(() => labs.map(lab => {
    const course = courses.find(item => item.id === lab.courseId);
    const assigned = labMembers.find(item => item.labId === lab.id && item.role === 'asprak' && item.isActive !== false);
    return { id: lab.id, courseCode: course?.code ?? '', title: course?.name ?? lab.name,
      className: lab.name, room: lab.id, assistantId: assigned?.userId ?? '', capacity: lab.capacity };
  }), [labs, courses, labMembers]);
  // Identitas tampilan sesi: praktikum dari courses, kelas dari labs, ruangan dari rooms (session.roomId)
  const sessionViewContext = useCallback((session: Session): SessionViewContext => {
    const course = courses.find(value => value.id === session.courseId);
    const lab = labRecords.find(value => value.id === session.labId);
    const room = session.roomId ? rooms.find(value => value.id === session.roomId) : undefined;
    return {
      courseCode: course?.code ?? '', labName: lab?.name ?? 'Kelas',
      courseName: course?.name, roomName: room?.name, building: room?.building,
    };
  }, [courses, labRecords, rooms]);
  const schedules = useMemo(() => sessions.flatMap(session => {
    const view = sessionScheduleView(session, sessionViewContext(session));
    return view ? [view] : [];
  }), [sessions, sessionViewContext]);
  const [leaveRequests, setLeaveRequests] = useState<LeaveRequest[]>([]);
  const [reviewingLeaveIds, setReviewingLeaveIds] = useState<string[]>([]);
  const [lastRealtimeSyncAt, setLastRealtimeSyncAt] = useState<string>(
    () => new Date().toISOString()
  );
  const [realtimeEventCount, setRealtimeEventCount] = useState<number>(1);
  const [isFirestoreConnected, setIsFirestoreConnected] = useState<boolean>(false);
  const [loading, setLoading] = useState<boolean>(() => isFirebaseConfigured);
  const [error, setError] = useState<string | null>(null);

  const [currentAssistantId, setCurrentAssistantId] = useState<string>('');
  const [permissions, setPermissions] = useState<Permission[]>([]);
  const [currentStudentId, setCurrentStudentId] = useState<string>('');

  // Sinkronisasi dengan user profile yang login jika ada
  useEffect(() => {
    if (!profile) return;
    Promise.resolve().then(() => {
      if (isAsprakRole(profile.role)) {
        setCurrentAssistantId(profile.id);
      } else if (profile.role === 'praktikan') {
        setCurrentStudentId(profile.id);
      }
    });
  }, [profile]);

  const markRealtimeSync = useCallback(() => {
    setLastRealtimeSyncAt(new Date().toISOString());
    setRealtimeEventCount((prev) => prev + 1);
  }, []);

  // SRS-09: Sinkronisasi real-time berbasis onSnapshot dengan Firebase Firestore
  useEffect(() => {
    if (!isFirebaseConfigured) {
      return;
    }

    if (!profile?.id) return;


    const unsubUsers = profile.role !== "praktikan"
      ? subscribeToCollection<User>(COLLECTIONS.USERS, setUsers)
      : null;

    const unsubLabs = subscribeToCollection<Lab>(COLLECTIONS.LABS, (items) => {
      // Pastikan koordinat lab selalu disinkronkan jika di cloud Firestore masih menyimpan koordinat lama atau field name belum lengkap
      const sanitized = items.map((item) => {
        if (item.roomId) return item;
        const latitude = item.location?.latitude ?? item.latitude;
        const longitude = item.location?.longitude ?? item.longitude;
        const radius = item.radiusMeters ?? item.radius;
        if (Number.isFinite(latitude) && Math.abs(latitude) <= 90 &&
            Number.isFinite(longitude) && Math.abs(longitude) <= 180 &&
            Number.isFinite(radius) && radius > 0) {
          return { ...item, latitude, longitude, radius };
        }
        return null;
      });
      setLabs(sanitized.filter((lab): lab is Lab => lab !== null));
      markRealtimeSync();
    });
    const unsubRooms = subscribeToCollection<RoomDoc>(COLLECTIONS.ROOMS, (items) => {
      setRooms(items.flatMap(item => {
        const room = normalizeRoomDoc(item.id, { ...item });
        return room ? [room] : [];
      }));
    }, () => setRooms([]));

    const handleListenerError = (err: Error) => {
      setError(err.message);
    };

    const practitionerFilter = profile?.role === 'praktikan'
      ? { field: 'studentId', value: profile.id }
      : undefined;

    const unsubFines = profile?.role === 'praktikan'
      ? subscribeToCollection<FineDoc>(
          COLLECTIONS.FINES,
          (items) => {
            setFines(items);
            markRealtimeSync();
          },
          handleListenerError,
          practitionerFilter,
        )
      : null;

    const unsubCourses = subscribeToCollection<CourseDoc>(
      COLLECTIONS.COURSES,
      (items) => {
        setCourses(items);
        markRealtimeSync();
      },
      handleListenerError
    );

    const unsubLabMembers = subscribeToCollection<LabMemberDoc>(
      COLLECTIONS.LAB_MEMBERS,
      (items) => {
        setLabMembers(items);
        markRealtimeSync();
      },
      handleListenerError,
      profile.role === "praktikan" ? { field: "userId", value: profile.id } : undefined,
    );

    return () => {
      unsubUsers?.();
      unsubLabs?.();
      unsubRooms?.();
      unsubFines?.();
      unsubCourses?.();
      unsubLabMembers?.();
    };
  }, [markRealtimeSync, profile?.id, profile?.role]);

  const permittedLabIds = useMemo(() => profileRole === 'praktikan'
    ? [...new Set(labMembers.filter(member => member.userId === profileId &&
      member.role === 'praktikan' && member.isActive !== false).map(member => member.labId))].sort().join('\n')
    : '', [labMembers, profileId, profileRole]);

  useEffect(() => {
    if (!isFirebaseConfigured || !profileId) return;
    let active = true;
    const filters = profileRole === 'aslab' ? [undefined] :
      profileRole === 'asprak' ? [{ field: 'asprakId', value: profileId }, { field: 'substituteAsprakId', value: profileId }] :
        permittedLabIds.split('\n').filter(Boolean).map(value => ({ field: 'labId', value }));
    const result = new Map<number, Session[]>();
    queueMicrotask(() => {
      if (!active) return;
      setSessions([]);
      setCancelledSessions([]);
      setLoading(filters.length > 0);
    });
    const unsubs = filters.map((filter, index) => subscribeToCollection<Session>(
      COLLECTIONS.SESSIONS, items => {
        if (!active) return;
        // Sesi yang dibatalkan (soft delete, status CANCELLED) tidak ditampilkan di jadwal mana pun
        result.set(index, items.filter(item => item.roomId)
          .map(item => adaptSession(item.id, item)));
        const all = [...new Map([...result.values()].flat().map(item => [item.id, item])).values()];
        setSessions(all.filter(item => (item.status as string) !== 'CANCELLED'));
        setCancelledSessions(all.filter(item => (item.status as string) === 'CANCELLED'));
        setIsFirestoreConnected(true);
        setLoading(false);
        markRealtimeSync();
      }, err => {
        if (!active) return;
        setError(err.message);
        setLoading(false);
      }, filter,
    ));
    return () => { active = false; unsubs.forEach(unsub => unsub?.()); };
  }, [markRealtimeSync, permittedLabIds, profileId, profileRole]);

  const getLeaveSession = useCallback((id: string) =>
    sessions.find(session => session.id === id) ?? cancelledSessions.find(session => session.id === id),
  [sessions, cancelledSessions]);

  const scopedSessionIds = useMemo(() => {
    if (!profileId || profileRole === "praktikan") return "";
    return [...sessions, ...cancelledSessions].filter((session) => profileRole === "aslab"
      ? true
      : isAsprakAssignedToSession(session, profileId))
      .map((session) => session.id).sort().join("\n");
  }, [profileId, profileRole, sessions, cancelledSessions]);

  useEffect(() => {
    if (!isFirebaseConfigured) return;
    let active = true;
    queueMicrotask(() => {
      if (!active) return;
      setStatusLogs([]);
      setAttendances([]);
      setLeaveRequests([]);
      setPermissions([]);
    });
    const filters = !profileId ? [] : profileRole === "praktikan"
      ? [{ field: "userId", value: profileId }]
      : scopedSessionIds.split("\n").filter(Boolean).map((value) => ({ field: "sessionId", value }));
    const watch = <T,>(collection: string, receive: (items: T[]) => void, practitionerField = 'userId') => {
      const results = new Map<string, T[]>();
      return filters.map((filter) => subscribeToCollection<T>(collection, (items) => {
        if (!active) return;
        results.set(filter.value, items);
        receive(Array.from(results.values()).flat());
      }, (err) => setError(err.message), profileRole === 'praktikan' ? { ...filter, field: practitionerField } : filter));
    };
    const unsubscribe = [
      ...watch<AttendanceDoc>(COLLECTIONS.ATTENDANCES, setAttendances, 'studentId'),
      ...watch<LeaveRequest>(COLLECTIONS.LEAVE_REQUESTS, (items) => {
        const sorted = items.map(item => ({ ...item, reviewerNote: item.reviewNote ?? item.reviewerNote }))
          .sort((a, b) => (b.submittedAt ?? '').localeCompare(a.submittedAt ?? ''));
        setLeaveRequests(sorted);
        setPermissions(sorted.map((req) => ({
          id: req.id, sessionId: req.sessionId, userId: req.userId,
          studentName: req.userName, studentEmail: req.userEmail, reason: req.reason,
          sentiment: req.sentiment, category: req.category as PermissionCategory,
          aiAnalysis: req.aiAnalysis, status: req.status, createdAt: req.submittedAt,
        })));
        markRealtimeSync();
      }),
      ...(profileRole === "praktikan" ? [] : watch<SessionStatusLog>(COLLECTIONS.STATUS_LOGS, (items) => {
        setStatusLogs(items.sort((a, b) => b.changedAt.localeCompare(a.changedAt)));
      })),
    ];
    return () => {
      active = false;
      unsubscribe.forEach((remove) => remove?.());
    };
  }, [markRealtimeSync, profileId, profileRole, scopedSessionIds]);

  // SRS-07: Create Kelas Praktikum

  // SRS-07: Create Sesi & Jadwal Praktikum
  const createSessionSchedule = useCallback(
    async (input: SessionScheduleFormInput): Promise<SessionWithDetails> => {
      if (profile?.role !== 'aslab') {
        throw new Error('Hanya Aslab yang dapat membuat sesi praktikum.');
      }
      const room = input.room.trim().toLowerCase();
      const directLab = labs.find(lab => lab.id === input.room.trim()) ??
        labs.find(lab => lab.id === input.classId);
      const matches = directLab && directLab.isActive !== false ? [directLab] : labs.filter((lab) =>
        lab.isActive !== false &&
        [lab.id, lab.name, lab.code].some((value) => value?.trim().toLowerCase() === room)
      );
      if (matches.length !== 1) {
        throw new Error('Pilih satu laboratorium aktif dari daftar lokasi.');
      }
      const [lab] = matches;
      if (!resolveSessionConfigSnapshotOptional(lab)) {
        throw new Error('Atur toleransi dan nominal denda laboratorium sebelum membuat sesi.');
      }
      const assistant = users.find((user) => user.id === input.assistantId && isAsprakRole(user.role));
      if (!assistant) throw new Error('Pilih akun Asprak dari daftar.');
      const sessionTimes = getSessionScheduleTimes(input);
      if (!lab.roomId || !lab.courseId || !input.sessionNumber) {
        throw new Error('Pilih kelas dengan ruangan dan nomor pertemuan yang valid.');
      }
      const now = new Date().toISOString();
      const record: CanonicalSession = {
        labId: lab.id, roomId: lab.roomId, courseId: lab.courseId, asprakId: assistant.id,
        substituteAsprakId: input.substituteAsprakId,
        sessionNumber: input.sessionNumber, title: input.topic?.trim() || input.title.trim(),
        ...sessionTimes, status: 'SCHEDULED', createdAt: now, updatedAt: now,
      };
      const id = await firestoreSaveCanonicalSession(record);
      const session = adaptSession(id, record);
      setSessions(prev => prev.some(item => item.id === id) ? prev : [...prev, session]);
      markRealtimeSync();
      return { ...session, schedule: sessionScheduleView(session, sessionViewContext(session)) ?? undefined,
        assistant, attendanceCount: 0 };
    },
    [labs, profile, users, markRealtimeSync, sessionViewContext]
  );

  // SRS-07: Update Sesi & Jadwal Praktikum
  const updateSessionSchedule = useCallback(
    async (sessionId: string, input: SessionScheduleFormInput): Promise<boolean> => {
      const existingSession = sessions.find((s) => s.id === sessionId);
      if (!existingSession) return false;
      if (profile?.role !== 'aslab') {
        throw new Error('Hanya Aslab yang dapat mengedit jadwal sesi praktikum.');
      }
      if (existingSession.status !== 'SCHEDULED') {
        throw new Error('Hanya sesi berstatus Terjadwal yang dapat diedit.');
      }
      const lab = labs.find((item) => item.id === existingSession.labId);
      if (!lab || lab.isActive === false) {
        throw new Error('Sesi harus terhubung ke laboratorium aktif untuk dapat diedit.');
      }
      const room = input.room.trim().toLowerCase();
      if (![lab.id, lab.name, lab.code].some((value) => value?.trim().toLowerCase() === room)) {
        throw new Error('Laboratorium sesi yang sudah dibuat tidak dapat diganti.');
      }
      const assistant = users.find((user) => user.id === input.assistantId && isAsprakRole(user.role));
      if (!assistant) throw new Error('Pilih akun Asprak dari daftar.');

      if (existingSession.roomId) {
        if (!lab.roomId || !lab.courseId || !existingSession.sessionNumber ||
          (input.sessionNumber !== undefined && input.sessionNumber !== existingSession.sessionNumber)) {
          throw new Error('Nomor pertemuan tidak dapat diubah. Buat ulang sesi yang masih terjadwal jika diperlukan.');
        }
        const now = new Date().toISOString();
        const record: CanonicalSession = {
          labId: lab.id, courseId: lab.courseId, roomId: lab.roomId, asprakId: assistant.id,
          substituteAsprakId: input.substituteAsprakId === undefined
            ? existingSession.substituteAsprakId : input.substituteAsprakId,
          sessionNumber: existingSession.sessionNumber, title: input.topic?.trim() || input.title.trim(),
          ...getSessionScheduleTimes(input), status: 'SCHEDULED', createdAt: existingSession.createdAt ?? now,
          updatedAt: now, lastUpdatedBy: profile.id,
        };
        await firestoreSaveCanonicalSession(record, true);
        setSessions(prev => prev.map(item => item.id === sessionId ? adaptSession(sessionId, record) : item));
        markRealtimeSync();
        queueCommittedPush("schedule_updated", sessionId);
        return true;
      }
      throw new Error('Jadwal lama perlu dimigrasikan sebelum diedit.');
    },
    [sessions, profile, labs, users, markRealtimeSync],
  );

  // SRS-07: Delete Sesi & Jadwal Praktikum
  const deleteSessionSchedule = useCallback(
    async (sessionId: string): Promise<boolean> => {
      const targetSession = sessions.find((s) => s.id === sessionId);
      if (!targetSession) return false;
      if (targetSession.roomId) {
        throw new Error('Penghapusan sesi V2 belum tersedia sampai pemeriksaan dependensi dapat dipastikan.');
      }

      throw new Error('Sesi lama perlu diverifikasi sebelum dihapus.');
    },
    [sessions]
  );

  // SRS-08: Fungsi inti transisi status sesi dengan audit log, loading state & rollback
  const changeSessionStatus = useCallback(async (
    sessionId: string, targetStatus: SessionStatus, _actorAssistantId?: string,
  ): Promise<boolean> => {
    const existing = sessions.find(item => item.id === sessionId);
    if (!existing?.roomId || !profile || !isAsprakRole(profile.role) || !isAsprakAssignedToSession(existing, profile.id)) {
      setActionError('Sesi tidak tersedia atau tidak ditugaskan kepada Anda.');
      return false;
    }
    if (!(existing.status === 'SCHEDULED' && targetStatus === 'OPEN' ||
          existing.status === 'OPEN' && targetStatus === 'CLOSED')) return false;
    setActionError(null);
    setUpdatingSessionIds(prev => [...new Set([...prev, sessionId])]);
    try {
      const { session, log } = await changeCanonicalSessionStatus(sessionId, targetStatus);
      setSessions(prev => prev.map(item => item.id === sessionId ? adaptSession(sessionId, session) : item));
      if (targetStatus === 'OPEN') queueCommittedPush('session_opened', log.id);
      setStatusLogs(prev => [log, ...prev.filter(item => item.id !== log.id)]);
      markRealtimeSync();
      return true;
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Gagal memperbarui status sesi.');
      return false;
    } finally {
      setUpdatingSessionIds(prev => prev.filter(id => id !== sessionId));
    }
  }, [sessions, profile, markRealtimeSync]);

  const openSession = useCallback(
    async (sessionId: string, actorAssistantId?: string): Promise<boolean> => {
      return changeSessionStatus(sessionId, 'OPEN', actorAssistantId);
    },
    [changeSessionStatus]
  );

  const closeSession = useCallback(
    async (sessionId: string, actorAssistantId?: string): Promise<boolean> => {
      return changeSessionStatus(sessionId, 'CLOSED', actorAssistantId);
    },
    [changeSessionStatus]
  );

  const toggleSessionStatus = useCallback(
    async (sessionId: string, actorAssistantId?: string): Promise<boolean> => {
      const target = sessions.find((s) => s.id === sessionId);
      if (!target) return false;
      const nextStatus: SessionStatus = target.status === 'OPEN' ? 'CLOSED' : 'OPEN';
      return changeSessionStatus(sessionId, nextStatus, actorAssistantId);
    },
    [sessions, changeSessionStatus]
  );

  const closeAllOpenSessions = useCallback(
    async (
      assistantIdFilter?: string,
      actorAssistantId?: string
    ): Promise<number> => {
      const openTargets = sessions.filter(session => session.status === 'OPEN' &&
        (!assistantIdFilter || assistantIdFilter === 'ALL' || (session.asprakId || session.assistantId) === assistantIdFilter) &&
        (!isFirebaseConfigured || (profile && isAsprakAssignedToSession(session, profile.id))));
      let closed = 0;
      for (const session of openTargets) {
        if (await changeSessionStatus(session.id, 'CLOSED', actorAssistantId)) closed++;
      }
      return closed;
    },
    [sessions, profile, changeSessionStatus]
  );

  const isSessionUpdating = useCallback(
    (sessionId: string) => updatingSessionIds.includes(sessionId),
    [updatingSessionIds]
  );

  const getSessionStatusLogs = useCallback(
    (sessionId: string): SessionStatusLog[] =>
      statusLogs.filter((log) => log.sessionId === sessionId),
    [statusLogs]
  );

  // SRS-09: Mencatat presensi & memicu event pembaruan real-time
  const recordAttendance = useCallback(
    async (
      sessionId: string,
      userId: string,
      _recordedAt: string,
      location?: AttendanceLocationPayload
    ): Promise<boolean> => {
      if (profile?.role !== 'praktikan' || profile.id !== userId) {
        throw new Error('Presensi hanya tersedia untuk akun Praktikan yang sedang login.');
      }
      if (!location) throw new Error('Lokasi GPS diperlukan untuk presensi.');
      if (!location.qrToken) throw new Error('Pindai QR sesi sebelum melakukan presensi.');
      const { attendanceDoc, fineDoc } = await submitVerifiedCheckIn({
        sessionId, qrToken: location.qrToken, latitude: location.latitude,
        longitude: location.longitude, accuracy: location.accuracy,
      });
      setAttendances(prev => [...prev.filter(item => item.id !== attendanceDoc.id), attendanceDoc]);
      if (fineDoc) setFines(prev => [...prev.filter(item => item.id !== fineDoc.id), fineDoc]);
      markRealtimeSync();
      return true;
    },
    [profile, markRealtimeSync],
  );

  // SRS-10: Meninjau dan memberikan keputusan izin praktikan (APPROVED / REJECTED)
  const reviewLeaveRequest = useCallback(
    async (
      requestId: string,
      decision: LeaveStatus,
      reviewerNote?: string,
      actorAssistantId?: string
    ): Promise<boolean> => {
      const existing = leaveRequests.find((l) => l.id === requestId);
      if (!existing) return false;

      setActionError(null);

      if (existing.status !== 'PENDING') {
        setActionError(`Permintaan izin ini sudah diproses (${existing.status}).`);
        return false;
      }

      const now = new Date().toISOString();
      const sessionOfRequest = getLeaveSession(existing.sessionId);

      if (
        isFirebaseConfigured && (!profile || !isAsprakRole(profile.role) ||
        !sessionOfRequest || !isAsprakAssignedToSession(sessionOfRequest, profile.id))
      ) {
        setActionError(
          'Anda tidak memiliki kewenangan untuk meninjau permohonan izin pada sesi milik Asprak lain.'
        );
        return false;
      }

      const effectiveActorId =
        profile?.id ?? (actorAssistantId && actorAssistantId !== 'ALL'
          ? actorAssistantId
          : sessionOfRequest?.asprakId || sessionOfRequest?.assistantId || currentAssistantId);

      const reviewerUser = users.find((u) => u.id === effectiveActorId);
      const trimmedNote = reviewerNote?.trim() || undefined;

      const metadata = {
        reviewedBy: effectiveActorId,
        reviewedByName: reviewerUser?.name ?? 'Asisten Lab',
        reviewedAt: now,
        reviewNote: trimmedNote,
      };

      if (!isFirebaseConfigured || (decision !== 'APPROVED' && decision !== 'REJECTED')) return false;
      setReviewingLeaveIds(prev => [...prev, requestId]);
      try {
        const result = await firestoreReviewLeaveAndWaiveFineTransaction({
          requestId, decision, sessionId: existing.sessionId, studentId: existing.userId, metadata,
        });
        setLeaveRequests(prev => prev.map(item => item.id === requestId
          ? { ...item, status: decision, ...metadata, reviewerNote: metadata.reviewNote } : item));
        setPermissions(prev => prev.map(item => item.id === requestId ? { ...item, status: decision } : item));
        const { excusedAttendance, waivedFine } = result;
        if (excusedAttendance) {
          setAttendances(prev => [...prev.filter(item => item.id !== excusedAttendance.id), excusedAttendance]);
        }
        if (waivedFine) setFines(prev => [...prev.filter(item => item.id !== waivedFine.id), waivedFine]);
        markRealtimeSync();
        queueCommittedPush("leave_decision", requestId);
        return true;
      } catch (err) {
        setActionError(err instanceof Error ? err.message : 'Gagal memproses keputusan izin praktikan.');
        return false;
      } finally {
        setReviewingLeaveIds((prev) => prev.filter((id) => id !== requestId));
      }
    },
    [leaveRequests, getLeaveSession, users, profile, currentAssistantId, markRealtimeSync]
  );

  const getSessionLeaveRequests = useCallback(
    (sessionId: string): LeaveRequest[] =>
      leaveRequests.filter((l) => l.sessionId === sessionId),
    [leaveRequests]
  );

  const getClassById = useCallback(
    (classId: string) => classes.find((cls) => cls.id === classId),
    [classes]
  );

  const getScheduleById = useCallback(
    (scheduleId: string) => schedules.find((sch) => sch.id === scheduleId),
    [schedules]
  );

  const getAssistantById = useCallback(
    (assistantId: string) => users.find((u) => u.id === assistantId),
    [users]
  );

  const getAttendanceCount = useCallback(
    (sessionId: string) => attendance.filter((a) => a.sessionId === sessionId).length,
    [attendance]
  );

  const getClassesWithDetails = useCallback((): LabClassWithDetails[] => {
    return classes.map((cls) => {
      const sessionCount = sessions.filter((sess) => {
        if (sess.classId === cls.id) return true;
        const sch = schedules.find((s) => s.id === sess.scheduleId);
        return sch?.classId === cls.id;
      }).length;

      return {
        ...cls,
        assistant: getAssistantById(cls.assistantId),
        sessionCount,
      };
    });
  }, [classes, sessions, schedules, getAssistantById]);

  const getSessionsWithDetails = useCallback((): SessionWithDetails[] => {
    return sessions.map((sess) => ({
      ...sess,
      schedule: getScheduleById(sess.scheduleId),
      assistant: getAssistantById(sess.assistantId),
      lastUpdatedByUser: sess.lastUpdatedBy
        ? getAssistantById(sess.lastUpdatedBy)
        : undefined,
      attendanceCount: getAttendanceCount(sess.id),
    }));
  }, [sessions, getScheduleById, getAssistantById, getAttendanceCount]);

  // Mengambil seluruh riwayat presensi beserta identitas praktikan pada suatu sesi (terurut waktu terbaru)
  const getSessionAttendanceRecords = useCallback(
    (sessionId: string): AttendanceRecord[] => {
      const records = attendance.filter((a) => a.sessionId === sessionId);
      return records
        .map((rec) => {
          const student = users.find((u) => u.id === rec.userId);
          return {
            id: rec.id,
            sessionId: rec.sessionId,
            userId: rec.userId,
            userName: student?.name ?? 'Praktikan Tidak Dikenal',
            userEmail: student?.email ?? '-',
            recordedAt: rec.recordedAt,
            latitude: rec.latitude,
            longitude: rec.longitude,
            distanceMeters: rec.distanceMeters,
            method: rec.method,
          };
        })
        .sort((a, b) => b.recordedAt.localeCompare(a.recordedAt));
    },
    [attendance, users]
  );

  const getPractitioners = useCallback((): User[] => {
    return users.filter((u) => u.role === 'praktikan');
  }, [users]);

  // Mengajukan izin baru dengan analisis AI sentimen dan persistensi Firestore
  const addPermission = useCallback(
    async (data: {
      attachment?: LeaveAttachmentInput;
      sessionId: string;
      reason: string;
      sentiment?: SentimentLabel;
      category?: PermissionCategory;
      aiAnalysis?: string;
    }): Promise<Permission> => {
      if (profile?.role !== 'praktikan') throw new Error('Hanya Praktikan yang dapat mengajukan izin.');
      const student = profile;
      const session = sessions.find(item => item.id === data.sessionId);
      if (!session?.labId) throw new Error('Kelas sesi tidak tersedia.');
      // Ditutup, waktu kelas berakhir, lebih dari 7 hari ke depan, atau sudah presensi
      const blockReason = getLeaveBlockReason(session, student.id, attendance);
      if (blockReason) throw new Error(blockReason);
      const newLeaveRequest = await submitLeaveRequest({
        sessionId: data.sessionId, reason: data.reason,
        category: data.category === 'AKADEMIK' ? 'IZIN_AKADEMIK' :
          data.category === 'SAKIT' || data.category === 'DISPENSASI' || data.category === 'IZIN_AKADEMIK'
            ? data.category : 'LAINNYA',
        sentiment: data.sentiment,
        aiAnalysis: data.aiAnalysis,
      }, data.attachment);
      const requestId = newLeaveRequest.id;
      const newPermission: Permission = {
        id: requestId, sessionId: newLeaveRequest.sessionId, userId: student.id,
        studentName: student.name, studentEmail: student.email,
        reason: newLeaveRequest.reason, category: newLeaveRequest.category,
        sentiment: newLeaveRequest.sentiment, aiAnalysis: newLeaveRequest.aiAnalysis,
        status: 'PENDING', createdAt: newLeaveRequest.submittedAt ?? '',
      };
      setPermissions((prev) => prev.some(item => item.id === requestId) ? prev : [newPermission, ...prev]);
      setLeaveRequests((prev) => prev.some(item => item.id === requestId) ? prev : [newLeaveRequest, ...prev]);
      markRealtimeSync();

      return newPermission;
    },
    [profile, sessions, attendance, markRealtimeSync]
  );

  // SRS-11: Filter riwayat izin milik praktikan tertentu
  const getPermissionsByUser = useCallback(
    (userId: string): Permission[] => {
      return permissions.filter((p) => p.userId === userId);
    },
    [permissions]
  );

  // SRS-10: Memperbarui status izin (APPROVED/REJECTED) oleh asisten
  const createLab = useCallback(
    async (input: LabFormInput): Promise<Lab> => {
      if (!input.name || input.name.trim().length === 0) {
        throw new Error('Nama laboratorium wajib diisi.');
      }
      const lat = Number(input.latitude);
      const lng = Number(input.longitude);
      const rad = Number(input.radius);

      if (isNaN(lat) || lat < -90 || lat > 90) {
        throw new Error('Latitude harus berupa angka antara -90 dan 90.');
      }
      if (isNaN(lng) || lng < -180 || lng > 180) {
        throw new Error('Longitude harus berupa angka antara -180 dan 180.');
      }
      if (isNaN(rad) || rad <= 0) {
        throw new Error('Radius presensi harus berupa angka positif.');
      }

      const now = new Date().toISOString();
      const newLab: Lab = {
        id: `lab-${Date.now()}`,
        name: input.name.trim(),
        code: input.code?.trim().toUpperCase(),
        building: input.building?.trim() || 'Gedung Fasilkom',
        latitude: lat,
        longitude: lng,
        radius: rad,
        capacity: input.capacity ? Number(input.capacity) : undefined,
        description: input.description?.trim(),
        isActive: true,
        createdAt: now,
        updatedAt: now,
      };

      setLabs((prev) => [newLab, ...prev]);
      markRealtimeSync();

      if (isFirebaseConfigured) {
        await firestoreCreateLab(newLab);
      }

      return newLab;
    },
    [markRealtimeSync]
  );

  const updateLab = useCallback(
    async (labId: string, input: Partial<LabFormInput>): Promise<boolean> => {
      if (input.latitude !== undefined) {
        const lat = Number(input.latitude);
        if (isNaN(lat) || lat < -90 || lat > 90) {
          throw new Error('Latitude harus antara -90 dan 90.');
        }
      }
      if (input.longitude !== undefined) {
        const lng = Number(input.longitude);
        if (isNaN(lng) || lng < -180 || lng > 180) {
          throw new Error('Longitude harus antara -180 dan 180.');
        }
      }
      if (input.radius !== undefined) {
        const rad = Number(input.radius);
        if (isNaN(rad) || rad <= 0) {
          throw new Error('Radius presensi harus lebih dari 0 meter.');
        }
      }

      const now = new Date().toISOString();
      setLabs((prev) =>
        prev.map((l) => (l.id === labId ? { ...l, ...input, updatedAt: now } : l))
      );
      markRealtimeSync();

      if (isFirebaseConfigured) {
        await firestoreUpdateLab(labId, { ...input, updatedAt: now });
      }

      return true;
    },
    [markRealtimeSync]
  );

  const deleteLab = useCallback(
    async (labId: string): Promise<boolean> => {
      setLabs((prev) => prev.filter((l) => l.id !== labId));
      markRealtimeSync();

      if (isFirebaseConfigured) {
        await firestoreDeleteLab(labId);
      }

      return true;
    },
    [markRealtimeSync]
  );

  const getLabById = useCallback(
    (labId: string): Lab | undefined => {
      return labs.find((l) => l.id === labId);
    },
    [labs]
  );

  // SRS-10 & SRS-11: Aktivitas Laboratorium Real-time (Sesi Berlangsung & Berikutnya)
  const getLabActivity = useCallback(
    (labNameOrId: string) => {
      if (!labNameOrId) return { ongoing: null, next: null };
      const searchKey = labNameOrId.toLowerCase().trim();
      const targetLab = labs.find(
        (l) => l.id === labNameOrId || (Boolean(l?.name) && l.name.toLowerCase().trim() === searchKey)
      );
      const targetName = targetLab?.name ? targetLab.name.toLowerCase().trim() : searchKey;

      const labSchedules = schedules.filter(
        (s) => s.room && s.room.toLowerCase().trim() === targetName
      );

      const labItems = labSchedules
        .map((sch) => {
          const sess = sessions.find((s) => s.scheduleId === sch.id);
          return sess ? { schedule: sch, session: sess } : null;
        })
        .filter((item): item is { schedule: Schedule; session: Session } => item !== null);

      // 1. Sesi Ongoing: Prioritaskan status 'OPEN'
      let ongoing = labItems.find((item) => item.session.status === 'OPEN') || null;

      if (!ongoing) {
        const now = new Date();
        const currentHours = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
        ongoing =
          labItems.find(
            (item) =>
              item.schedule.startTime <= currentHours && item.schedule.endTime >= currentHours
          ) || null;
      }

      // 2. Sesi Berikutnya: Sesi mendatang
      const now = new Date();
      const currentHours = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
      const ongoingId = ongoing?.session.id;

      const upcomingItems = labItems
        .filter((item) => item.session.id !== ongoingId)
        .filter((item) => {
          if (ongoing) {
            return item.schedule.startTime >= ongoing.schedule.endTime;
          }
          return item.schedule.startTime > currentHours;
        })
        .sort((a, b) => a.schedule.startTime.localeCompare(b.schedule.startTime));

      const next = upcomingItems.length > 0 ? upcomingItems[0] : (labItems.find((i) => i.session.id !== ongoingId) || null);

      return {
        ongoing,
        next,
      };
    },
    [labs, schedules, sessions]
  );

  const payFine = useCallback(
    async (fineId: string, paymentMethod?: string): Promise<boolean> => {
      try {
        await firestorePayFine(fineId, paymentMethod);
        const today = new Date().toLocaleDateString('id-ID', {
          day: 'numeric',
          month: 'short',
          year: 'numeric',
        });
        setFines((prev) =>
          prev.map((f) =>
            f.id === fineId
              ? {
                  ...f,
                  status: 'LUNAS',
                  paymentDate: today,
                  paymentMethod: paymentMethod || 'QRIS Laboratorium',
                }
              : f
          )
        );
        return true;
      } catch (err) {
        console.warn('[SessionContext] Gagal bayar denda:', err);
        return false;
      }
    },
    []
  );
  const clearActionError = useCallback(() => {
    setActionError(null);
  }, []);

  const getCourseById = useCallback(
    (courseId?: string): CourseDoc | undefined =>
      courseId ? courses.find((c) => c.id === courseId) : undefined,
    [courses]
  );

  const getSessionAttendanceDocs = useCallback(
    (sessionId: string): AttendanceDoc[] =>
      attendances.filter((item) => item.sessionId === sessionId),
    [attendances]
  );

  const getSessionFines = useCallback(
    (sessionId: string): FineDoc[] =>
      fines.filter((item) => item.sessionId === sessionId),
    [fines]
  );

  const getStudentFineForSession = useCallback(
    (sessionId: string, studentId: string): FineDoc | undefined => {
      const fineId = buildFineId(sessionId, studentId);
      return fines.find((item) => item.id === fineId);
    },
    [fines]
  );

  const getSessionRoster = useCallback(
    (sessionId: string): SessionRosterItem[] => {
      const targetSession = sessions.find((s) => s.id === sessionId);
      if (!targetSession) return [];
      const legacyRecords = getSessionAttendanceRecords(sessionId);
      return buildSessionAttendanceRoster({
        session: targetSession,
        attendanceDocs: attendances,
        legacyRecords,
        fines,
        users,
        leaveRequests,
        labMembers,
      });
    },
    [sessions, getSessionAttendanceRecords, attendances, fines, users, leaveRequests, labMembers]
  );

  const value = useMemo(
    () => ({
      classes,
      sessions,
      schedules,
      statusLogs,
      updatingSessionIds,
      users,
      attendance,
      attendances,
      fines,
      courses,
      labMembers,
      actionError,
      clearActionError,
      leaveRequests,
      reviewingLeaveIds,
      lastRealtimeSyncAt,
      realtimeEventCount,
      loading,
      error,
      isFirestoreConnected,
      currentAssistantId: isAsprakRole(profile?.role) ? profile!.id : currentAssistantId,
      setCurrentAssistantId,
      createSessionSchedule,
      updateSessionSchedule,
      deleteSessionSchedule,
      openSession,
      closeSession,
      toggleSessionStatus,
      closeAllOpenSessions,
      isSessionUpdating,
      getSessionStatusLogs,
      recordAttendance,
      reviewLeaveRequest,
      getSessionLeaveRequests,
      getLeaveSession,
      getClassById,
      getCourseById,
      getScheduleById,
      getAssistantById,
      getAttendanceCount,
      getClassesWithDetails,
      getSessionsWithDetails,
      getSessionAttendanceRecords,
      getSessionAttendanceDocs,
      getSessionFines,
      getStudentFineForSession,
      getSessionRoster,
      getPractitioners,
      permissions,
      currentStudentId: profile?.role === 'praktikan' ? profile.id : currentStudentId,
      setCurrentStudentId,
      addPermission,
      getPermissionsByUser,
      labs,
      rooms,
      createLab,
      updateLab,
      deleteLab,
      getLabById,
      getLabActivity,
      payFine,
    }),
    [
      classes,
      sessions,
      schedules,
      statusLogs,
      updatingSessionIds,
      users,
      attendance,
      attendances,
      fines,
      courses,
      labMembers,
      actionError,
      clearActionError,
      leaveRequests,
      reviewingLeaveIds,
      lastRealtimeSyncAt,
      realtimeEventCount,
      loading,
      error,
      isFirestoreConnected,
      profile,
      currentAssistantId,
      createSessionSchedule,
      updateSessionSchedule,
      deleteSessionSchedule,
      openSession,
      closeSession,
      toggleSessionStatus,
      closeAllOpenSessions,
      isSessionUpdating,
      getSessionStatusLogs,
      recordAttendance,
      reviewLeaveRequest,
      getSessionLeaveRequests,
      getLeaveSession,
      getClassById,
      getCourseById,
      getScheduleById,
      getAssistantById,
      getAttendanceCount,
      getClassesWithDetails,
      getSessionsWithDetails,
      getSessionAttendanceRecords,
      getSessionAttendanceDocs,
      getSessionFines,
      getStudentFineForSession,
      getSessionRoster,
      getPractitioners,
      permissions,
      currentStudentId,
      addPermission,
      getPermissionsByUser,
      labs,
      rooms,
      createLab,
      updateLab,
      deleteLab,
      getLabById,
      getLabActivity,
      payFine,
    ]
  );

  return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>;
}

export function useSessionContext() {
  const context = useContext(SessionContext);
  if (!context) throw new Error('useSessionContext must be used within SessionProvider');
  return context;
}
