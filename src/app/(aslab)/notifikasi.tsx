import { Ionicons } from '@expo/vector-icons';
import { router, type Href } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import React, { useMemo, useState } from 'react';
import { Dimensions, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';

import { AslabHeader } from '@/components/aslab/aslab-header';
import { formatTimeAgo } from '@/features/aslab/aslab-dashboard-helpers';
import {
  useAslabNotifications,
  type AslabNotification,
  type AslabNotificationCategory,
} from '@/features/aslab/aslab-notifications';

const { width: SCREEN_WIDTH } = Dimensions.get('window');
const SCALE = Math.min(Math.max(SCREEN_WIDTH / 402, 0.85), 1.25);
// Skala ukuran layar
const s = (val: number) => Math.round(val * SCALE);

const COLOR_MAROON = '#64102A';
const COLOR_TEXT_DARK = '#1E293B';
const COLOR_TEXT_MUTED = '#64748B';

type FilterType = 'semua' | 'unread' | 'read';

const CATEGORY_STYLE: Record<
  AslabNotificationCategory,
  { icon: keyof typeof Ionicons.glyphMap; color: string; bg: string }
> = {
  sesi: { icon: 'flask-outline', color: COLOR_MAROON, bg: '#FDE8EC' },
  selesai: { icon: 'checkmark-done-outline', color: '#475569', bg: '#F1F5F9' },
  peringatan: { icon: 'warning-outline', color: '#B45309', bg: '#FEF3C7' },
  denda: { icon: 'alert-circle-outline', color: '#DC2626', bg: '#FEE2E2' },
  pembayaran: { icon: 'card-outline', color: '#16A34A', bg: '#EAF8EC' },
};

// Halaman notifikasi aslab
export default function AslabNotifikasiScreen() {
  const { notifications, unreadCount, markAsRead, markAllAsRead } = useAslabNotifications();
  const [filter, setFilter] = useState<FilterType>('semua');

  const filtered = useMemo(() => {
    if (filter === 'unread') return notifications.filter((n) => !n.isRead);
    if (filter === 'read') return notifications.filter((n) => n.isRead);
    return notifications;
  }, [notifications, filter]);

  // Kembali ke sebelumnya
  const goBack = () => {
    if (router.canGoBack()) router.back();
    else router.replace('/(aslab)' as Href);
  };

  // Buka notifikasi terpilih
  const handlePress = (item: AslabNotification) => {
    markAsRead(item.id);
    router.navigate(item.targetRoute as Href);
  };

  const filters: { key: FilterType; label: string }[] = [
    { key: 'semua', label: 'Semua' },
    { key: 'unread', label: `Belum Dibaca (${unreadCount})` },
    { key: 'read', label: 'Dibaca' },
  ];

  return (
    <View style={styles.screen}>
      <StatusBar style="light" />
      <AslabHeader
        variant="page"
        title="Notifikasi"
        onBack={goBack}
        rightIcon="checkmark-done-circle-outline"
        onRightPress={markAllAsRead}
      />

      <View style={styles.filterRow}>
        {filters.map((f) => {
          const active = filter === f.key;
          return (
            <TouchableOpacity
              key={f.key}
              style={[styles.filterPill, active && styles.filterPillActive]}
              onPress={() => setFilter(f.key)}
              activeOpacity={0.8}
            >
              <Text style={[styles.filterPillText, active && styles.filterPillTextActive]}>
                {f.label}
              </Text>
            </TouchableOpacity>
          );
        })}
      </View>

      <ScrollView contentContainerStyle={styles.scrollContent} showsVerticalScrollIndicator={false}>
        {filtered.length === 0 ? (
          <View style={styles.emptyContainer}>
            <Ionicons name="notifications-off-outline" size={48} color="#CBD5E1" />
            <Text style={styles.emptyTitle}>Tidak Ada Notifikasi</Text>
            <Text style={styles.emptySubtitle}>
              {filter === 'unread'
                ? 'Semua notifikasi telah Anda baca.'
                : 'Aktivitas sesi, denda, dan pembayaran di lab Anda akan muncul di sini.'}
            </Text>
          </View>
        ) : (
          <View style={styles.listContainer}>
            {filtered.map((item, index) => {
              const cat = CATEGORY_STYLE[item.category];
              return (
                <React.Fragment key={item.id}>
                  <TouchableOpacity
                    style={[styles.row, !item.isRead && styles.rowUnread]}
                    onPress={() => handlePress(item)}
                    activeOpacity={0.7}
                  >
                    <View style={[styles.iconAvatar, { backgroundColor: cat.bg }]}>
                      <Ionicons name={cat.icon} size={19} color={cat.color} />
                    </View>
                    <View style={styles.textCol}>
                      <Text style={styles.title} numberOfLines={1}>
                        {item.title}
                      </Text>
                      <Text style={styles.message} numberOfLines={2}>
                        {item.message}
                      </Text>
                      <Text style={styles.time}>{formatTimeAgo(item.timestamp)}</Text>
                    </View>
                    <View style={styles.indicatorCol}>
                      {!item.isRead ? <View style={styles.unreadDot} /> : null}
                    </View>
                  </TouchableOpacity>
                  {index < filtered.length - 1 ? <View style={styles.divider} /> : null}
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
    backgroundColor: '#FFFFFF',
  },
  filterRow: {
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
  },
  filterPillTextActive: {
    color: '#FFFFFF',
    fontWeight: '700',
  },
  scrollContent: {
    paddingHorizontal: s(16),
    paddingTop: s(8),
    paddingBottom: s(40),
  },
  listContainer: {
    backgroundColor: '#FFFFFF',
    borderRadius: s(16),
    padding: s(4),
    borderWidth: 1,
    borderColor: '#F1F5F9',
    shadowColor: '#64748B',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.05,
    shadowRadius: 8,
    elevation: 2,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    paddingVertical: s(12),
    paddingHorizontal: s(10),
    borderRadius: s(10),
  },
  rowUnread: {
    backgroundColor: '#FFFDFD',
  },
  divider: {
    height: 1,
    backgroundColor: '#F1F5F9',
    marginHorizontal: s(8),
  },
  iconAvatar: {
    width: s(38),
    height: s(38),
    borderRadius: s(19),
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: s(12),
    marginTop: s(2),
  },
  textCol: {
    flex: 1,
    paddingRight: s(6),
  },
  title: {
    fontSize: s(13.5),
    fontWeight: '700',
    color: COLOR_TEXT_DARK,
    marginBottom: s(2),
  },
  message: {
    fontSize: s(12),
    color: '#475569',
    lineHeight: s(17),
    marginBottom: s(4),
  },
  time: {
    fontSize: s(11),
    color: '#94A3B8',
    fontWeight: '500',
  },
  indicatorCol: {
    width: s(16),
    alignItems: 'center',
    paddingTop: s(6),
  },
  unreadDot: {
    width: s(8),
    height: s(8),
    borderRadius: s(4),
    backgroundColor: COLOR_MAROON,
  },
  emptyContainer: {
    borderRadius: s(16),
    padding: s(32),
    alignItems: 'center',
    marginTop: s(20),
    borderWidth: 1,
    borderColor: '#F1F5F9',
  },
  emptyTitle: {
    fontSize: s(15.5),
    fontWeight: '700',
    color: COLOR_TEXT_DARK,
    marginTop: s(12),
    marginBottom: s(4),
  },
  emptySubtitle: {
    fontSize: s(12.5),
    color: COLOR_TEXT_MUTED,
    textAlign: 'center',
    lineHeight: s(18),
  },
});
