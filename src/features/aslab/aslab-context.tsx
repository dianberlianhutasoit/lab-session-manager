import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { Platform } from 'react-native';

import { useAuth } from '@/context/auth-context';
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
  type AslabSessionInput,
  deleteLabInFirestore,
  deleteRoomInFirestore,
  normalizeLabDoc,
  normalizeLabMemberDoc,
  normalizeRoomDoc,
  normalizeUserDoc,
  roomLocationFields,
  updateRoomInFirestore,
  removeLabMemberInFirestore,
  subscribeAslabCollection,
  transferLabMemberInFirestore,
  updateCourseInFirestore,
  updateLabInFirestore,
  updateUserRoleInFirestore,
} from './aslab-firestore';
import { planLegacyRoomMigration, roomToFormInput } from './lab-place';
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
  updateLab: (labId: string, input: AslabLabFormInput) => Promise<LabDoc>;
  deleteLab: (labId: string) => Promise<void>;
  createRoom: (input: RoomFormInput) => Promise<RoomDoc>;
  /** Mengubah ruangan sekaligus menyinkronkan lokasi presensi ke kelas-kelas di ruangan ini. */
  updateRoom: (roomId: string, input: RoomFormInput) => Promise<RoomDoc>;
  /** Soft delete; ditolak bila masih ada kelas aktif di ruangan ini. */
  deleteRoom: (roomId: string) => Promise<void>;
  /**
   * Menempatkan kelas lama (tanpa roomId) ke laboratorium: memakai laboratorium dengan
   * nama sama bila ada, atau membuat laboratorium baru dari data lokasi kelas.
   */
  migrateLegacyClasses: () => Promise<{ createdRooms: number; linkedClasses: number }>;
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
  const [courses, setCourses] = useState<CourseDoc[]>([]);
  const [rooms, setRooms] = useState<RoomDoc[]>([]);
  const [labs, setLabs] = useState<LabDoc[]>([]);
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
          attendanceConfig: parseCourseAttendanceConfig(data.attendanceConfig),
          createdAt: typeof data.createdAt === 'string' ? data.createdAt : undefined,
          updatedAt: typeof data.updatedAt === 'string' ? data.updatedAt : undefined,
        }),
        (items) => {
          setCourses(items);
          onConnected();
        },
        onErr
      )
    );

    unsubs.push(
      subscribeAslabCollection<RoomDoc | null>(
        ASLAB_COLLECTIONS.ROOMS,
        normalizeRoomDoc,
        (items) => {
          setRooms(
            items
              .filter((room): room is RoomDoc => room !== null)
              .sort((a, b) => a.name.localeCompare(b.name))
          );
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
      subscribeAslabCollection<LabMemberDoc>(
        ASLAB_COLLECTIONS.LAB_MEMBERS,
        normalizeLabMemberDoc,
        (items) => {
          setLabMembers(items);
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
      subscribeAslabCollection<SprintSessionDoc>(
        ASLAB_COLLECTIONS.SESSIONS,
        (id, data) => ({
          id,
          labId: typeof data.labId === 'string' ? data.labId : '',
          courseId: typeof data.courseId === 'string' ? data.courseId : '',
          asprakId:
            typeof data.asprakId === 'string'
              ? data.asprakId
              : typeof data.assistantId === 'string'
              ? data.assistantId
              : '',
          title: typeof data.title === 'string' ? data.title : `Sesi ${id}`,
          sessionNumber: typeof data.sessionNumber === 'number' ? data.sessionNumber : 1,
          startAt:
            typeof data.startAt === 'string'
              ? data.startAt
              : typeof data.openedAt === 'string'
              ? data.openedAt
              : typeof data.createdAt === 'string'
              ? data.createdAt
              : new Date().toISOString(),
          endAt:
            typeof data.endAt === 'string'
              ? data.endAt
              : typeof data.closedAt === 'string'
              ? data.closedAt
              : new Date().toISOString(),
          status:
            data.status === 'OPEN' || data.status === 'CLOSED' || data.status === 'SCHEDULED'
              ? data.status
              : 'SCHEDULED',
          openedAt: typeof data.openedAt === 'string' ? data.openedAt : undefined,
          closedAt: typeof data.closedAt === 'string' ? data.closedAt : undefined,
          configSnapshot: data.configSnapshot as SprintSessionDoc['configSnapshot'],
          scheduleId: typeof data.scheduleId === 'string' ? data.scheduleId : undefined,
          assistantId: typeof data.assistantId === 'string' ? data.assistantId : undefined,
        }),
        (items) => {
          setSessions(items);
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
    const created = await createCourseInFirestore(input);
    if (Platform.OS === 'web') {
      setCourses((prev) => [created, ...prev]);
    }
    return created;
  }, []);

  const updateCourse = useCallback(async (courseId: string, input: CourseFormInput) => {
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
  }, []);

  const deleteCourse = useCallback(async (courseId: string) => {
    await deleteCourseInFirestore(courseId);
    if (Platform.OS === 'web') {
      setCourses((prev) => prev.filter((c) => c.id !== courseId));
    }
  }, []);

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

  const deleteLab = useCallback(async (labId: string) => {
    await deleteLabInFirestore(labId);
    if (Platform.OS === 'web') {
      setLabs((prev) =>
        prev.map((lab) =>
          lab.id === labId ? { ...lab, isActive: false } : lab
        )
      );
    }
  }, []);

  // ============ LABORATORIUM (ruangan) ============

  const createRoom = useCallback(async (input: RoomFormInput) => {
    const created = await createRoomInFirestore(input);
    if (Platform.OS === 'web') {
      setRooms((prev) => [...prev, created].sort((a, b) => a.name.localeCompare(b.name)));
    }
    return created;
  }, []);

  const updateRoom = useCallback(
    async (roomId: string, input: RoomFormInput) => {
      const existing = rooms.find((r) => r.id === roomId);
      // Kelas aktif di ruangan ini ikut diperbarui lokasi presensinya
      const linkedLabIds = labs
        .filter((lab) => lab.roomId === roomId && lab.isActive !== false)
        .map((lab) => lab.id);
      const updated = await updateRoomInFirestore(
        roomId,
        input,
        linkedLabIds,
        existing?.createdAt
      );
      if (Platform.OS === 'web') {
        const patch = roomLocationFields(updated);
        setRooms((prev) => prev.map((r) => (r.id === roomId ? updated : r)));
        setLabs((prev) =>
          prev.map((lab) => (linkedLabIds.includes(lab.id) ? { ...lab, ...patch } : lab))
        );
      }
      return updated;
    },
    [rooms, labs]
  );

  const deleteRoom = useCallback(
    async (roomId: string) => {
      const usedBy = labs.filter((lab) => lab.roomId === roomId && lab.isActive !== false);
      if (usedBy.length > 0) {
        throw new Error(
          `Laboratorium ini masih dipakai ${usedBy.length} kelas. Pindahkan atau hapus kelas tersebut terlebih dahulu.`
        );
      }
      await deleteRoomInFirestore(roomId);
      if (Platform.OS === 'web') {
        setRooms((prev) => prev.map((r) => (r.id === roomId ? { ...r, isActive: false } : r)));
      }
    },
    [labs]
  );

  const migrateLegacyClasses = useCallback(async () => {
    const plan = planLegacyRoomMigration(labs, rooms);
    let createdRooms = 0;
    let linkedClasses = 0;

    for (const group of plan.groups) {
      let room = group.existingRoom;
      if (!room) {
        room = await createRoomInFirestore(group.input);
        createdRooms += 1;
      }
      // Simpan ulang ruangan tanpa perubahan sekaligus menyalin lokasinya ke kelas-kelas lama
      const saved = await updateRoomInFirestore(
        room.id,
        roomToFormInput(room),
        group.labIds,
        room.createdAt
      );
      linkedClasses += group.labIds.length;

      if (Platform.OS === 'web') {
        const patch = roomLocationFields(saved);
        setRooms((prev) =>
          [...prev.filter((r) => r.id !== saved.id), saved].sort((a, b) =>
            a.name.localeCompare(b.name)
          )
        );
        setLabs((prev) =>
          prev.map((lab) => (group.labIds.includes(lab.id) ? { ...lab, ...patch } : lab))
        );
      }
    }
    return { createdRooms, linkedClasses };
  }, [labs, rooms]);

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

  const assignMember = useCallback(
    async (labId: string, userId: string, role: LabMemberDoc['role']) => {
      const created = await assignSingleLabMemberInFirestore(labId, userId, role);
      if (Platform.OS === 'web') {
        setLabMembers((prev) => {
          const filtered = prev.filter((m) => m.id !== created.id);
          return [created, ...filtered];
        });
      }
      return created;
    },
    []
  );

  const bulkAssignMembers = useCallback(
    async (labId: string, role: LabMemberDoc['role'], userIds: string[]) => {
      const assigned = await bulkAssignLabMembersInFirestore(labId, role, userIds);
      if (Platform.OS === 'web') {
        setLabMembers((prev) => {
          const ids = new Set(assigned.map((a) => a.id));
          return [...assigned, ...prev.filter((m) => !ids.has(m.id))];
        });
      }
      return assigned;
    },
    []
  );

  const removeMember = useCallback(async (labId: string, userId: string) => {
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
  }, []);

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
      updateLab,
      deleteLab,
      createRoom,
      updateRoom,
      deleteRoom,
      migrateLegacyClasses,
      bulkCreateLabs,
      assignMember,
      bulkAssignMembers,
      removeMember,
      transferMember,
      updateUserRole,
    }),
    [
      createSession,
      courses,
      rooms,
      createRoom,
      updateRoom,
      deleteRoom,
      migrateLegacyClasses,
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
