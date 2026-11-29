import React, { useMemo, useState } from 'react';
import { Stack, useRouter, type Href } from 'expo-router';
import {
  Alert,
  Dimensions,
  Image,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { StatusBar } from 'expo-status-bar';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useSessionContext } from '@/context/session-context';
import { useAuth } from '@/context/auth-context';

const { width: SCREEN_WIDTH } = Dimensions.get('window');
const SCALE = Math.min(Math.max(SCREEN_WIDTH / 402, 0.85), 1.25);
const s = (val: number) => Math.round(val * SCALE);

// Color tokens matching existing brand system
const COLOR_BG = '#FFFFFF';
const COLOR_MAROON = '#64102A';
const COLOR_TEXT_DARK = '#1E293B';
const COLOR_TEXT_MUTED = '#64748B';

type FilterType = 'semua' | 'unread' | 'read';
type NotificationCategory = 'sesi' | 'jadwal' | 'izin' | 'tagihan' | 'pembayaran';

interface NotificationItem {
  id: string;
  title: string;
  message: string;
  time: string;
  category: NotificationCategory;
  isRead: boolean;
  targetRoute?: string;
}

function formatTimeAgo(dateStr?: string) {
  if (!dateStr) return 'Baru saja';
  try {
    const d = new Date(dateStr);
    const now = new Date();
    const diffMs = now.getTime() - d.getTime();
    if (diffMs < 0) return 'Baru saja';
    const diffMins = Math.floor(diffMs / (60 * 1000));
    if (diffMins < 1) return 'Baru saja';
    if (diffMins < 60) return `${diffMins} menit yang lalu`;
    const diffHours = Math.floor(diffMins / 60);
    if (diffHours < 24) return `${diffHours} jam yang lalu`;
    const diffDays = Math.floor(diffHours / 24);
    if (diffDays === 1) return 'Kemarin';
    if (diffDays < 7) return `${diffDays} hari yang lalu`;
    return d.toLocaleDateString('id-ID', { day: 'numeric', month: 'short' });
  } catch {
    return dateStr;
  }
}

