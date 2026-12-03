import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { Platform } from 'react-native';

import { useAuth } from '@/context/auth-context';
import { useSessionContext } from '@/context/session-context';
import { resolveActiveRoom, roomMirror } from '@/utils/attendance-location';
import { cancelCanonicalSession } from '@/features/asprak/services/session-api';
import type {
  CourseDoc,
  FineDoc,
  LabDoc,
  LabMemberDoc,
  RoomDoc,
  SprintAttendanceDoc,
  SprintSessionDoc,
  User,
} from '@/types';
import {
  ASLAB_COLLECTIONS,
  assignSingleLabMemberInFirestore,
  bulkAssignLabMembersInFirestore,
  bulkCreateLabsInFirestore,
  createCourseInFirestore,
  createLabInFirestore,
  createRoomInFirestore,
  createSessionInFirestore,
  deleteCourseInFirestore,
  generateCourseCode,
  type AslabSessionInput,
  deleteLabInFirestore,
  deleteRoomInFirestore,
  normalizeLabDoc,
  normalizeLabMemberDoc,
  normalizeUserDoc,
  updateRoomInFirestore,
  removeLabMemberInFirestore,
  subscribeAslabCollection,
  transferLabMemberInFirestore,
  updateCourseInFirestore,
  updateLabInFirestore,
  updateUserRoleInFirestore,
} from './aslab-firestore';
import { findPraktikanCourseConflicts } from './bulk-import-utils';
import type {
  AslabLabFormInput,
  CourseFormInput,
  RoomFormInput,
  TransferMemberPayload,
} from './types';

function parseCourseAttendanceConfig(value: unknown): CourseDoc['attendanceConfig'] {
  if (!value || typeof value !== 'object') return undefined;
  const cfg = value as Record<string, unknown>;
  if (typeof cfg.gracePeriodMinutes !== 'number' || typeof cfg.lateFineAmount !== 'number') {
    return undefined;
  }
  return { gracePeriodMinutes: cfg.gracePeriodMinutes, lateFineAmount: cfg.lateFineAmount };
}

interface AslabContextValue {
  courses: CourseDoc[];
  /** Laboratorium (ruangan), termasuk yang sudah dihapus (isActive: false) */
  rooms: RoomDoc[];
  labs: LabDoc[];
  labMembers: LabMemberDoc[];
  users: User[];
  sessions: SprintSessionDoc[];
  attendances: SprintAttendanceDoc[];
  fines: FineDoc[];
  loading: boolean;
  isLiveConnected: boolean;
  error: string | null;
  createCourse: (input: CourseFormInput) => Promise<CourseDoc>;
  updateCourse: (courseId: string, input: CourseFormInput) => Promise<void>;
  deleteCourse: (courseId: string) => Promise<void>;
  createLab: (input: AslabLabFormInput) => Promise<LabDoc>;
  createSession: (input: AslabSessionInput) => Promise<SprintSessionDoc>;
  /** Soft delete sesi (status CANCELLED) lewat backend; hanya sesi Terjadwal tanpa dependensi. */
  cancelSession: (sessionId: string) => Promise<void>;
  updateLab: (labId: string, input: AslabLabFormInput) => Promise<LabDoc>;
  deleteLab: (labId: string) => Promise<void>;
  createRoom: (input: RoomFormInput) => Promise<RoomDoc>;
  /** Mengubah ruangan; kelas tidak ikut ditulis karena lokasinya dibaca dari rooms. */
  updateRoom: (roomId: string, input: RoomFormInput) => Promise<RoomDoc>;
  /** Soft delete; ditolak bila masih ada kelas aktif di ruangan ini. */
  deleteRoom: (roomId: string) => Promise<void>;
  bulkCreateLabs: (
    courseId: string,
    inputs: Omit<AslabLabFormInput, 'courseId'>[]
  ) => Promise<LabDoc[]>;
  assignMember: (labId: string, userId: string, role: LabMemberDoc['role']) => Promise<LabMemberDoc>;
  bulkAssignMembers: (
    labId: string,
    role: LabMemberDoc['role'],
    userIds: string[]
  ) => Promise<LabMemberDoc[]>;
  removeMember: (labId: string, userId: string) => Promise<void>;
  transferMember: (payload: TransferMemberPayload) => Promise<LabMemberDoc>;
  updateUserRole: (userId: string, nextRole: LabMemberDoc['role']) => Promise<void>;
}

