import { Platform } from 'react-native';
import {
  collection,
  deleteDoc,
  doc,
  getDocs,
  onSnapshot,
  query,
  runTransaction,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from '@react-native-firebase/firestore';

import { firestore } from '@/services/firebase';
import { db as webFirestore } from '@/config/firebase';
import {
  collection as webCollection,
  deleteDoc as webDeleteDoc,
  doc as webDoc,
  getDocs as webGetDocs,
  onSnapshot as webOnSnapshot,
  query as webQuery,
  runTransaction as webRunTransaction,
  setDoc as webSetDoc,
  updateDoc as webUpdateDoc,
  where as webWhere,
  writeBatch as webWriteBatch,
} from 'firebase/firestore';
import type {
  CourseDoc,
  LabDoc,
  LabMemberDoc,
  RoomDoc,
  SprintSessionDoc,
  User,
} from '@/types';
import type {
  AslabLabFormInput,
  CourseFormInput,
  RoomFormInput,
  TransferMemberPayload,
} from './types';

export const ASLAB_COLLECTIONS = {
  USERS: 'users',
  COURSES: 'courses',
  LABS: 'labs',
  LAB_MEMBERS: 'labMembers',
  ROOMS: 'rooms',
  SESSIONS: 'sessions',
  ATTENDANCES: 'attendances',
  FINES: 'fines',
} as const;

function stripUndefined<T extends object>(obj: T): Record<string, unknown> {
  const cleaned: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(obj)) {
    if (value !== undefined) {
      cleaned[key] = value;
    }
  }
  return cleaned;
}

function getFirestoreInstance(): typeof firestore | null {
  if (Platform.OS === 'web') {
    return null;
  }
  return firestore;
}

function requireWebFirestore() {
  if (!webFirestore) {
    throw new Error('Firebase Firestore belum dikonfigurasi untuk versi web.');
  }
  return webFirestore;
}

/**
 * Normalizes both Sprint 4 LabDoc and legacy Sprint 3 flat Lab documents
 * so existing maps/sessions and new Aslab screens stay 100% interoperable.
 */
export function normalizeLabDoc(id: string, raw: Record<string, unknown>): LabDoc {
  const loc = (raw.location as Record<string, unknown> | undefined) ?? {};
  const cfg = (raw.attendanceConfig as Record<string, unknown> | undefined) ?? {};

  const latitude =
    typeof loc.latitude === 'number'
      ? loc.latitude
      : typeof raw.latitude === 'number'
      ? raw.latitude
      : -6.9175;
  const longitude =
    typeof loc.longitude === 'number'
      ? loc.longitude
      : typeof raw.longitude === 'number'
      ? raw.longitude
      : 107.6191;
  const building =
    typeof loc.name === 'string' && loc.name.trim()
      ? loc.name
      : typeof raw.building === 'string' && raw.building.trim()
      ? raw.building
      : 'Gedung Laboratorium';
  const address =
    typeof loc.address === 'string' && loc.address.trim()
      ? loc.address
      : building;
  const radiusMeters =
    typeof raw.radiusMeters === 'number'
      ? raw.radiusMeters
      : typeof raw.radius === 'number'
      ? raw.radius
      : 30;
  const gracePeriodMinutes =
    typeof cfg.gracePeriodMinutes === 'number' ? cfg.gracePeriodMinutes : 15;
  const lateFineAmount =
    typeof cfg.lateFineAmount === 'number' ? cfg.lateFineAmount : 10000;

  return {
    id,
    courseId: typeof raw.courseId === 'string' ? raw.courseId : '',
    roomId: typeof raw.roomId === 'string' && raw.roomId ? raw.roomId : undefined,
    name: typeof raw.name === 'string' ? raw.name : 'Laboratorium',
    aslabId: typeof raw.aslabId === 'string' ? raw.aslabId : '',
    location: {
      name: building,
      address,
      latitude,
      longitude,
    },
    radiusMeters,
    attendanceConfig: {
      gracePeriodMinutes,
      lateFineAmount,
    },
    building,
    latitude,
    longitude,
    radius: radiusMeters,
    code: typeof raw.code === 'string' ? raw.code : undefined,
    capacity: typeof raw.capacity === 'number' ? raw.capacity : undefined,
    description: typeof raw.description === 'string' ? raw.description : undefined,
    isActive: typeof raw.isActive === 'boolean' ? raw.isActive : true,
    createdAt: typeof raw.createdAt === 'string' ? raw.createdAt : undefined,
    updatedAt: typeof raw.updatedAt === 'string' ? raw.updatedAt : undefined,
  };
}

