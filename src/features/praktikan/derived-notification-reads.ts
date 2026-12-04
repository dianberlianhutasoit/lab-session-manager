/**
 * Status "sudah dibaca" untuk notifikasi turunan (sesi dibuka, status izin) yang
 * tidak punya dokumen di koleksi `notifications` (keputusan K2 opsi b, docs/audit-v1.md).
 *
 * Disimpan di perangkat per pengguna (file JSON di direktori dokumen aplikasi; localStorage di web)
 * agar tidak hilang saat aplikasi ditutup. Memakai store tingkat modul supaya badge lonceng
 * di beranda dan halaman notifikasi selalu sinkron.
 */
import { useCallback, useEffect, useSyncExternalStore } from 'react';
import { Platform } from 'react-native';
import { File, Paths } from 'expo-file-system';

/** Batas jumlah id yang disimpan agar file tidak tumbuh tanpa batas. */
const MAX_STORED_IDS = 500;
const EMPTY_SET: ReadonlySet<string> = new Set();

let currentUserId: string | null = null;
let readIds: ReadonlySet<string> = EMPTY_SET;
const listeners = new Set<() => void>();

function emit() {
  listeners.forEach((listener) => listener());
}

function storageKey(userId: string) {
  return `labora-notif-read-${userId.replace(/[^a-zA-Z0-9_-]/g, '_')}`;
}

function loadIds(userId: string): string[] {
  try {
    if (Platform.OS === 'web') {
      const raw = globalThis.localStorage?.getItem(storageKey(userId));
      return raw ? (JSON.parse(raw) as string[]) : [];
    }
    const file = new File(Paths.document, `${storageKey(userId)}.json`);
    if (!file.exists) return [];
    const parsed = JSON.parse(file.textSync());
    return Array.isArray(parsed) ? parsed.filter((id): id is string => typeof id === 'string') : [];
  } catch (error) {
    console.warn('[NotifRead] Gagal membaca status dibaca:', error);
    return [];
  }
}

function persistIds(userId: string, ids: ReadonlySet<string>) {
  const payload = JSON.stringify([...ids].slice(-MAX_STORED_IDS));
  try {
    if (Platform.OS === 'web') {
      globalThis.localStorage?.setItem(storageKey(userId), payload);
      return;
    }
    const file = new File(Paths.document, `${storageKey(userId)}.json`);
    void file.write(payload).catch((error: unknown) => {
      console.warn('[NotifRead] Gagal menyimpan status dibaca:', error);
    });
  } catch (error) {
    console.warn('[NotifRead] Gagal menyimpan status dibaca:', error);
  }
}

function ensureLoaded(userId: string | null | undefined) {
  const next = userId ?? null;
  if (next === currentUserId) return;
  currentUserId = next;
  readIds = next ? new Set(loadIds(next)) : EMPTY_SET;
  emit();
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function getSnapshot() {
  return readIds;
}

/** Id notifikasi turunan yang sudah dibaca oleh `userId`, plus fungsi untuk menandainya. */
export function useDerivedNotificationReads(userId: string | null | undefined) {
  useEffect(() => {
    ensureLoaded(userId);
  }, [userId]);

  const snapshot = useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
  const ids = userId && currentUserId === userId ? snapshot : EMPTY_SET;

  const markRead = useCallback(
    (notificationIds: readonly string[]) => {
      if (!userId) return;
      ensureLoaded(userId);
      const missing = notificationIds.filter((id) => !readIds.has(id));
      if (missing.length === 0) return;
      const next = new Set(readIds);
      missing.forEach((id) => next.add(id));
      readIds = next;
      persistIds(userId, next);
      emit();
    },
    [userId]
  );

  return { readIds: ids, markRead };
}
