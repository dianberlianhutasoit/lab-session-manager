import React, { createContext, useCallback, useContext, useMemo, useState } from 'react';

import { useAslab } from './aslab-context';
import { formatRupiah, normalizeFineStatus } from './aslab-dashboard-helpers';
import { useNow } from './use-now';

const RECENT_WINDOW_MS = 7 * 24 * 60 * 60 * 1000;
const UNASSIGNED_LOOKAHEAD_MS = 3 * 24 * 60 * 60 * 1000;

export type AslabNotificationCategory = 'sesi' | 'selesai' | 'denda' | 'pembayaran' | 'peringatan';

export interface AslabNotification {
  id: string;
  category: AslabNotificationCategory;
  title: string;
  message: string;
  timestamp: string;
  isRead: boolean;
  /** Rute tujuan saat notifikasi ditekan (selalu di dalam grup (aslab)). */
  targetRoute: '/(aslab)' | '/(aslab)/keuangan' | `/(aslab)/kelas/${string}`;
}

interface AslabNotificationsValue {
  notifications: AslabNotification[];
  unreadCount: number;
  markAsRead: (id: string) => void;
  markAllAsRead: () => void;
}

const AslabNotificationsContext = createContext<AslabNotificationsValue | undefined>(undefined);

function isRecent(iso: string | undefined, now: number): boolean {
  if (!iso) return false;
  const t = new Date(iso).getTime();
  return !Number.isNaN(t) && now - t <= RECENT_WINDOW_MS && t <= now + 60 * 1000;
}

/**
 * Notifikasi Aslab diturunkan dari data real-time lab milik Aslab
 * (sesi, denda, pembayaran). Status "sudah dibaca" disimpan di memori
 * selama aplikasi berjalan, mengikuti pola notifikasi praktikan/asprak.
 */
export function AslabNotificationsProvider({ children }: { children: React.ReactNode }) {
  const { sessions, labs, courses, users, fines } = useAslab();
  const [readIds, setReadIds] = useState<Set<string>>(() => new Set());
  const now = useNow();

  const baseNotifications = useMemo(() => {
    const labMap = new Map(labs.map((l) => [l.id, l]));
    const courseMap = new Map(courses.map((c) => [c.id, c]));
    const userMap = new Map(users.map((u) => [u.id, u]));
    const list: Omit<AslabNotification, 'isRead'>[] = [];

    const describeSession = (labId: string, courseId: string, title: string) => {
      const courseName = courseMap.get(courseId)?.name;
      const labName = labMap.get(labId)?.name ?? 'Laboratorium';
      return `${courseName ?? title} – ${labName}`;
    };

    for (const session of sessions) {
      const label = describeSession(session.labId, session.courseId, session.title);

      if (session.status === 'OPEN') {
        list.push({
          id: `sess-open-${session.id}`,
          category: 'sesi',
          title: 'Sesi praktikum dibuka',
          message: `${label} sedang berlangsung.`,
          timestamp: session.openedAt ?? session.startAt,
          targetRoute: '/(aslab)',
        });
      } else if (session.status === 'CLOSED' && isRecent(session.closedAt, now)) {
        list.push({
          id: `sess-closed-${session.id}`,
          category: 'selesai',
          title: 'Sesi praktikum selesai',
          message: `${label} telah ditutup oleh asprak.`,
          timestamp: session.closedAt as string,
          targetRoute: '/(aslab)',
        });
      } else if (session.status === 'SCHEDULED' && !session.asprakId) {
        const startMs = new Date(session.startAt).getTime();
        if (!Number.isNaN(startMs) && startMs >= now && startMs - now <= UNASSIGNED_LOOKAHEAD_MS) {
          list.push({
            id: `sess-unassigned-${session.id}`,
            category: 'peringatan',
            title: 'Sesi belum memiliki asprak',
            message: `${label} belum ditugaskan ke asisten praktikum.`,
            timestamp: session.startAt,
            // Buka Detail Kelas agar asprak bisa langsung ditambahkan lewat Kelola Anggota
            targetRoute: `/(aslab)/kelas/${encodeURIComponent(session.labId)}`,
          });
        }
      }
    }

    for (const fine of fines) {
      const studentName = userMap.get(fine.studentId)?.name ?? 'Praktikan';
      const status = normalizeFineStatus(fine.status);

      if (status === 'paid' && isRecent(fine.paidAt, now)) {
        list.push({
          id: `fine-paid-${fine.id}`,
          category: 'pembayaran',
          title: 'Denda telah dibayar',
          message: `${studentName} melunasi denda ${formatRupiah(fine.amount)}.`,
          timestamp: fine.paidAt as string,
          targetRoute: '/(aslab)/keuangan',
        });
      } else if (status === 'unpaid' && isRecent(fine.createdAt, now)) {
        list.push({
          id: `fine-new-${fine.id}`,
          category: 'denda',
          title: 'Denda baru diterbitkan',
          message: `${studentName} dikenai denda ${formatRupiah(fine.amount)}${fine.reason ? ` (${fine.reason})` : ''}.`,
          timestamp: fine.createdAt,
          targetRoute: '/(aslab)/keuangan',
        });
      }
    }

    return list
      .sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime())
      .slice(0, 60);
  }, [sessions, labs, courses, users, fines, now]);

  const notifications = useMemo(
    () => baseNotifications.map((n) => ({ ...n, isRead: readIds.has(n.id) })),
    [baseNotifications, readIds]
  );

  const unreadCount = useMemo(() => notifications.filter((n) => !n.isRead).length, [notifications]);

  const markAsRead = useCallback((id: string) => {
    setReadIds((prev) => {
      if (prev.has(id)) return prev;
      const next = new Set(prev);
      next.add(id);
      return next;
    });
  }, []);

  const markAllAsRead = useCallback(() => {
    setReadIds((prev) => {
      const next = new Set(prev);
      baseNotifications.forEach((n) => next.add(n.id));
      return next;
    });
  }, [baseNotifications]);

  const value = useMemo(
    () => ({ notifications, unreadCount, markAsRead, markAllAsRead }),
    [notifications, unreadCount, markAsRead, markAllAsRead]
  );

  return (
    <AslabNotificationsContext.Provider value={value}>{children}</AslabNotificationsContext.Provider>
  );
}

export function useAslabNotifications(): AslabNotificationsValue {
  const ctx = useContext(AslabNotificationsContext);
  if (!ctx) {
    throw new Error('useAslabNotifications harus dipakai di dalam AslabNotificationsProvider');
  }
  return ctx;
}