/** Mengubah dokumen rooms menjadi RoomDoc. Dokumen tanpa koordinat valid diabaikan (null). */
export function normalizeRoomDoc(id: string, raw: Record<string, unknown>): RoomDoc | null {
  const latitude = raw.latitude;
  const longitude = raw.longitude;
  if (typeof latitude !== 'number' || typeof longitude !== 'number') return null;
  return {
    id,
    name: typeof raw.name === 'string' && raw.name.trim() ? raw.name : 'Laboratorium',
    building: typeof raw.building === 'string' ? raw.building : '',
    address: typeof raw.address === 'string' && raw.address.trim() ? raw.address : undefined,
    latitude,
    longitude,
    radiusMeters: typeof raw.radiusMeters === 'number' ? raw.radiusMeters : 30,
    capacity: typeof raw.capacity === 'number' ? raw.capacity : undefined,
    isActive: typeof raw.isActive === 'boolean' ? raw.isActive : true,
    createdAt: typeof raw.createdAt === 'string' ? raw.createdAt : undefined,
    updatedAt: typeof raw.updatedAt === 'string' ? raw.updatedAt : undefined,
  };
}

export function normalizeLabMemberDoc(
  id: string,
  raw: Record<string, unknown>
): LabMemberDoc {
  return {
    id,
    labId: typeof raw.labId === 'string' ? raw.labId : '',
    userId: typeof raw.userId === 'string' ? raw.userId : '',
    role: raw.role === 'asprak' ? 'asprak' : 'praktikan',
    assignedAt: typeof raw.assignedAt === 'string' ? raw.assignedAt : '',
    isActive: raw.isActive !== false,
    removedAt: typeof raw.removedAt === 'string' ? raw.removedAt : null,
  };
}

/**
 * Mengubah dokumen users menjadi User. Hanya role baku (aslab, asprak, praktikan) yang diterima;
 * dokumen dengan role lain mengembalikan null agar tidak salah masuk daftar (mis. dianggap praktikan).
 */
export function normalizeUserDoc(id: string, raw: Record<string, unknown>): User | null {
  const rawRole = raw.role;
  if (rawRole !== 'aslab' && rawRole !== 'asprak' && rawRole !== 'praktikan') {
    return null;
  }
  const role: User['role'] = rawRole;

  return {
    id,
    uid: typeof raw.uid === 'string' ? raw.uid : id,
    name: typeof raw.name === 'string' ? raw.name : 'Pengguna',
    email: typeof raw.email === 'string' ? raw.email : '',
    role,
    nim: typeof raw.nim === 'string' ? raw.nim : undefined,
    createdAt: typeof raw.createdAt === 'string' ? raw.createdAt : undefined,
    expoPushToken: typeof raw.expoPushToken === 'string' ? raw.expoPushToken : null,
  };
}

export function subscribeAslabCollection<T>(
  collectionName: string,
  mapper: (id: string, data: Record<string, unknown>) => T,
  onData: (items: T[]) => void,
  onError?: (err: Error) => void
): () => void {
  if (Platform.OS === 'web') {
    const db = requireWebFirestore();
    return webOnSnapshot(
      webCollection(db, collectionName),
      (snapshot) => {
        onData(snapshot.docs.map((item) => mapper(item.id, item.data() as Record<string, unknown>)));
      },
      (error) => {
        console.warn(`[AslabFirestore] Error listening to ${collectionName}:`, error);
        onError?.(error);
      }
    );
  }

  const db = getFirestoreInstance();
  if (!db) {
    return () => {};
  }

  return onSnapshot(
    collection(db, collectionName),
    (snapshot) => {
      const items: T[] = [];
      snapshot.forEach((docSnap) => {
        items.push(mapper(docSnap.id, docSnap.data() as Record<string, unknown>));
      });
      onData(items);
    },
    (error) => {
      console.warn(`[AslabFirestore] Error listening to ${collectionName}:`, error);
      onError?.(error);
    }
  );
}