const AslabContext = createContext<AslabContextValue | undefined>(undefined);

export function AslabProvider({ children }: { children: React.ReactNode }) {
  const { profile } = useAuth();
  const { rooms } = useSessionContext();
  const [courses, setCourses] = useState<CourseDoc[]>([]);
  const [labRecords, setLabs] = useState<LabDoc[]>([]);
  // Lokasi kelas selalu diambil dari rooms (single source of truth)
  const labs = useMemo(() => labRecords.map(lab => {
    const room = resolveActiveRoom(rooms, lab.roomId);
    return room ? { ...lab, ...roomMirror(room) } : lab;
  }), [labRecords, rooms]);
  const [labMembers, setLabMembers] = useState<LabMemberDoc[]>([]);
  const [users, setUsers] = useState<User[]>([]);
  const [sessions, setSessions] = useState<SprintSessionDoc[]>([]);
  const [attendances, setAttendances] = useState<SprintAttendanceDoc[]>([]);
  const [fines, setFines] = useState<FineDoc[]>([]);

  const [loading, setLoading] = useState<boolean>(true);
  const [isLiveConnected, setIsLiveConnected] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const unsubs: (() => void)[] = [];
    const onConnected = () => {
      setIsLiveConnected(true);
      setLoading(false);
    };
    const onErr = (err: Error) => {
      setError(err.message);
      setLoading(false);
    };

    unsubs.push(
      subscribeAslabCollection<CourseDoc>(
        ASLAB_COLLECTIONS.COURSES,
        (id, data) => ({
          id,
          code: typeof data.code === 'string' ? data.code : 'MK',
          name: typeof data.name === 'string' ? data.name : 'Mata Kuliah',
          totalMeetings: typeof data.totalMeetings === 'number' ? data.totalMeetings : undefined,
          isActive: data.isActive !== false,
          attendanceConfig: parseCourseAttendanceConfig(data.attendanceConfig),
          createdAt: typeof data.createdAt === 'string' ? data.createdAt : undefined,
          updatedAt: typeof data.updatedAt === 'string' ? data.updatedAt : undefined,
        }),
        (items) => {
          setCourses(items.filter(course => course.isActive !== false));
          onConnected();
        },
        onErr
      )
    );

    unsubs.push(
      subscribeAslabCollection<LabDoc>(
        ASLAB_COLLECTIONS.LABS,
        normalizeLabDoc,
        (items) => {
          setLabs(items);
          onConnected();
        },
        onErr
      )
    );

    unsubs.push(
      subscribeAslabCollection<LabMemberDoc | null>(
        ASLAB_COLLECTIONS.LAB_MEMBERS,
        normalizeLabMemberDoc,
        (items) => {
          setLabMembers(items.filter((member): member is LabMemberDoc => member !== null));
          onConnected();
        },
        onErr
      )
    );

    unsubs.push(
      subscribeAslabCollection<User | null>(
        ASLAB_COLLECTIONS.USERS,
        normalizeUserDoc,
        (items) => {
          // Akun dengan role tidak baku diabaikan
          setUsers(items.filter((u): u is User => u !== null));
          onConnected();
        },
        onErr
      )
    );

    unsubs.push(
      subscribeAslabCollection<SprintSessionDoc | null>(
        ASLAB_COLLECTIONS.SESSIONS,
        (id, data) => {
          if (typeof data.labId !== 'string' || typeof data.courseId !== 'string' ||
              typeof data.roomId !== 'string' || typeof data.asprakId !== 'string' ||
              typeof data.startAt !== 'string' || typeof data.endAt !== 'string' ||
              typeof data.sessionNumber !== 'number' ||
              !['SCHEDULED', 'OPEN', 'CLOSED'].includes(String(data.status))) return null;
          return {
            ...data, id, title: typeof data.title === 'string' ? data.title : `Sesi ${id}`,
          } as SprintSessionDoc;
        },
        (items) => {
          setSessions(items.filter((item): item is SprintSessionDoc => item !== null));
          onConnected();
        },
        onErr
      )
    );

    unsubs.push(
      subscribeAslabCollection<SprintAttendanceDoc>(
        ASLAB_COLLECTIONS.ATTENDANCES,
        (id, data) => ({
          id,
          sessionId: typeof data.sessionId === 'string' ? data.sessionId : '',
          labId: typeof data.labId === 'string' ? data.labId : '',
          studentId:
            typeof data.studentId === 'string'
              ? data.studentId
              : typeof data.userId === 'string'
              ? data.userId
              : '',
          status:
            data.status === 'PRESENT' || data.status === 'EXCUSED' || data.status === 'ABSENT'
              ? data.status
              : 'PRESENT',
          checkedInAt:
            typeof data.checkedInAt === 'string'
              ? data.checkedInAt
              : typeof data.recordedAt === 'string'
              ? data.recordedAt
              : new Date().toISOString(),
          isLate: Boolean(data.isLate),
          lateMinutes: typeof data.lateMinutes === 'number' ? data.lateMinutes : 0,
        }),
        (items) => {
          setAttendances(items);
          onConnected();
        }
      )
    );

    unsubs.push(
      subscribeAslabCollection<FineDoc>(
        ASLAB_COLLECTIONS.FINES,
        (id, data) => ({
          id,
          studentId: typeof data.studentId === 'string' ? data.studentId : '',
          sessionId: typeof data.sessionId === 'string' ? data.sessionId : '',
          labId: typeof data.labId === 'string' ? data.labId : '',
          amount: typeof data.amount === 'number' ? data.amount : 0,
          reason: typeof data.reason === 'string' ? data.reason : 'Keterlambatan praktikum',
          status:
            data.status === 'paid' ||
            data.status === 'pending' ||
            data.status === 'waived' ||
            data.status === 'unpaid'
              ? data.status
              : 'unpaid',
          createdAt:
            typeof data.createdAt === 'string' ? data.createdAt : new Date().toISOString(),
          paidAt: typeof data.paidAt === 'string' ? data.paidAt : undefined,
        }),
        (items) => {
          setFines(items);
          onConnected();
        }
      )
    );

    return () => {
      unsubs.forEach((unsub) => unsub());
    };
  }, [profile?.id]);

  const aslabId = profile?.id ?? '';

  const createCourse = useCallback(async (input: CourseFormInput) => {
    const code = (input.code?.trim() || generateCourseCode(input.name)).toUpperCase();
    if (courses.some(course => course.code.toUpperCase() === code)) {
      throw new Error('Kode praktikum sudah digunakan.');
    }
    const created = await createCourseInFirestore(input);
    if (Platform.OS === 'web') {
      setCourses((prev) => [created, ...prev]);
    }
    return created;
  }, [courses]);

  const updateCourse = useCallback(async (courseId: string, input: CourseFormInput) => {
    const code = input.code?.trim().toUpperCase();
    if (code && courses.some(course => course.id !== courseId && course.code.toUpperCase() === code)) {
      throw new Error('Kode praktikum sudah digunakan.');
    }
    const classIds = new Set(labs.filter(lab => lab.courseId === courseId).map(lab => lab.id));
    if (sessions.some(session => (session.courseId === courseId || classIds.has(session.labId)) &&
        session.sessionNumber > input.totalMeetings)) {
      throw new Error('Jumlah pertemuan tidak boleh kurang dari nomor sesi yang sudah digunakan.');
    }
    await updateCourseInFirestore(courseId, input);
    if (Platform.OS === 'web') {
      setCourses((prev) =>
        prev.map((c) =>
          c.id === courseId
            ? {
                ...c,
                code: input.code?.trim() ? input.code.trim().toUpperCase() : c.code,
                name: input.name.trim(),
                totalMeetings: input.totalMeetings,
                attendanceConfig: {
                  gracePeriodMinutes: input.gracePeriodMinutes,
                  lateFineAmount: input.lateFineAmount,
                },
              }
            : c
        )
      );
    }
  }, [courses, labs, sessions]);

  /**
   * Soft delete praktikum (isActive: false). Ditolak bila masih ada kelas aktif, karena Rules
   * mewajibkan praktikum aktif untuk membuat/mengedit kelas, atau bila ada sesi yang sedang berlangsung.
   */
  const deleteCourse = useCallback(async (courseId: string) => {
    const activeClasses = labs.filter((lab) => lab.courseId === courseId && lab.isActive !== false);
    if (activeClasses.length > 0) {
      throw new Error(
        `Praktikum ini masih memiliki ${activeClasses.length} kelas aktif. Hapus kelas tersebut terlebih dahulu.`
      );
    }
    if (sessions.some((session) => session.courseId === courseId && session.status === 'OPEN')) {
      throw new Error('Masih ada sesi praktikum yang sedang berlangsung. Tutup sesi tersebut terlebih dahulu.');
    }
    await deleteCourseInFirestore(courseId);
    if (Platform.OS === 'web') {
      setCourses((prev) => prev.filter((c) => c.id !== courseId));
    }
  }, [labs, sessions]);

  const createLab = useCallback(
    async (input: AslabLabFormInput) => {
      const created = await createLabInFirestore(aslabId, input);
      if (Platform.OS === 'web') {
        setLabs((prev) => [created, ...prev]);
      }
      return created;
    },
    [aslabId]
  );

  const createSession = useCallback(async (input: AslabSessionInput) => {
    const created = await createSessionInFirestore(input);
    if (Platform.OS === 'web') {
      setSessions((prev) => [created, ...prev]);
    }
    return created;
  }, []);

  const cancelSession = useCallback(async (sessionId: string) => {
    const target = sessions.find((item) => item.id === sessionId);
    if (!target) throw new Error('Sesi tidak ditemukan.');
    if (target.status !== 'SCHEDULED') {
      throw new Error('Hanya sesi yang belum dibuka (Terjadwal) yang dapat dihapus.');
    }
    await cancelCanonicalSession(sessionId);
    // Native: listener realtime membuang sesi CANCELLED; web: perbarui state lokal
    if (Platform.OS === 'web') {
      setSessions((prev) => prev.filter((item) => item.id !== sessionId));
    }
  }, [sessions]);

  const updateLab = useCallback(
    async (labId: string, input: AslabLabFormInput) => {
      const existing = labs.find((l) => l.id === labId);
      // Pertahankan aslab pembuat lab (aslabId tidak berubah saat lab diedit aslab lain)
      const updated = await updateLabInFirestore(
        labId,
        existing ? existing.aslabId : aslabId,
        input,
        existing?.createdAt
      );
      if (Platform.OS === 'web') {
        setLabs((prev) => prev.map((l) => (l.id === labId ? updated : l)));
      }
      return updated;
    },
    [aslabId, labs]
  );

  /**
   * Soft delete kelas (isActive: false). Ditolak bila masih ada sesi SCHEDULED atau OPEN,
   * agar tidak ada jadwal yatim di akun asprak dan praktikan. Sesi CANCELLED/CLOSED tidak menghalangi.
   */
  const deleteLab = useCallback(async (labId: string) => {
    const pending = sessions.filter(
      (sess) => sess.labId === labId && (sess.status === 'SCHEDULED' || sess.status === 'OPEN')
    );
    if (pending.some((sess) => sess.status === 'OPEN')) {
      throw new Error('Kelas ini sedang memiliki sesi berlangsung. Tutup sesi tersebut terlebih dahulu.');
    }
    if (pending.length > 0) {
      throw new Error(
        `Kelas ini masih memiliki ${pending.length} sesi terjadwal. Hapus sesi tersebut di Detail Kelas terlebih dahulu.`
      );
    }
    await deleteLabInFirestore(labId);
    if (Platform.OS === 'web') {
      setLabs((prev) =>
        prev.map((lab) =>
          lab.id === labId ? { ...lab, isActive: false } : lab
        )
      );
    }
  }, [sessions]);

  // ============ LABORATORIUM (ruangan) ============

  // Daftar rooms didengarkan oleh session-context (satu listener untuk semua role).
  const createRoom = useCallback((input: RoomFormInput) => createRoomInFirestore(input), []);

  const updateRoom = useCallback(
    async (roomId: string, input: RoomFormInput) => {
      const existing = rooms.find((r) => r.id === roomId);
      if (!existing) throw new Error('Laboratorium tidak ditemukan.');
      // Kelas tidak perlu ikut diubah: lokasinya dibaca dari rooms (roomMirror)
      return updateRoomInFirestore(existing, input);
    },
    [rooms]
  );

  const deleteRoom = useCallback(
    async (roomId: string) => {
      const usedBy = labs.filter((lab) => lab.roomId === roomId && lab.isActive !== false);
      if (usedBy.length > 0) {
        throw new Error(
          `Laboratorium ini masih dipakai ${usedBy.length} kelas. Pindahkan atau hapus kelas tersebut terlebih dahulu.`
        );
      }
      const existing = rooms.find((r) => r.id === roomId);
      if (existing) await deleteRoomInFirestore(existing);
    },
    [labs, rooms]
  );

  const bulkCreateLabs = useCallback(
    async (courseId: string, inputs: Omit<AslabLabFormInput, 'courseId'>[]) => {
      const created = await bulkCreateLabsInFirestore(aslabId, courseId, inputs);
      if (Platform.OS === 'web') {
        setLabs((prev) => [...created, ...prev]);
      }
      return created;
    },
    [aslabId]
  );

  /** Satu praktikan hanya boleh di satu kelas per praktikum (pindah kelas lewat transfer). */
  const assertPraktikanCourseRule = useCallback(
    (labId: string, role: LabMemberDoc['role'], userIds: string[]) => {
      if (role !== 'praktikan') return;
      const lab = labs.find((item) => item.id === labId);
      const courseName = courses.find((course) => course.id === lab?.courseId)?.name;
      const conflicts = findPraktikanCourseConflicts(labId, labs, labMembers, courseName);
      const blocked = userIds.filter((userId) => conflicts.has(userId));
      if (blocked.length === 0) return;
      const details = blocked
        .slice(0, 5)
        .map((userId) => {
          const name = users.find((user) => user.id === userId)?.name ?? userId;
          return `${name} (${conflicts.get(userId)})`;
        })
        .join(', ');
      const more = blocked.length > 5 ? ` dan ${blocked.length - 5} lainnya` : '';
      throw new Error(
        `Praktikan sudah terdaftar di kelas lain pada praktikum yang sama: ${details}${more}. Gunakan Pindah Kelas untuk memindahkannya.`
      );
    },
    [labs, courses, labMembers, users]
  );

  const assignMember = useCallback(
    async (labId: string, userId: string, role: LabMemberDoc['role']) => {
      assertPraktikanCourseRule(labId, role, [userId]);
      const created = await assignSingleLabMemberInFirestore(labId, userId, role);
      if (Platform.OS === 'web') {
        setLabMembers((prev) => {
          const filtered = prev.filter((m) => m.id !== created.id);
          return [created, ...filtered];
        });
      }
      return created;
    },
    [assertPraktikanCourseRule]
  );

  const bulkAssignMembers = useCallback(
    async (labId: string, role: LabMemberDoc['role'], userIds: string[]) => {
      assertPraktikanCourseRule(labId, role, userIds);
      const assigned = await bulkAssignLabMembersInFirestore(labId, role, userIds);
      if (Platform.OS === 'web') {
        setLabMembers((prev) => {
          const ids = new Set(assigned.map((a) => a.id));
          return [...assigned, ...prev.filter((m) => !ids.has(m.id))];
        });
      }
      return assigned;
    },
    [assertPraktikanCourseRule]
  );

  /**
   * Keluarkan anggota (soft delete: isActive false + removedAt). Ditolak selama ada sesi OPEN
   * yang melibatkannya: backend mewajibkan keanggotaan aktif untuk presensi (praktikan) dan
   * untuk mengubah status sesi atau QR (asprak).
   */
  const removeMember = useCallback(async (labId: string, userId: string) => {
    const member = labMembers.find(
      (m) => m.labId === labId && m.userId === userId && m.isActive !== false
    );
    if (!member) throw new Error('Anggota tidak ditemukan atau sudah dikeluarkan.');
    const openSessions = sessions.filter((sess) => sess.labId === labId && sess.status === 'OPEN');
    if (member.role === 'praktikan' && openSessions.length > 0) {
      throw new Error(
        'Kelas ini sedang memiliki sesi berlangsung. Keluarkan praktikan setelah sesi ditutup agar tidak tercatat tidak hadir.'
      );
    }
    if (
      member.role === 'asprak' &&
      openSessions.some((sess) => sess.asprakId === userId || sess.substituteAsprakId === userId)
    ) {
      throw new Error('Asprak ini sedang bertugas di sesi yang berlangsung. Tutup sesi tersebut terlebih dahulu.');
    }
    await removeLabMemberInFirestore(labId, userId);
    if (Platform.OS === 'web') {
      const targetId = `${labId}_${userId}`;
      setLabMembers((prev) =>
        prev.map((m) =>
          m.id === targetId
            ? { ...m, isActive: false, removedAt: new Date().toISOString() }
            : m
        )
      );
    }
  }, [labMembers, sessions]);

  const transferMember = useCallback(async (payload: TransferMemberPayload) => {
    const moved = await transferLabMemberInFirestore(payload);
    if (Platform.OS === 'web') {
      const oldId = `${payload.fromLabId}_${payload.userId}`;
      setLabMembers((prev) => [
        moved,
        ...prev
          .filter((m) => m.id !== moved.id)
          .map((m) =>
            m.id === oldId
              ? { ...m, isActive: false, removedAt: new Date().toISOString() }
              : m
          ),
      ]);
    }
    return moved;
  }, []);

  const updateUserRole = useCallback(async (userId: string, nextRole: LabMemberDoc['role']) => {
    await updateUserRoleInFirestore(userId, nextRole);
    if (Platform.OS === 'web') {
      const now = new Date().toISOString();
      setUsers((prev) =>
        prev.map((u) => (u.id === userId ? { ...u, role: nextRole } : u))
      );
      setLabMembers((prev) =>
        prev.map((m) =>
          m.userId === userId && m.isActive !== false && m.role !== nextRole
            ? { ...m, isActive: false, removedAt: now }
            : m
        )
      );
    }
  }, []);

  // Setiap aslab berhak mengelola SEMUA lab, jadi data tidak difilter per aslabId.
  const value = useMemo<AslabContextValue>(
    () => ({
      courses,
      rooms,
      labs,
      labMembers,
      users,
      sessions,
      attendances,
      fines,
      loading,
      isLiveConnected,
      error,
      createCourse,
      updateCourse,
      deleteCourse,
      createLab,
      createSession,
      cancelSession,
      updateLab,
      deleteLab,
      createRoom,
      updateRoom,
      deleteRoom,
      bulkCreateLabs,
      assignMember,
      bulkAssignMembers,
      removeMember,
      transferMember,
      updateUserRole,
    }),
    [
      createSession,
      cancelSession,
      courses,
      rooms,
      createRoom,
      updateRoom,
      deleteRoom,
      labs,
      labMembers,
      users,
      sessions,
      attendances,
      fines,
      loading,
      isLiveConnected,
      error,
      createCourse,
      updateCourse,
      deleteCourse,
      createLab,
      updateLab,
      deleteLab,
      bulkCreateLabs,
      assignMember,
      bulkAssignMembers,
      removeMember,
      transferMember,
      updateUserRole,
    ]
  );

  return <AslabContext.Provider value={value}>{children}</AslabContext.Provider>;
}

export function useAslab() {
  const ctx = useContext(AslabContext);
  if (!ctx) {
    throw new Error('useAslab must be used inside AslabProvider');
  }
  return ctx;
}
