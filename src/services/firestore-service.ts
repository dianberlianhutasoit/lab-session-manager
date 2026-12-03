import { db } from "@/config/firebase";
import type {
  Lab,
  LeaveRequest,
} from "@/types";
import {
  collection,
  deleteDoc,
  doc,
  onSnapshot,
  query,
  setDoc,
  updateDoc,
  where,
  type Unsubscribe,
} from "firebase/firestore";

export const COLLECTIONS = {
  SESSIONS: "sessions",
  STATUS_LOGS: "session_status_logs",
  ATTENDANCES: "attendances",
  LEAVE_REQUESTS: "leave_requests",
  USERS: "users",
  LABS: "labs",
  ROOMS: "rooms",
  COURSES: "courses",
  LAB_MEMBERS: "labMembers",
  FINES: "fines",
  NOTIFICATIONS: "notifications",
} as const;

/**
 * Menghapus properti bernilai undefined agar aman dikirim ke Firestore
 */
export function stripUndefined<T extends Record<string, any>>(
  obj: T,
): Record<string, any> {
  const cleaned: Record<string, any> = {};
  for (const [key, value] of Object.entries(obj)) {
    if (value !== undefined) {
      cleaned[key] = value;
    }
  }
  return cleaned;
}

/**
 * Berlangganan perubahan koleksi secara real-time dari Firestore (onSnapshot)
 */
export function subscribeToCollection<T>(
  collectionName: string,
  onData: (items: T[]) => void,
  onError?: (err: Error) => void,
  filter?: { field: string; value: string },
): Unsubscribe | null {
  if (!db) return null;

  const colRef = collection(db, collectionName);
  const source = filter
    ? query(colRef, where(filter.field, "==", filter.value))
    : colRef;
  return onSnapshot(
    source,
    (snapshot) => {
      const items: T[] = [];
      snapshot.forEach((docSnap) => {
        items.push({ id: docSnap.id, ...docSnap.data() } as T);
      });
      onData(items);
    },
    (error) => {
      console.warn(`[Firestore] Error listening to ${collectionName}:`, error);
      onError?.(error);
    },
  );
}

/**
 * SRS-09: Real-time listener presensi spesifik sesi menggunakan query + onSnapshot
 */
export async function firestoreSubmitLeaveRequest(
  request: LeaveRequest,
): Promise<void> {
  if (!db) return;
  await setDoc(
    doc(db, COLLECTIONS.LEAVE_REQUESTS, request.id),
    stripUndefined(request),
  );
}

/**
 * SRS-10: Simpan keputusan peninjauan izin praktikan (APPROVED / REJECTED) di Firestore
 */
export async function firestoreCreateLab(lab: Lab): Promise<void> {
  if (!db) return;
  const now = new Date().toISOString();
  await setDoc(
    doc(db, COLLECTIONS.LABS, lab.id),
    stripUndefined({
      ...lab,
      createdAt: lab.createdAt || now,
      updatedAt: now,
    }),
  );
}

/**
 * SRS-07 Sprint 3: Perbarui data laboratorium di Firestore (collection: labs)
 */
export async function firestoreUpdateLab(
  labId: string,
  updates: Partial<Lab>,
): Promise<void> {
  if (!db) return;
  const now = new Date().toISOString();
  await updateDoc(
    doc(db, COLLECTIONS.LABS, labId),
    stripUndefined({
      ...updates,
      updatedAt: now,
    }),
  );
}

/**
 * SRS-07 Sprint 3: Hapus laboratorium dari Firestore (collection: labs)
 */
export async function firestoreDeleteLab(labId: string): Promise<void> {
  if (!db) return;
  await deleteDoc(doc(db, COLLECTIONS.LABS, labId));
}

/**
 * Update status pembayaran denda di Firestore (collection: fines)
 */
export async function firestorePayFine(
  fineId: string,
  paymentMethod: string = "QRIS Laboratorium",
): Promise<void> {
  if (!db) return;
  const today = new Date().toLocaleDateString("id-ID", {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
  await updateDoc(
    doc(db, COLLECTIONS.FINES, fineId),
    stripUndefined({
      status: "LUNAS",
      paymentDate: today,
      paymentMethod,
      updatedAt: new Date().toISOString(),
    }),
  );
}