// ============================================================
// WRITE OPERATIONS — Strictly Dev A Owned Collections Only:
// `courses`, `labs`, `labMembers`
// ============================================================

/** Kode otomatis dari inisial nama mata kuliah, mis. "Basis Data" -> "BD". */
export function generateCourseCode(name: string): string {
  const initials = name
    .trim()
    .split(/\s+/)
    .map((word) => word.replace(/[^a-zA-Z0-9]/g, '').charAt(0))
    .join('')
    .toUpperCase()
    .slice(0, 8);
  return initials || 'MK';
}

function buildCourseConfigFields(input: CourseFormInput) {
  return {
    totalMeetings: Math.round(input.totalMeetings),
    attendanceConfig: {
      gracePeriodMinutes: Math.round(input.gracePeriodMinutes),
      lateFineAmount: Math.round(input.lateFineAmount),
    },
  };
}

export async function createCourseInFirestore(input: CourseFormInput): Promise<CourseDoc> {
  const db = getFirestoreInstance();
  const normalizedCode = (input.code?.trim() || generateCourseCode(input.name)).toUpperCase();
  const id = `course-${normalizedCode.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-${Date.now().toString(36)}`;
  const now = new Date().toISOString();
  const payload: CourseDoc = {
    id,
    code: normalizedCode,
    name: input.name.trim(),
    ...buildCourseConfigFields(input),
    createdAt: now,
    updatedAt: now,
  };

  if (db) {
    await setDoc(doc(db, ASLAB_COLLECTIONS.COURSES, id), stripUndefined(payload));
  } else if (Platform.OS === 'web') {
    await webSetDoc(webDoc(requireWebFirestore(), ASLAB_COLLECTIONS.COURSES, id), stripUndefined(payload));
  } else {
    throw new Error('Firebase Firestore tidak tersedia.');
  }
  return payload;
}

export async function updateCourseInFirestore(
  courseId: string,
  input: CourseFormInput
): Promise<void> {
  const db = getFirestoreInstance();

  const payload = stripUndefined({
    // Kode lama dipertahankan bila input.code kosong
    code: input.code?.trim() ? input.code.trim().toUpperCase() : undefined,
    name: input.name.trim(),
    ...buildCourseConfigFields(input),
    updatedAt: new Date().toISOString(),
  });
  if (db) {
    await updateDoc(doc(db, ASLAB_COLLECTIONS.COURSES, courseId), payload);
  } else if (Platform.OS === 'web') {
    await webUpdateDoc(webDoc(requireWebFirestore(), ASLAB_COLLECTIONS.COURSES, courseId), payload);
  } else {
    throw new Error('Firebase Firestore tidak tersedia.');
  }
}

export async function deleteCourseInFirestore(courseId: string): Promise<void> {
  const db = getFirestoreInstance();
  if (db) {
    await deleteDoc(doc(db, ASLAB_COLLECTIONS.COURSES, courseId));
  } else if (Platform.OS === 'web') {
    await webDeleteDoc(webDoc(requireWebFirestore(), ASLAB_COLLECTIONS.COURSES, courseId));
  } else {
    throw new Error('Firebase Firestore tidak tersedia.');
  }
}

function buildLabDocument(id: string, aslabId: string, input: AslabLabFormInput, createdAt?: string): LabDoc {
  const now = new Date().toISOString();
  const building = input.building.trim() || 'Gedung Laboratorium';
  const address = input.address.trim() || building;

  return {
    id,
    courseId: input.courseId,
    roomId: input.roomId || undefined,
    name: input.name.trim(),
    aslabId,
    location: {
      name: building,
      address,
      latitude: input.latitude,
      longitude: input.longitude,
    },
    radiusMeters: input.radiusMeters,
    attendanceConfig: {
      gracePeriodMinutes: input.gracePeriodMinutes,
      lateFineAmount: input.lateFineAmount,
    },
    // Flat mirror fields for existing maps.tsx & session screens
    building,
    latitude: input.latitude,
    longitude: input.longitude,
    radius: input.radiusMeters,
    capacity: input.capacity,
    description: input.description?.trim() || undefined,
    isActive: true,
    createdAt: createdAt ?? now,
    updatedAt: now,
  };
}