export default function PraktikanNotifikasiScreen() {
  const router = useRouter();
  const safeAreaInsets = useSafeAreaInsets();
  const { sessions, schedules, leaveRequests, fines } = useSessionContext();
  const { profile } = useAuth();
  const [filter, setFilter] = useState<FilterType>('semua');
  const [readNotifIds, setReadNotifIds] = useState<Set<string>>(() => new Set());
  const [refreshing, setRefreshing] = useState(false);

  // Buat notifikasi aktual dari data database
  const notifications: NotificationItem[] = useMemo(() => {
    const list: NotificationItem[] = [];

    // 1. Sesi Praktikum yang sedang OPEN
    sessions
      .filter((s) => s.status === 'OPEN')
      .forEach((s) => {
        const sched = schedules.find((sc) => sc.id === s.scheduleId);
        const notifId = `notif-sess-${s.id}`;
        list.push({
          id: notifId,
          title: 'Sesi praktikum dibuka',
          message: `Pendaftaran sesi ${sched?.title || 'Praktikum'} kini sudah dibuka.`,
          time: s.openedAt ? formatTimeAgo(s.openedAt) : 'Sedang berlangsung',
          category: 'sesi',
          isRead: readNotifIds.has(notifId),
          targetRoute: profile?.role === 'asisten' ? '/' : `/praktikan/${s.id}`,
        });
      });

    // 2. Status Pengajuan Izin
    if (profile?.role === 'asisten') {
      // Untuk asisten: tampilkan pengajuan izin praktikan yang menunggu keputusan
      leaveRequests.forEach((l) => {
        const notifId = `notif-leave-${l.id}`;
        const isPending = l.status === 'PENDING';
        list.push({
          id: notifId,
          title: isPending ? 'Pengajuan izin baru' : 'Izin telah diproses',
          message: isPending
            ? `Pengajuan izin praktikan (${l.category}) menunggu keputusan Anda.`
            : `Pengajuan izin praktikan (${l.category}) telah berstatus ${l.status}.`,
          time: formatTimeAgo(l.reviewedAt || l.submittedAt),
          category: 'izin',
          isRead: readNotifIds.has(notifId),
          targetRoute: '/explore',
        });
      });
    } else if (profile?.id) {
      // Untuk praktikan: tampilkan status izin miliknya sendiri
      leaveRequests
        .filter((l) => l.userId === profile.id)
        .forEach((l) => {
          const notifId = `notif-leave-${l.id}`;
          const isApproved = l.status === 'APPROVED';
          const isRejected = l.status === 'REJECTED';
          list.push({
            id: notifId,
            title: isApproved
              ? 'Izin disetujui'
              : isRejected
              ? 'Izin ditolak'
              : 'Pengajuan izin terkirim',
            message: isApproved
              ? `Pengajuan izin Anda (${l.category}) telah disetujui.`
              : isRejected
              ? `Pengajuan izin Anda belum disetujui. ${l.reviewerNote || ''}`.trim()
              : `Pengajuan izin Anda untuk sesi praktikum sedang ditinjau.`,
            time: formatTimeAgo(l.reviewedAt || l.submittedAt),
            category: 'izin',
            isRead: readNotifIds.has(notifId),
            targetRoute: '/praktikan/riwayat',
          });
        });
    }

    // 3. Tagihan Denda (khusus Praktikan)
    if (profile?.id && profile.role === 'praktikan') {
      fines
        .filter((f) => !f.userId || f.userId === profile.id)
        .forEach((f) => {
          const notifId = `notif-fine-${f.id}`;
          const isPaid = f.status === 'LUNAS';
          list.push({
            id: notifId,
            title: isPaid ? 'Pembayaran berhasil' : 'Tagihan denda baru',
            message: isPaid
              ? `Pembayaran denda sebesar Rp${f.amount.toLocaleString('id-ID')} telah berhasil dikonfirmasi.`
              : `Terdapat tagihan denda sebesar Rp${f.amount.toLocaleString('id-ID')} untuk ${f.title}.`,
            time: f.paymentDate || 'Belum dibayar',
            category: isPaid ? 'pembayaran' : 'tagihan',
            isRead: readNotifIds.has(notifId),
            targetRoute: '/praktikan/tagihan',
          });
        });
    }

    return list;
  }, [sessions, schedules, leaveRequests, fines, profile, readNotifIds]);

  // Hitung jumlah notifikasi belum dibaca
  const unreadCount = useMemo(() => {
    return notifications.filter((n) => !n.isRead).length;
  }, [notifications]);

  // Filter notifikasi sesuai tab aktif
  const filteredNotifications = useMemo(() => {
    if (filter === 'unread') {
      return notifications.filter((n) => !n.isRead);
    }
    if (filter === 'read') {
      return notifications.filter((n) => n.isRead);
    }
    return notifications;
  }, [notifications, filter]);

  const onRefresh = () => {
    setRefreshing(true);
    setTimeout(() => {
      setRefreshing(false);
    }, 600);
  };

  // Tandai satu notifikasi sebagai telah dibaca & navigasi opsional
  const handleNotificationPress = (item: NotificationItem) => {
    if (!item.isRead) {
      setReadNotifIds((prev) => new Set([...prev, item.id]));
    }

    if (item.targetRoute) {
      router.push(item.targetRoute as Href);
    }
  };

  // Tandai semua notifikasi telah dibaca
  const handleMarkAllAsRead = () => {
    if (unreadCount === 0) {
      Alert.alert('Notifikasi', 'Semua notifikasi telah dibaca');
      return;
    }

    setReadNotifIds(new Set(notifications.map((n) => n.id)));
  };

  // Helper render ikon dan background berdasarkan kategori notifikasi
  const renderCategoryIcon = (category: NotificationCategory) => {
    switch (category) {
      case 'sesi':
        return (
          <View style={[styles.iconAvatar, styles.iconAvatarMaroon]}>
            <Ionicons name="flask-outline" size={19} color={COLOR_MAROON} />
          </View>
        );
      case 'jadwal':
        return (
          <View style={[styles.iconAvatar, styles.iconAvatarMaroon]}>
            <Ionicons name="calendar-outline" size={19} color={COLOR_MAROON} />
          </View>
        );
      case 'izin':
        return (
          <View style={[styles.iconAvatar, styles.iconAvatarGreen]}>
            <Ionicons name="checkmark-circle-outline" size={20} color="#16A34A" />
          </View>
        );
      case 'tagihan':
        return (
          <View style={[styles.iconAvatar, styles.iconAvatarRed]}>
            <Ionicons name="alert-circle-outline" size={20} color="#DC2626" />
          </View>
        );
      case 'pembayaran':
        return (
          <View style={[styles.iconAvatar, styles.iconAvatarGreen]}>
            <Ionicons name="card-outline" size={19} color="#16A34A" />
          </View>
        );
    }
  };

  return (
    <View style={styles.screen}>
      <StatusBar style="light" />
      <Stack.Screen options={{ headerShown: false }} />

      {/* ================= 1. HEADER BATIK DENGAN TOMBOL BACK & ACTION ================= */}
      <View
        style={[
          styles.headerBackground,
          { paddingTop: Math.max(safeAreaInsets.top, s(20)) + s(10) },
        ]}
      >
        <Image
          source={require('@/assets/images/bg_batik.png')}
          style={StyleSheet.absoluteFill}
          resizeMode="cover"
        />

        <View style={styles.headerContentRow}>
          <TouchableOpacity
            style={styles.backButton}
            onPress={() => {
              if (router.canGoBack()) {
                router.back();
              } else {
                router.replace((profile?.role === 'asisten' ? '/' : '/praktikan') as Href);
              }
            }}
            activeOpacity={0.7}
            hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}
          >
            <Ionicons name="arrow-back" size={24} color="#FFFFFF" />
          </TouchableOpacity>

          <Text style={styles.headerTitle}>Notifikasi</Text>

          <TouchableOpacity
            style={styles.rightActionButton}
            onPress={handleMarkAllAsRead}
            activeOpacity={0.7}
            hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}
          >
            <Ionicons name="checkmark-done-circle-outline" size={24} color="#FFFFFF" />
          </TouchableOpacity>
        </View>
      </View>

      {/* ================= 2. FILTER PILLS (SEMUA, BELUM DIBACA, DIBACA) ================= */}
      <View style={styles.filterPillsRow}>
        <TouchableOpacity
          style={[
            styles.filterPill,
            filter === 'semua' && styles.filterPillActive,
          ]}
          onPress={() => setFilter('semua')}
          activeOpacity={0.8}
        >
          <Text
            style={[
              styles.filterPillText,
              filter === 'semua' && styles.filterPillTextActive,
            ]}
          >
            Semua
          </Text>
        </TouchableOpacity>

        <TouchableOpacity
          style={[
            styles.filterPill,
            filter === 'unread' && styles.filterPillActive,
          ]}
          onPress={() => setFilter('unread')}
          activeOpacity={0.8}
        >
          <Text
            style={[
              styles.filterPillText,
              filter === 'unread' && styles.filterPillTextActive,
            ]}
          >
            {`Belum Dibaca (${unreadCount})`}
          </Text>
        </TouchableOpacity>

        <TouchableOpacity
          style={[
            styles.filterPill,
            filter === 'read' && styles.filterPillActive,
          ]}
          onPress={() => setFilter('read')}
          activeOpacity={0.8}
        >
          <Text
            style={[
              styles.filterPillText,
              filter === 'read' && styles.filterPillTextActive,
            ]}
          >
            Dibaca
          </Text>
        </TouchableOpacity>
      </View>

      {/* ================= 3. KONTEN DAFTAR NOTIFIKASI ================= */}
      <ScrollView
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={onRefresh}
            tintColor={COLOR_MAROON}
          />
        }
      >
        {filteredNotifications.length === 0 ? (
          <View style={styles.emptyContainer}>
            <Ionicons name="notifications-off-outline" size={48} color="#CBD5E1" />
            <Text style={styles.emptyTitle}>Tidak Ada Notifikasi</Text>
            <Text style={styles.emptySubtitle}>
              {filter === 'unread'
                ? 'Semua notifikasi penting telah Anda baca'
                : 'Belum ada riwayat pemberitahuan praktikum saat ini'}
            </Text>
          </View>
        ) : (
          <View style={styles.groupedListContainer}>
            {filteredNotifications.map((item, index) => {
              const isLast = index === filteredNotifications.length - 1;

              return (
                <React.Fragment key={item.id}>
                  <TouchableOpacity
                    style={[
                      styles.notificationRow,
                      !item.isRead && styles.notificationRowUnread,
                    ]}
                    onPress={() => handleNotificationPress(item)}
                    activeOpacity={0.7}
                  >
                    {/* Icon Avatar */}
                    {renderCategoryIcon(item.category)}

                    {/* Konten Notifikasi */}
                    <View style={styles.textContentCol}>
                      <Text style={styles.notifTitle} numberOfLines={1}>
                        {item.title}
                      </Text>
                      <Text style={styles.notifMessage} numberOfLines={2}>
                        {item.message}
                      </Text>
                      <Text style={styles.notifTime}>
                        {item.time}
                      </Text>
                    </View>

                    {/* Unread Indicator Dot */}
                    <View style={styles.indicatorCol}>
                      {!item.isRead && <View style={styles.unreadDot} />}
                    </View>
                  </TouchableOpacity>

                  {/* Garis Pemisah Antar Daftar (Tanpa Border) */}
                  {!isLast && <View style={styles.listDivider} />}
                </React.Fragment>
              );
            })}
          </View>
        )}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: COLOR_BG,
  },

  /* ================= HEADER ================= */
  headerBackground: {
    width: '100%',
    backgroundColor: COLOR_MAROON,
    paddingHorizontal: s(16),
    paddingBottom: s(18),
    position: 'relative',
    overflow: 'hidden',
  },
  headerContentRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  backButton: {
    padding: s(6),
    borderRadius: s(12),
  },
  headerTitle: {
    fontSize: s(17),
    fontWeight: '700',
    color: '#FFFFFF',
    textAlign: 'center',
    includeFontPadding: false,
  },
  rightActionButton: {
    padding: s(6),
    borderRadius: s(12),
  },

  /* ================= FILTER PILLS ================= */
  filterPillsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: s(16),
    paddingTop: s(14),
    paddingBottom: s(8),
    gap: s(8),
  },
  filterPill: {
    paddingVertical: s(7),
    paddingHorizontal: s(14),
    borderRadius: s(20),
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
    borderColor: '#E2E8F0',
  },
  filterPillActive: {
    backgroundColor: COLOR_MAROON,
    borderColor: COLOR_MAROON,
  },
  filterPillText: {
    fontSize: s(12.5),
    fontWeight: '600',
    color: COLOR_TEXT_MUTED,
    includeFontPadding: false,
  },
  filterPillTextActive: {
    color: '#FFFFFF',
    fontWeight: '700',
  },

  /* ================= SCROLL & LIST ================= */
  scrollContent: {
    paddingHorizontal: s(16),
    paddingTop: s(8),
    paddingBottom: s(40),
  },
  groupedListContainer: {
    backgroundColor: '#FFFFFF',
    borderRadius: s(16),
    paddingVertical: s(4),
    paddingHorizontal: s(4),
    borderWidth: 1,
    borderColor: '#F1F5F9',
    shadowColor: '#64748B',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.05,
    shadowRadius: 8,
    elevation: 2,
  },
  notificationRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    paddingVertical: s(12),
    paddingHorizontal: s(10),
    borderRadius: s(10),
  },
  notificationRowUnread: {
    backgroundColor: '#FFFDFD',
  },
  listDivider: {
    height: 1,
    backgroundColor: '#F1F5F9',
    marginHorizontal: s(8),
  },

  /* ================= AVATAR ICONS ================= */
  iconAvatar: {
    width: s(38),
    height: s(38),
    borderRadius: s(19),
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: s(12),
    marginTop: s(2),
  },
  iconAvatarMaroon: {
    backgroundColor: '#FDE8EC',
  },
  iconAvatarGreen: {
    backgroundColor: '#EAF8EC',
  },
  iconAvatarRed: {
    backgroundColor: '#FEE2E2',
  },

  /* ================= TEXT CONTENT ================= */
  textContentCol: {
    flex: 1,
    paddingRight: s(6),
  },
  notifTitle: {
    fontSize: s(13.5),
    fontWeight: '700',
    color: COLOR_TEXT_DARK,
    marginBottom: s(2),
    includeFontPadding: false,
  },
  notifMessage: {
    fontSize: s(12),
    color: '#475569',
    lineHeight: s(17),
    marginBottom: s(4),
    includeFontPadding: false,
  },
  notifTime: {
    fontSize: s(11),
    color: '#94A3B8',
    fontWeight: '500',
    includeFontPadding: false,
  },

  /* ================= UNREAD INDICATOR ================= */
  indicatorCol: {
    width: s(16),
    alignItems: 'center',
    justifyContent: 'flex-start',
    paddingTop: s(6),
  },
  unreadDot: {
    width: s(8),
    height: s(8),
    borderRadius: s(4),
    backgroundColor: COLOR_MAROON,
  },

  /* ================= EMPTY STATE ================= */
  emptyContainer: {
    backgroundColor: '#FFFFFF',
    borderRadius: s(16),
    padding: s(32),
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: s(20),
    borderWidth: 1,
    borderColor: '#F1F5F9',
    shadowColor: '#64748B',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.05,
    shadowRadius: 8,
    elevation: 2,
  },
  emptyTitle: {
    fontSize: s(15.5),
    fontWeight: '700',
    color: COLOR_TEXT_DARK,
    marginTop: s(12),
    marginBottom: s(4),
    includeFontPadding: false,
  },
  emptySubtitle: {
    fontSize: s(12.5),
    color: COLOR_TEXT_MUTED,
    textAlign: 'center',
    lineHeight: s(18),
    includeFontPadding: false,
  },
});
