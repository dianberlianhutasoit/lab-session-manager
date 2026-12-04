/**
 * Daftar notifikasi halaman /praktikan/notifikasi (keputusan K2 opsi b, docs/audit-v1.md):
 * - Denda & pembayaran: koleksi `notifications` yang ditulis server (fine_created,
 *   payment_success, payment_failed); status dibaca tersimpan di Firestore.
 * - Sesi dibuka & status izin: diturunkan dari data real-time (server belum menulis
 *   notifikasinya); status dibaca tersimpan di perangkat.
 *
 * Dipakai halaman notifikasi dan badge lonceng beranda agar jumlah belum dibaca sama.
 */
import { useCallback, useMemo } from 'react';

import { useAuth } from '@/context/auth-context';
import { useSessionContext } from '@/context/session-context';
import { useNotifications } from '@/features/notifications/useNotifications';
import type { NotificationDoc } from '@/features/notifications/types';
import type { LeaveCategory } from '@/types';
import { EMPTY_VALUE, getClassTitle, getMeetingLabel } from './session-display';
import { useDerivedNotificationReads } from './derived-notification-reads';

export type PraktikanNotificationCategory = 'sesi' | 'jadwal' | 'izin' | 'tagihan' | 'pembayaran';

export interface PraktikanNotificationItem {
  id: string;
  title: string;
  message: string;
  /** ISO timestamp untuk urutan & label waktu; kosong bila tidak diketahui. */
  timestamp: string;
  /** Label waktu cadangan bila timestamp kosong. */
  fallbackTime?: string;
  category: PraktikanNotificationCategory;
  isRead: boolean;
  targetRoute?: string;
  /** `server` = dokumen koleksi notifications; `derived` = turunan di aplikasi. */
  source: 'server' | 'derived';
}

const LEAVE_CATEGORY_LABEL: Record<LeaveCategory, string> = {
  SAKIT: 'Sakit',
  DISPENSASI: 'Dispensasi',
  IZIN_AKADEMIK: 'Izin Akademik',
  LAINNYA: 'Lainnya',
};

function leaveCategoryLabel(category: string | undefined) {
  return (category && LEAVE_CATEGORY_LABEL[category as LeaveCategory]) || 'Izin';
}

function formatRupiah(amount: unknown) {
  return typeof amount === 'number' && Number.isFinite(amount)
    ? `Rp${amount.toLocaleString('id-ID')}`
    : '';
}