export interface AslabSessionInput {
  labId: string;
  courseId: string;
  asprakId?: string;
  title: string;
  sessionNumber: number;
  startAt: string;
  endAt: string;
}

/** Membuat satu jadwal pertemuan (status SCHEDULED) untuk sebuah kelas. */
export async function createSessionInFirestore(input: AslabSessionInput): Promise<SprintSessionDoc> {
  const db = getFirestoreInstance();
  const id = `session-${input.labId}-p${input.sessionNumber}-${Date.now().toString(36)}`
    .replace(/[^a-zA-Z0-9_-]+/g, '-')
    .slice(0, 128);
  const now = new Date().toISOString();
  const payload: SprintSessionDoc = {
    id,
    labId: input.labId,
    courseId: input.courseId,
    asprakId: input.asprakId ?? '',
    title: input.title,
    sessionNumber: input.sessionNumber,
    startAt: input.startAt,
    endAt: input.endAt,
    status: 'SCHEDULED',
  };
  const data = stripUndefined({
    ...payload,
    asprakId: input.asprakId || undefined,
    createdAt: now,
    updatedAt: now,
  });

  if (db) {
    await setDoc(doc(db, ASLAB_COLLECTIONS.SESSIONS, id), data);
  } else if (Platform.OS === 'web') {
    await webSetDoc(webDoc(requireWebFirestore(), ASLAB_COLLECTIONS.SESSIONS, id), data);
  } else {
    throw new Error('Firebase Firestore tidak tersedia.');
  }
  return payload;
}

export async function createLabInFirestore(
  aslabId: string,
  input: AslabLabFormInput
): Promise<LabDoc> {
  const db = getFirestoreInstance();
  const slug = input.name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 24);
  const id = `lab-${slug || 'baru'}-${Date.now().toString(36)}`;
  const labDoc = buildLabDocument(id, aslabId, input);

  if (db) {
    await setDoc(doc(db, ASLAB_COLLECTIONS.LABS, id), stripUndefined(labDoc));
  } else if (Platform.OS === 'web') {
    await webSetDoc(webDoc(requireWebFirestore(), ASLAB_COLLECTIONS.LABS, id), stripUndefined(labDoc));
  } else {
    throw new Error('Firebase Firestore tidak tersedia.');
  }
  return labDoc;
}

export async function updateLabInFirestore(
  labId: string,
  aslabId: string,
  input: AslabLabFormInput,
  existingCreatedAt?: string
): Promise<LabDoc> {
  const db = getFirestoreInstance();
  const labDoc = buildLabDocument(labId, aslabId, input, existingCreatedAt);

  if (db) {
    await setDoc(doc(db, ASLAB_COLLECTIONS.LABS, labId), stripUndefined(labDoc), { merge: true });
  } else if (Platform.OS === 'web') {
    await webSetDoc(webDoc(requireWebFirestore(), ASLAB_COLLECTIONS.LABS, labId), stripUndefined(labDoc), { merge: true });
  } else {
    throw new Error('Firebase Firestore tidak tersedia.');
  }
  return labDoc;
}

// ============================================================
// LABORATORIUM (rooms) — ruangan fisik tempat kelas dilaksanakan
// ============================================================

function buildRoomDocument(id: string, input: RoomFormInput, createdAt?: string): RoomDoc {
  const now = new Date().toISOString();
  return {
    id,
    name: input.name.trim(),
    building: input.building.trim(),
    address: input.address?.trim() || undefined,
    latitude: input.latitude,
    longitude: input.longitude,
    radiusMeters: input.radiusMeters,
    capacity: input.capacity,
    isActive: true,
    createdAt: createdAt ?? now,
    updatedAt: now,
  };
}

/**
 * Field lokasi presensi kelas yang disalin dari ruangannya.
 * Presensi praktikan & buka sesi asprak membaca lokasi dari dokumen kelas (labs),
 * sehingga salinan ini harus selalu sama dengan data ruangan.
 */
