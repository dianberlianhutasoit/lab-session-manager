import { Ionicons } from '@expo/vector-icons';
import { router, type Href } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import React, { useMemo, useState } from 'react';
import {
  Dimensions,
  NativeScrollEvent,
  NativeSyntheticEvent,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';

import { AslabHeader } from '@/components/aslab/aslab-header';
import { SessionDetailModal } from '@/components/asisten/session-detail-modal';
import { useAuth } from '@/context/auth-context';
import { useSessionContext, type SessionWithDetails } from '@/context/session-context';
import { useAslab } from '@/features/aslab/aslab-context';
import {
  computeSessionAttendanceMetrics,
  formatClassName,
  formatRupiah,
  formatScheduleTime,
  getSessionLabHref,
  summarizeFines,
} from '@/features/aslab/aslab-dashboard-helpers';
import { useAslabNotifications } from '@/features/aslab/aslab-notifications';
import { useNow } from '@/features/aslab/use-now';
import { findSessionRoom, getMeetingLabel, getPlaceLabel } from '@/features/praktikan/session-display';
import { formatClassTitle } from '@/utils/class-title';
import { pickCourseIcon } from '@/utils/course-icon';

const { width: SCREEN_WIDTH } = Dimensions.get('window');
const SCALE = Math.min(Math.max(SCREEN_WIDTH / 402, 0.85), 1.25);
const s = (val: number) => Math.round(val * SCALE);

// Token warna mengikuti beranda Asisten Praktikum
const COLOR_BG = '#FFFFFF';
const COLOR_MAROON = '#64102A';
const COLOR_TEXT_DARK = '#1E293B';
const COLOR_TEXT_MUTED = '#64748B';

const CARD_GAP = s(12);
const CARD_WIDTH = SCREEN_WIDTH - s(32);
const MAX_UPCOMING_ITEMS = 3;

function toLocalDateStr(ms: number): string {
  const d = new Date(ms);
  const pad = (n: number) => n.toString().padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export default function AslabHomeScreen() {
  const { profile } = useAuth();
  const { users, labs, rooms, attendance, getSessionsWithDetails, getSessionStatusLogs } =
    useSessionContext();
  const { fines, labs: aslabClasses } = useAslab();
  const activeClassIds = useMemo(
    () => new Set(aslabClasses.filter((l) => l.isActive !== false).map((l) => l.id)),
    [aslabClasses]
  );
  const { unreadCount } = useAslabNotifications();
  const now = useNow();

  const [refreshing, setRefreshing] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);
  const [detailSession, setDetailSession] = useState<SessionWithDetails | null>(null);

  // Data sesi memakai sumber yang sama dengan beranda asprak (session-context)
  const allSessions = useMemo(() => getSessionsWithDetails(), [getSessionsWithDetails]);

  const activeSessions = useMemo(
    () => allSessions.filter((sess) => sess.status === 'OPEN'),
    [allSessions]
  );

  const totalStudents = useMemo(() => {
    const praktikanUsers = users.filter((u) => u.role === 'praktikan');
    return praktikanUsers.length > 0 ? praktikanUsers.length : 30;
  }, [users]);

  const metricsBySession = useMemo(() => {
    const map = new Map<string, ReturnType<typeof computeSessionAttendanceMetrics>>();
    for (const sess of activeSessions) {
      map.set(
        sess.id,
        computeSessionAttendanceMetrics(sess.id, attendance, totalStudents)
      );
    }
    return map;
  }, [activeSessions, attendance, totalStudents]);

  // Sesi berikutnya: belum dibuka, belum selesai, mulai hari ini atau setelahnya
  const upcomingSessions = useMemo(() => {
    const todayStr = toLocalDateStr(now);
    return allSessions
      .filter(
        (sess) =>
          sess.status !== 'OPEN' &&
          !sess.closedAt &&
          Boolean(sess.schedule?.date) &&
          (sess.schedule?.date ?? '') >= todayStr
      )
      .sort((a, b) => {
        const aKey = `${a.schedule?.date ?? ''} ${a.schedule?.startTime ?? ''}`;
        const bKey = `${b.schedule?.date ?? ''} ${b.schedule?.startTime ?? ''}`;
        return aKey.localeCompare(bKey);
      });
  }, [allSessions, now]);

  // Ringkasan keuangan keseluruhan (tanpa filter rentang waktu)
  const finance = useMemo(() => summarizeFines(fines), [fines]);

  const onRefresh = () => {
    // Data tersinkron real-time; refresh hanya memberi umpan balik visual.
    setRefreshing(true);
    setTimeout(() => setRefreshing(false), 600);
  };

  // Lihat Detail → Detail Kelas dari sesi tersebut (atau Jadwal Lab bila kelas tidak dikenal).
  const openSessionLab = (sess: SessionWithDetails) => {
    router.push(getSessionLabHref(sess, labs, activeClassIds) as Href);
  };

  const onActiveScroll = (e: NativeSyntheticEvent<NativeScrollEvent>) => {
    const index = Math.round(e.nativeEvent.contentOffset.x / (CARD_WIDTH + CARD_GAP));
    if (index !== activeIndex) setActiveIndex(index);
  };

  return (
    <View style={styles.screen}>
      <StatusBar style="light" />

      <ScrollView
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={COLOR_MAROON} />
        }
      >
        {/* ================= 1. HEADER (GAYA ASPRAK) ================= */}
        <AslabHeader
          variant="greeting"
          title={`Halo, ${profile?.name ?? 'Aslab'}!`}
          subtitle="Asisten Laboratorium - Informatika"
          hasUnread={unreadCount > 0}
          onNotificationPress={() => router.push('/(aslab)/notifikasi' as Href)}
        />

        {/* ================= 2. SESI AKTIF (DESAIN SAMA DENGAN ASPRAK) ================= */}
        {activeSessions.length === 0 ? (
          <View style={styles.emptyActiveCard}>
            <View style={styles.emptyActiveIcon}>
              <Ionicons name="pulse-outline" size={22} color={COLOR_MAROON} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.emptyActiveTitle}>Tidak ada sesi berlangsung</Text>
              <Text style={styles.emptyActiveSub}>
                Kehadiran praktikan akan terpantau di sini saat asprak membuka sesi.
              </Text>
            </View>
          </View>
        ) : (
          <>
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              snapToInterval={CARD_WIDTH + CARD_GAP}
              decelerationRate="fast"
              contentContainerStyle={styles.activeTrack}
              onMomentumScrollEnd={onActiveScroll}
              scrollEnabled={activeSessions.length > 1}
            >
              {activeSessions.map((sess) => {
                const m = metricsBySession.get(sess.id);
                if (!m) return null;
                return (
                  <View key={sess.id} style={[styles.activeSessionCard, { width: CARD_WIDTH }]}>
                    <View style={styles.activeCardHeaderRow}>
                      <Text style={styles.meetingNumberText}>
                        {getMeetingLabel(sess.schedule?.sessionNumber, 'Pertemuan -').toUpperCase()}
                      </Text>
                      <View style={styles.statusBadgePill}>
                        <View style={styles.statusDot} />
                        <Text style={styles.statusBadgeText}>Berlangsung</Text>
                      </View>
                    </View>

                    <Text style={styles.courseTitleText} numberOfLines={2}>
                      {sess.schedule?.courseName?.trim() || 'Praktikum'}
                    </Text>
                    <Text style={styles.classNameText}>
                      {formatClassName(sess.schedule?.className)}
                    </Text>

                    <View style={styles.locationTimeCol}>
                      <View style={styles.metaRow}>
                        <Ionicons name="location-outline" size={15} color="#FFFFFF" />
                        <Text style={styles.metaText}>
                          {getPlaceLabel(findSessionRoom(sess, rooms), sess.schedule, '-')}
                        </Text>
                      </View>
                      <View style={styles.metaRow}>
                        <Ionicons name="time-outline" size={15} color="#FFFFFF" />
                        <Text style={styles.metaText}>
                          {sess.schedule?.startTime || '--:--'} – {sess.schedule?.endTime || '--:--'} WIB
                        </Text>
                      </View>
                    </View>

                    <View style={styles.activeCardDivider} />

                    <View style={styles.attendanceHeaderRow}>
                      <Text style={styles.attendanceTitleText}>Kehadiran Praktikan</Text>
                      <Text style={styles.attendanceFractionText}>
                        {m.present}/{m.total} ({m.percent}%)
                      </Text>
                    </View>

                    <View style={styles.progressBarTrack}>
                      {m.percent > 0 ? (
                        <View
                          style={[styles.progressBarFill, { width: `${Math.min(m.percent, 100)}%` }]}
                        />
                      ) : null}
                    </View>

                    <View style={styles.breakdownRow}>
                      <View style={styles.breakdownCol}>
                        <View style={styles.breakdownLabelRow}>
                          <Ionicons name="people-outline" size={15} color="#FFFFFF" />
                          <Text style={styles.breakdownNumber}>{m.ontime}</Text>
                        </View>
                        <Text style={styles.breakdownSub}>Tepat waktu</Text>
                      </View>
                      <View style={styles.breakdownSeparator} />
                      <View style={styles.breakdownCol}>
                        <View style={styles.breakdownLabelRow}>
                          <Ionicons name="time-outline" size={15} color="#FFFFFF" />
                          <Text style={styles.breakdownNumber}>{m.late}</Text>
                        </View>
                        <Text style={styles.breakdownSub}>Terlambat</Text>
                      </View>
                      <View style={styles.breakdownSeparator} />
                      <View style={styles.breakdownCol}>
                        <View style={styles.breakdownLabelRow}>
                          <Ionicons name="person-outline" size={15} color="#FFFFFF" />
                          <Text style={styles.breakdownNumber}>{m.absent}</Text>
                        </View>
                        <Text style={styles.breakdownSub}>Belum presensi</Text>
                      </View>
                    </View>

                    {/* Aslab hanya memantau: buka Detail Laboratorium sesi ini */}
                    <TouchableOpacity
                      style={styles.detailBtn}
                      onPress={() => openSessionLab(sess)}
                      activeOpacity={0.85}
                    >
                      <Text style={styles.detailBtnText}>Lihat Detail</Text>
                    </TouchableOpacity>
                  </View>
                );
              })}
            </ScrollView>

            {activeSessions.length > 1 ? (
              <View style={styles.dotsRow}>
                {activeSessions.map((sess, idx) => (
                  <View key={sess.id} style={[styles.dot, idx === activeIndex && styles.dotActive]} />
                ))}
              </View>
            ) : null}
          </>
        )}

        {/* ================= 3. RINGKASAN KEUANGAN (KESELURUHAN) ================= */}
        <TouchableOpacity
          style={styles.financeCard}
          onPress={() => router.push('/(aslab)/keuangan' as Href)}
          activeOpacity={0.85}
        >
          <View style={styles.financeHeaderRow}>
            <Ionicons name="wallet-outline" size={20} color={COLOR_MAROON} />
            <Text style={styles.financeTitle}>Ringkasan Keuangan</Text>
            <Ionicons name="chevron-forward" size={18} color={COLOR_MAROON} />
          </View>

          <View style={styles.financeHighlight}>
            <View style={styles.financeAccent} />
            <View style={{ flex: 1 }}>
              <Text style={styles.financeAmount}>{formatRupiah(finance.issued)}</Text>
              <Text style={styles.financeAmountSub}>
                Total denda diterbitkan · {finance.count} tagihan
              </Text>
            </View>
          </View>

          <View style={styles.financeBreakdownRow}>
            <View style={styles.financeMini}>
              <Text style={styles.financeMiniLabel}>Lunas</Text>
              <Text style={[styles.financeMiniValue, { color: '#16A34A' }]} numberOfLines={1}>
                {formatRupiah(finance.paid)}
              </Text>
            </View>
            <View style={styles.financeMini}>
              <Text style={styles.financeMiniLabel}>Belum Bayar</Text>
              <Text style={[styles.financeMiniValue, { color: '#DC2626' }]} numberOfLines={1}>
                {formatRupiah(finance.unpaid)}
              </Text>
            </View>
            <View style={styles.financeMini}>
              <Text style={styles.financeMiniLabel}>Dibebaskan</Text>
              <Text style={[styles.financeMiniValue, { color: '#475569' }]} numberOfLines={1}>
                {formatRupiah(finance.waived)}
              </Text>
            </View>
          </View>
        </TouchableOpacity>

        {/* ================= 4. JADWAL LABORATORIUM ================= */}
        <View style={styles.sectionHeaderRow}>
          <Text style={styles.sectionTitle}>Jadwal Laboratorium</Text>
          <TouchableOpacity
            onPress={() => router.navigate('/(aslab)/laboratorium' as Href)}
            activeOpacity={0.7}
            hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
          >
            <Text style={styles.seeAllText}>Laboratorium &gt;</Text>
          </TouchableOpacity>
        </View>

        {upcomingSessions.length === 0 ? (
          <View style={styles.emptyUpcomingBox}>
            <Text style={styles.emptyUpcomingText}>Belum ada jadwal sesi praktikum mendatang.</Text>
          </View>
        ) : (
          <View style={styles.upcomingList}>
            {upcomingSessions.slice(0, MAX_UPCOMING_ITEMS).map((sess) => (
              <TouchableOpacity
                key={sess.id}
                style={styles.upcomingItemCard}
                onPress={() => setDetailSession(sess)}
                activeOpacity={0.75}
              >
                {/* Ikon mata praktikum di kiri (sama dengan kartu praktikum lain) */}
                <View style={styles.upcomingIconBox}>
                  <Ionicons
                    name={pickCourseIcon(sess.schedule?.courseName)}
                    size={22}
                    color={COLOR_MAROON}
                  />
                </View>
                {/* Info Tengah: "Nama Praktikum Kelas", jam, lab */}
                <View style={styles.upcomingInfoCol}>
                  <Text style={styles.upcomingCourseTitle} numberOfLines={1}>
                    {formatClassTitle(sess.schedule?.courseName, sess.schedule?.className, 'Praktikum')}
                  </Text>
                  <View style={styles.upcomingMetaRow}>
                    <Ionicons name="time-outline" size={13} color={COLOR_TEXT_MUTED} />
                    <Text style={styles.upcomingClassMeta} numberOfLines={1}>
                      {formatScheduleTime(sess.schedule?.startTime)} –{' '}
                      {formatScheduleTime(sess.schedule?.endTime)}
                    </Text>
                  </View>
                  <View style={styles.upcomingMetaRow}>
                    <Ionicons name="location-outline" size={13} color={COLOR_TEXT_MUTED} />
                    <Text style={styles.upcomingClassMeta} numberOfLines={1}>
                      {findSessionRoom(sess, rooms)?.name || sess.schedule?.roomName || '-'}
                    </Text>
                  </View>
                </View>
                {/* Status di kanan */}
                <View style={styles.terjadwalPill}>
                  <Text style={styles.terjadwalPillText}>Terjadwal</Text>
                </View>
              </TouchableOpacity>
            ))}
          </View>
        )}
      </ScrollView>

      {/* ================= MODAL DETAIL SESI (READ-ONLY UNTUK ASLAB) ================= */}
      {detailSession ? (
        <SessionDetailModal
          session={detailSession}
          visible={Boolean(detailSession)}
          onClose={() => setDetailSession(null)}
          onToggleStatus={() => {
            /* Aslab tidak dapat membuka/menutup sesi (aturan Firestore). */
          }}
          statusLogs={getSessionStatusLogs(detailSession.id)}
        />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: COLOR_BG,
  },
  scrollContent: {
    flexGrow: 1,
    paddingBottom: s(36),
  },

  /* ================= SESI AKTIF (identik activeSessionCard asprak) ================= */
  activeTrack: {
    paddingHorizontal: s(16),
    paddingTop: s(14),
    gap: CARD_GAP,
  },
  activeSessionCard: {
    backgroundColor: COLOR_MAROON,
    borderRadius: s(18),
    padding: s(16),
    shadowColor: COLOR_MAROON,
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.2,
    shadowRadius: 10,
    elevation: 5,
  },
  activeCardHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: s(6),
  },
  meetingNumberText: {
    fontSize: s(11.5),
    fontWeight: '700',
    color: 'rgba(255, 255, 255, 0.75)',
    letterSpacing: 0.5,
  },
  statusBadgePill: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: s(9),
    paddingVertical: s(3.5),
    borderRadius: s(12),
    gap: s(5),
    backgroundColor: '#EAF8EC',
  },
  statusDot: {
    width: s(6),
    height: s(6),
    borderRadius: s(3),
    backgroundColor: '#16A34A',
  },
  statusBadgeText: {
    fontSize: s(11),
    fontWeight: '700',
    color: '#16A34A',
  },
  courseTitleText: {
    fontSize: s(19),
    fontWeight: '700',
    color: '#FFFFFF',
    letterSpacing: 0.1,
    marginBottom: s(2),
  },
  classNameText: {
    fontSize: s(13.5),
    fontWeight: '500',
    color: 'rgba(255, 255, 255, 0.85)',
    marginBottom: s(8),
  },
  locationTimeCol: {
    gap: s(4),
    marginBottom: s(12),
  },
  metaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: s(6),
  },
  metaText: {
    flexShrink: 1,
    fontSize: s(12.5),
    fontWeight: '500',
    color: 'rgba(255, 255, 255, 0.9)',
  },
  activeCardDivider: {
    height: 1,
    backgroundColor: 'rgba(255, 255, 255, 0.15)',
    marginVertical: s(8),
  },
  attendanceHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: s(6),
  },
  attendanceTitleText: {
    fontSize: s(12.5),
    fontWeight: '500',
    color: 'rgba(255, 255, 255, 0.9)',
  },
  attendanceFractionText: {
    fontSize: s(14),
    fontWeight: '700',
    color: '#FFFFFF',
  },
  progressBarTrack: {
    height: s(6),
    backgroundColor: 'rgba(255, 255, 255, 0.25)',
    borderRadius: s(3),
    overflow: 'hidden',
    marginBottom: s(14),
  },
  progressBarFill: {
    height: '100%',
    backgroundColor: '#FFFFFF',
    borderRadius: s(3),
  },
  breakdownRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: s(16),
  },
  breakdownCol: {
    flex: 1,
    alignItems: 'center',
  },
  breakdownLabelRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: s(4),
  },
  breakdownNumber: {
    fontSize: s(15),
    fontWeight: '700',
    color: '#FFFFFF',
  },
  breakdownSub: {
    fontSize: s(10.5),
    color: 'rgba(255, 255, 255, 0.75)',
    marginTop: s(2),
  },
  breakdownSeparator: {
    width: 1,
    height: s(22),
    backgroundColor: 'rgba(255, 255, 255, 0.2)',
  },
  detailBtn: {
    backgroundColor: '#FFFFFF',
    borderRadius: s(12),
    paddingVertical: s(12),
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: s(6),
  },
  detailBtnText: {
    fontSize: s(14),
    fontWeight: '700',
    color: COLOR_MAROON,
  },
  dotsRow: {
    flexDirection: 'row',
    justifyContent: 'center',
    gap: s(6),
    marginTop: s(10),
  },
  dot: {
    width: s(6),
    height: s(6),
    borderRadius: s(3),
    backgroundColor: '#E2E8F0',
  },
  dotActive: {
    width: s(16),
    backgroundColor: COLOR_MAROON,
  },
  emptyActiveCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: s(12),
    marginHorizontal: s(16),
    marginTop: s(14),
    padding: s(14),
    borderRadius: s(16),
    backgroundColor: '#FDF2F4',
    borderWidth: 1,
    borderColor: '#F3D8DF',
  },
  emptyActiveIcon: {
    width: s(40),
    height: s(40),
    borderRadius: s(20),
    backgroundColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
  },
  emptyActiveTitle: {
    fontSize: s(14),
    fontWeight: '700',
    color: COLOR_TEXT_DARK,
  },
  emptyActiveSub: {
    fontSize: s(12),
    color: COLOR_TEXT_MUTED,
    marginTop: s(2),
    lineHeight: s(17),
  },

  /* ================= RINGKASAN KEUANGAN ================= */
  financeCard: {
    marginHorizontal: s(16),
    marginTop: s(20),
    padding: s(14),
    borderRadius: s(16),
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#F1F5F9',
    shadowColor: '#64748B',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.05,
    shadowRadius: 6,
    elevation: 2,
  },
  financeHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: s(8),
    marginBottom: s(12),
  },
  financeTitle: {
    flex: 1,
    fontSize: s(14.5),
    fontWeight: '700',
    color: COLOR_MAROON,
  },
  financeHighlight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: s(12),
    backgroundColor: '#FDF2F4',
    borderRadius: s(12),
    paddingVertical: s(12),
    paddingHorizontal: s(12),
  },
  financeAccent: {
    width: s(3),
    alignSelf: 'stretch',
    borderRadius: s(2),
    backgroundColor: COLOR_MAROON,
    opacity: 0.6,
  },
  financeAmount: {
    fontSize: s(22),
    fontWeight: '800',
    color: COLOR_MAROON,
    includeFontPadding: false,
  },
  financeAmountSub: {
    fontSize: s(12),
    color: COLOR_TEXT_MUTED,
    marginTop: s(2),
  },
  financeBreakdownRow: {
    flexDirection: 'row',
    gap: s(8),
    marginTop: s(10),
  },
  financeMini: {
    flex: 1,
    paddingVertical: s(8),
    paddingHorizontal: s(8),
    borderRadius: s(10),
    backgroundColor: '#F8FAFC',
  },
  financeMiniLabel: {
    fontSize: s(10.5),
    fontWeight: '500',
    color: COLOR_TEXT_MUTED,
  },
  financeMiniValue: {
    fontSize: s(12.5),
    fontWeight: '700',
    marginTop: s(2),
  },

  /* ================= JADWAL (gaya upcomingItemCard asprak) ================= */
  sectionHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: s(16),
    marginTop: s(20),
    marginBottom: s(10),
  },
  sectionTitle: {
    fontSize: s(16),
    fontWeight: '700',
    color: COLOR_TEXT_DARK,
  },
  seeAllText: {
    fontSize: s(12.5),
    fontWeight: '600',
    color: COLOR_MAROON,
  },
  upcomingList: {
    paddingHorizontal: s(16),
    gap: s(10),
  },
  upcomingItemCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: s(14),
    padding: s(12),
    borderWidth: 1,
    borderColor: '#F1F5F9',
    flexDirection: 'row',
    alignItems: 'center',
    shadowColor: '#64748B',
    shadowOffset: { width: 0, height: 1.5 },
    shadowOpacity: 0.04,
    shadowRadius: 5,
    elevation: 1.5,
  },
  // Kotak ikon mata praktikum (sama dengan beranda asprak)
  upcomingIconBox: {
    width: s(44),
    height: s(44),
    borderRadius: s(12),
    backgroundColor: '#FDF2F4',
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: s(12),
  },
  upcomingInfoCol: {
    flex: 1,
    marginRight: s(8),
  },
  upcomingCourseTitle: {
    fontSize: s(14),
    fontWeight: '700',
    color: COLOR_TEXT_DARK,
    marginBottom: s(2),
  },
  upcomingMetaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: s(4),
    marginTop: s(2),
  },
  upcomingClassMeta: {
    flexShrink: 1,
    fontSize: s(12),
    color: COLOR_TEXT_MUTED,
  },
  terjadwalPill: {
    alignSelf: 'center',
    backgroundColor: '#F1F5F9',
    paddingHorizontal: s(7),
    paddingVertical: s(2),
    borderRadius: s(6),
  },
  terjadwalPillText: {
    fontSize: s(10.5),
    fontWeight: '600',
    color: '#475569',
  },
  emptyUpcomingBox: {
    paddingHorizontal: s(16),
    paddingVertical: s(16),
    alignItems: 'center',
  },
  emptyUpcomingText: {
    fontSize: s(13),
    color: COLOR_TEXT_MUTED,
    fontStyle: 'italic',
  },
});
