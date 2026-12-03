import { firestore as db } from '@/services/firebase';
import { COLLECTIONS } from "@/services/firestore-service";
import type {
  AttendanceDoc,
  FineDoc,
} from "@/types";
import {
  collection,
  onSnapshot,
  query,
  where,
  type Unsubscribe,
} from "@react-native-firebase/firestore";

/**
 * Listener real-time (`onSnapshot`) untuk daftar hadir Sprint 4 per sesi.
 */
export function subscribeToSprint4SessionAttendances(
  sessionId: string,
  onData: (items: AttendanceDoc[]) => void,
  onError?: (err: Error) => void
): Unsubscribe | null {
  if (!db || !sessionId) return null;

  const q = query(
    collection(db, COLLECTIONS.ATTENDANCES),
    where("sessionId", "==", sessionId)
  );

  return onSnapshot(
    q,
    (snapshot) => {
      const items: AttendanceDoc[] = [];
      snapshot.forEach((docSnap) => {
        items.push({ id: docSnap.id, ...docSnap.data() } as AttendanceDoc);
      });
      onData(items);
    },
    (error) => {
      console.warn(
        `[SessionSnapshotService] Error listening to attendances (${sessionId}):`,
        error
      );
      onError?.(error);
    }
  );
}

/**
 * Listener real-time (`onSnapshot`) untuk daftar tagihan denda (`fines`) per sesi.
 */
export function subscribeToSprint4SessionFines(
  sessionId: string,
  onData: (items: FineDoc[]) => void,
  onError?: (err: Error) => void
): Unsubscribe | null {
  if (!db || !sessionId) return null;

  const q = query(
    collection(db, COLLECTIONS.FINES),
    where("sessionId", "==", sessionId)
  );

  return onSnapshot(
    q,
    (snapshot) => {
      const items: FineDoc[] = [];
      snapshot.forEach((docSnap) => {
        items.push({ id: docSnap.id, ...docSnap.data() } as FineDoc);
      });
      onData(items);
    },
    (error) => {
      console.warn(
        `[SessionSnapshotService] Error listening to fines (${sessionId}):`,
        error
      );
      onError?.(error);
    }
  );
}