export function roomLocationFields(room: RoomDoc) {
  // Konvensi dokumen kelas: location.name = gedung, location.address = nama lab
  // (dibaca halaman lama yang belum memakai koleksi rooms).
  const address = room.name;
  return {
    roomId: room.id,
    building: room.building,
    location: {
      name: room.building,
      address,
      latitude: room.latitude,
      longitude: room.longitude,
    },
    latitude: room.latitude,
    longitude: room.longitude,
    radiusMeters: room.radiusMeters,
    radius: room.radiusMeters,
  };
}

export async function createRoomInFirestore(input: RoomFormInput): Promise<RoomDoc> {
  const db = getFirestoreInstance();
  const slug = input.name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 24);
  const id = `room-${slug || 'baru'}-${Date.now().toString(36)}`;
  const room = buildRoomDocument(id, input);

  if (db) {
    await setDoc(doc(db, ASLAB_COLLECTIONS.ROOMS, id), stripUndefined(room));
  } else if (Platform.OS === 'web') {
    await webSetDoc(webDoc(requireWebFirestore(), ASLAB_COLLECTIONS.ROOMS, id), stripUndefined(room));
  } else {
    throw new Error('Firebase Firestore tidak tersedia.');
  }
  return room;
}

/**
 * Memperbarui ruangan sekaligus menyinkronkan lokasi presensi ke semua kelas
 * yang memakai ruangan ini (satu batch, agar data tidak setengah berubah).
 */
export async function updateRoomInFirestore(
  roomId: string,
  input: RoomFormInput,
  linkedLabIds: string[],
  existingCreatedAt?: string
): Promise<RoomDoc> {
  const db = getFirestoreInstance();
  const room = buildRoomDocument(roomId, input, existingCreatedAt);
  const now = room.updatedAt;
  const labPatch = { ...roomLocationFields(room), updatedAt: now };

  if (db) {
    const batch = writeBatch(db);
    batch.set(doc(db, ASLAB_COLLECTIONS.ROOMS, roomId), stripUndefined(room), { merge: true });
    for (const labId of linkedLabIds) {
      batch.update(doc(db, ASLAB_COLLECTIONS.LABS, labId), labPatch);
    }
    await batch.commit();
  } else if (Platform.OS === 'web') {
    const webDb = requireWebFirestore();
    const batch = webWriteBatch(webDb);
    batch.set(webDoc(webDb, ASLAB_COLLECTIONS.ROOMS, roomId), stripUndefined(room), { merge: true });
    for (const labId of linkedLabIds) {
      batch.update(webDoc(webDb, ASLAB_COLLECTIONS.LABS, labId), labPatch);
    }
    await batch.commit();
  } else {
    throw new Error('Firebase Firestore tidak tersedia.');
  }
  return room;
}

/** Hapus ruangan secara soft delete (isActive: false); dokumen tetap ada untuk riwayat. */
export async function deleteRoomInFirestore(roomId: string): Promise<void> {
  const db = getFirestoreInstance();
  const payload = { isActive: false, updatedAt: new Date().toISOString() };
  if (db) {
    await updateDoc(doc(db, ASLAB_COLLECTIONS.ROOMS, roomId), payload);
  } else if (Platform.OS === 'web') {
    await webUpdateDoc(webDoc(requireWebFirestore(), ASLAB_COLLECTIONS.ROOMS, roomId), payload);
  } else {
    throw new Error('Firebase Firestore tidak tersedia.');
  }
}

export async function deleteLabInFirestore(labId: string): Promise<void> {
  const db = getFirestoreInstance();
  const payload = { isActive: false, updatedAt: new Date().toISOString() };
  if (db) {
    await updateDoc(doc(db, ASLAB_COLLECTIONS.LABS, labId), payload);
  } else if (Platform.OS === 'web') {
    await webUpdateDoc(webDoc(requireWebFirestore(), ASLAB_COLLECTIONS.LABS, labId), payload);
  } else {
    throw new Error('Firebase Firestore tidak tersedia.');
  }
}

/**
 * Bulk 1: Pembuatan banyak Lab sekaligus berdasarkan 1 Mata Kuliah
 */