export function usePraktikanNotifications() {
  const { profile } = useAuth();
  const { sessions, schedules, leaveRequests, fines } = useSessionContext();
  const serverNotifications = useNotifications();
  const profileId = profile?.id;
  const { readIds, markRead } = useDerivedNotificationReads(profileId);
  const isAsprak = profile?.role === 'asprak';
  const isPraktikan = profile?.role === 'praktikan';

  /** "Sistem Operasi A1 · Pertemuan 3" dari sessionId; kosong bila sesi tidak dimuat. */
  const describeSession = useCallback(
    (sessionId: unknown) => {
      if (typeof sessionId !== 'string' || !sessionId) return '';
      const session = sessions.find((item) => item.id === sessionId);
      if (!session) return '';
      const schedule = schedules.find((item) => item.id === session.scheduleId);
      const title = getClassTitle(schedule, '');
      const meeting = getMeetingLabel(schedule?.sessionNumber ?? session.sessionNumber, '');
      return [title, meeting].filter(Boolean).join(' · ');
    },
    [sessions, schedules]
  );

  const notifications = useMemo<PraktikanNotificationItem[]>(() => {
    const list: PraktikanNotificationItem[] = [];

    // 1. Sesi praktikum yang sedang dibuka (turunan)
    sessions
      .filter((session) => session.status === 'OPEN')
      .forEach((session) => {
        const id = `notif-sess-${session.id}`;
        const label = describeSession(session.id) || 'praktikum';
        list.push({
          id,
          title: 'Sesi praktikum dibuka',
          message: `Sesi ${label} sedang dibuka. Segera lakukan presensi.`,
          timestamp: session.openedAt ?? '',
          fallbackTime: 'Sedang berlangsung',
          category: 'sesi',
          isRead: readIds.has(id),
          targetRoute: isAsprak ? '/' : `/praktikan/${session.id}`,
          source: 'derived',
        });
      });

    // 2. Status pengajuan izin (turunan)
    if (isAsprak) {
      leaveRequests.forEach((leave) => {
        const id = `notif-leave-${leave.id}`;
        const isPending = leave.status === 'PENDING';
        const category = leaveCategoryLabel(leave.category);
        list.push({
          id,
          title: isPending ? 'Pengajuan izin baru' : 'Izin telah diproses',
          message: isPending
            ? `Pengajuan izin praktikan (${category}) menunggu keputusan Anda.`
            : `Pengajuan izin praktikan (${category}) telah ${leave.status === 'APPROVED' ? 'disetujui' : 'ditolak'}.`,
          timestamp: leave.reviewedAt || leave.submittedAt || '',
          category: 'izin',
          isRead: readIds.has(id),
          targetRoute: '/explore',
          source: 'derived',
        });
      });
    } else if (profileId) {
      leaveRequests
        .filter((leave) => leave.userId === profileId)
        .forEach((leave) => {
          const id = `notif-leave-${leave.id}`;
          const isApproved = leave.status === 'APPROVED';
          const isRejected = leave.status === 'REJECTED';
          const category = leaveCategoryLabel(leave.category);
          const sessionLabel = describeSession(leave.sessionId);
          const target = sessionLabel ? ` untuk ${sessionLabel}` : '';
          const note = (leave.reviewNote || leave.reviewerNote || '').trim();
          list.push({
            id,
            title: isApproved ? 'Izin disetujui' : isRejected ? 'Izin ditolak' : 'Pengajuan izin terkirim',
            message: isApproved
              ? `Pengajuan izin Anda (${category})${target} telah disetujui.`
              : isRejected
              ? `Pengajuan izin Anda (${category})${target} ditolak.${note ? ` Catatan: ${note}` : ''}`
              : `Pengajuan izin Anda (${category})${target} sedang ditinjau.`,
            timestamp: leave.reviewedAt || leave.submittedAt || '',
            category: 'izin',
            isRead: readIds.has(id),
            targetRoute: '/praktikan/riwayat',
            source: 'derived',
          });
        });
    }

    // 3. Denda & pembayaran dari koleksi notifications (server), khusus praktikan
    if (isPraktikan) {
      serverNotifications.notifications.forEach((doc: NotificationDoc) => {
        const data = doc.data ?? {};
        const fineId = typeof data.fineId === 'string' ? data.fineId : undefined;
        const fine = fineId ? fines.find((item) => item.id === fineId) : undefined;
        const sessionLabel = describeSession(data.sessionId ?? fine?.sessionId);
        const amount = formatRupiah(data.amount ?? fine?.amount);
        const amountText = amount ? ` sebesar ${amount}` : '';
        const target = sessionLabel ? ` untuk ${sessionLabel}` : '';

        let message = doc.body || EMPTY_VALUE;
        let category: PraktikanNotificationCategory = 'tagihan';
        if (doc.type === 'fine_created') {
          message = `Terdapat tagihan denda keterlambatan${amountText}${target}.`;
        } else if (doc.type === 'payment_success') {
          category = 'pembayaran';
          message = `Pembayaran denda${amountText}${target} telah berhasil dikonfirmasi.`;
        } else if (doc.type === 'payment_failed') {
          message = `Pembayaran denda${amountText}${target} gagal atau kedaluwarsa. Silakan coba bayar lagi.`;
        }

        list.push({
          id: `server-${doc.id}`,
          title: doc.title || 'Notifikasi',
          message,
          timestamp: doc.createdAt || '',
          category,
          isRead: doc.isRead === true,
          targetRoute: fineId
            ? `/praktikan/status-pembayaran?fineId=${encodeURIComponent(fineId)}`
            : '/praktikan/tagihan',
          source: 'server',
        });
      });
    }

    // Terbaru di atas; item tanpa timestamp (mis. sesi berlangsung tanpa openedAt) paling atas
    return list.sort((a, b) => {
      if (!a.timestamp || !b.timestamp) return a.timestamp ? 1 : b.timestamp ? -1 : 0;
      return b.timestamp.localeCompare(a.timestamp);
    });
  }, [
    sessions,
    leaveRequests,
    fines,
    serverNotifications.notifications,
    readIds,
    describeSession,
    isAsprak,
    isPraktikan,
    profileId,
  ]);

  const unreadCount = useMemo(
    () => notifications.filter((item) => !item.isRead).length,
    [notifications]
  );

  const { markAsRead: markServerRead, markAllAsRead: markAllServerRead } = serverNotifications;

  const markAsRead = useCallback(
    (item: PraktikanNotificationItem) => {
      if (item.isRead) return;
      if (item.source === 'server') void markServerRead(item.id.replace(/^server-/, ''));
      else markRead([item.id]);
    },
    [markRead, markServerRead]
  );

  const markAllAsRead = useCallback(() => {
    markRead(notifications.filter((item) => item.source === 'derived').map((item) => item.id));
    if (isPraktikan) void markAllServerRead();
  }, [notifications, markRead, markAllServerRead, isPraktikan]);

  return {
    notifications,
    unreadCount,
    markAsRead,
    markAllAsRead,
    refresh: serverNotifications.refresh,
    error: isPraktikan ? serverNotifications.error : null,
  };
}