export async function bulkCreateLabsInFirestore(
  aslabId: string,
  courseId: string,
  inputs: Omit<AslabLabFormInput, 'courseId'>[]
): Promise<LabDoc[]> {
  const db = getFirestoreInstance();
  const created: LabDoc[] = [];
  const baseTs = Date.now();

  if (db || Platform.OS === 'web') {
    const batch = db ? writeBatch(db) : null;
    const webBatch = db ? null : webWriteBatch(requireWebFirestore());
    inputs.forEach((item, index) => {
      const slug = item.name
        .trim()
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-|-$/g, '')
        .slice(0, 20);
      const id = `lab-${slug || 'bulk'}-${(baseTs + index).toString(36)}`;
      const labDoc = buildLabDocument(id, aslabId, { ...item, courseId });
      created.push(labDoc);
      if (db) {
        batch!.set(doc(db, ASLAB_COLLECTIONS.LABS, id), stripUndefined(labDoc));
      } else {
        webBatch!.set(webDoc(requireWebFirestore(), ASLAB_COLLECTIONS.LABS, id), stripUndefined(labDoc));
      }
    });
    await (db ? batch!.commit() : webBatch!.commit());
  } else {
    throw new Error('Firebase Firestore tidak tersedia.');
  }

  return created;
}

/**
 * Bulk 2 & Bulk 3: Alokasi banyak Praktikan atau Asprak ke Lab tertentu
 * ID deterministik: `${labId}_${userId}`
 */
export async function bulkAssignLabMembersInFirestore(
  labId: string,
  role: LabMemberDoc['role'],
  userIds: string[]
): Promise<LabMemberDoc[]> {
  const db = getFirestoreInstance();
  const now = new Date().toISOString();
  const uniqueUserIds = Array.from(new Set(userIds.filter(Boolean)));
  const assigned: LabMemberDoc[] = uniqueUserIds.map((userId) => ({
    id: `${labId}_${userId}`,
    labId,
    userId,
    role,
    assignedAt: now,
    isActive: true,
    removedAt: null,
  }));

  if (assigned.length > 0 && (db || Platform.OS === 'web')) {
    const batch = db ? writeBatch(db) : null;
    const webBatch = db ? null : webWriteBatch(requireWebFirestore());
    for (const member of assigned) {
      if (db) {
        batch!.set(doc(db, ASLAB_COLLECTIONS.LAB_MEMBERS, member.id), stripUndefined(member), { merge: true });
      } else {
        webBatch!.set(webDoc(requireWebFirestore(), ASLAB_COLLECTIONS.LAB_MEMBERS, member.id), stripUndefined(member), { merge: true });
      }
    }
    await (db ? batch!.commit() : webBatch!.commit());
  } else if (!db && Platform.OS !== 'web') {
    throw new Error('Firebase Firestore tidak tersedia.');
  }

  return assigned;
}

export async function assignSingleLabMemberInFirestore(
  labId: string,
  userId: string,
  role: LabMemberDoc['role']
): Promise<LabMemberDoc> {
  const [created] = await bulkAssignLabMembersInFirestore(labId, role, [userId]);
  return created;
}

export async function removeLabMemberInFirestore(labId: string, userId: string): Promise<void> {
  const db = getFirestoreInstance();
  const memberRefId = `${labId}_${userId}`;
  const payload = { isActive: false, removedAt: new Date().toISOString() };
  if (db) {
    await updateDoc(doc(db, ASLAB_COLLECTIONS.LAB_MEMBERS, memberRefId), payload);
  } else if (Platform.OS === 'web') {
    await webUpdateDoc(webDoc(requireWebFirestore(), ASLAB_COLLECTIONS.LAB_MEMBERS, memberRefId), payload);
  } else {
    throw new Error('Firebase Firestore tidak tersedia.');
  }
}

/**
 * Pemindahan Anggota Lab secara atomik tanpa memindahkan jadwal/sesi praktikum.
 */
export async function transferLabMemberInFirestore(
  payload: TransferMemberPayload
): Promise<LabMemberDoc> {
  const { fromLabId, toLabId, userId, role } = payload;
  if (fromLabId === toLabId) {
    throw new Error('Lab tujuan tidak boleh sama dengan lab asal.');
  }

  const now = new Date().toISOString();
  const oldId = `${fromLabId}_${userId}`;
  const newId = `${toLabId}_${userId}`;
  const nextMember: LabMemberDoc = {
    id: newId,
    labId: toLabId,
    userId,
    role,
    assignedAt: now,
    isActive: true,
    removedAt: null,
  };

  const db = getFirestoreInstance();
  if (db) {
    await runTransaction(db, async (tx) => {
      const oldRef = doc(db, ASLAB_COLLECTIONS.LAB_MEMBERS, oldId);
      const newRef = doc(db, ASLAB_COLLECTIONS.LAB_MEMBERS, newId);
      const oldSnap = await tx.get(oldRef);
      const newSnap = await tx.get(newRef);
      if (!oldSnap.exists() || oldSnap.data()?.isActive === false) {
        throw new Error('Keanggotaan aktif pada lab asal tidak ditemukan.');
      }
      if (newSnap.exists() && newSnap.data()?.isActive !== false) {
        throw new Error('Anggota sudah terdaftar pada lab tujuan.');
      }
      tx.update(oldRef, { isActive: false, removedAt: now });
      tx.set(newRef, stripUndefined(nextMember), { merge: true });
    });
  } else if (Platform.OS === 'web') {
    await webRunTransaction(requireWebFirestore(), async (tx) => {
      const oldRef = webDoc(requireWebFirestore(), ASLAB_COLLECTIONS.LAB_MEMBERS, oldId);
      const newRef = webDoc(requireWebFirestore(), ASLAB_COLLECTIONS.LAB_MEMBERS, newId);
      const oldSnap = await tx.get(oldRef);
      const newSnap = await tx.get(newRef);
      if (!oldSnap.exists() || oldSnap.data()?.isActive === false) {
        throw new Error('Keanggotaan aktif pada lab asal tidak ditemukan.');
      }
      if (newSnap.exists() && newSnap.data()?.isActive !== false) {
        throw new Error('Anggota sudah terdaftar pada lab tujuan.');
      }
      tx.update(oldRef, { isActive: false, removedAt: now });
      tx.set(newRef, stripUndefined(nextMember), { merge: true });
    });
  } else {
    throw new Error('Firebase Firestore tidak tersedia.');
  }

  return nextMember;
}

/**
 * Mengubah role user antara 'praktikan' dan 'asprak' serta menonaktifkan
 * keanggotaan lab aktif yang masih memakai role lama.
 */
export async function updateUserRoleInFirestore(
  userId: string,
  nextRole: LabMemberDoc['role']
): Promise<void> {
  if (!userId) {
    throw new Error('Pengguna tidak valid.');
  }
  const db = getFirestoreInstance();
  const now = new Date().toISOString();

  if (db) {
    const activeMembersSnap = await getDocs(
      query(
        collection(db, ASLAB_COLLECTIONS.LAB_MEMBERS),
        where('userId', '==', userId),
        where('isActive', '==', true)
      )
    );
    const batch = writeBatch(db);
    batch.update(doc(db, ASLAB_COLLECTIONS.USERS, userId), {
      role: nextRole,
      updatedAt: now,
    });
    for (const memberDoc of activeMembersSnap.docs) {
      if (memberDoc.data()?.role !== nextRole) {
        batch.update(memberDoc.ref, { isActive: false, removedAt: now });
      }
    }
    await batch.commit();
  } else if (Platform.OS === 'web') {
    const webDb = requireWebFirestore();
    const activeMembersSnap = await webGetDocs(
      webQuery(
        webCollection(webDb, ASLAB_COLLECTIONS.LAB_MEMBERS),
        webWhere('userId', '==', userId),
        webWhere('isActive', '==', true)
      )
    );
    const batch = webWriteBatch(webDb);
    batch.update(webDoc(webDb, ASLAB_COLLECTIONS.USERS, userId), {
      role: nextRole,
      updatedAt: now,
    });
    for (const memberDoc of activeMembersSnap.docs) {
      if (memberDoc.data()?.role !== nextRole) {
        batch.update(memberDoc.ref, { isActive: false, removedAt: now });
      }
    }
    await batch.commit();
  } else {
    throw new Error('Firebase Firestore tidak tersedia.');
  }
}

// ============================================================
// SPRINT 4 DAY-1 SEED DATA (Kickoff Dataset — Section 5)
// ============================================================
