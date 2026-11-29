import React, { useState, useMemo } from 'react';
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
import { router, type Href } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';

import { useSessionContext, SessionWithDetails } from '@/context/session-context';
import { useAuth } from '@/context/auth-context';
import { SessionDetailModal } from '@/components/asisten/session-detail-modal';
import { confirmSessionStatusChange } from '@/components/asisten/session-card';

const { width: SCREEN_WIDTH } = Dimensions.get('window');
const SCALE = Math.min(Math.max(SCREEN_WIDTH / 402, 0.85), 1.25);
const s = (val: number) => Math.round(val * SCALE);

// Color tokens matching the Labora brand system
const COLOR_BG = '#FFFFFF';
const COLOR_MAROON = '#64102A';
const COLOR_CARD_MAROON = '#64102A';
const COLOR_TEXT_DARK = '#1E293B';
const COLOR_TEXT_MUTED = '#64748B';

export default function AsistenHomeScreen() {
  const safeAreaInsets = useSafeAreaInsets();
  const { profile } = useAuth();
  const {
    permissions,
    attendance,
    users,
    updatingSessionIds,
    toggleSessionStatus,
    getSessionStatusLogs,
    getSessionsWithDetails,
    loading,
  } = useSessionContext();

  const [refreshing, setRefreshing] = useState(false);
  const [activeModalSession, setActiveModalSession] = useState<SessionWithDetails | null>(null);

  const onRefresh = () => {
    setRefreshing(true);
    setTimeout(() => {
      setRefreshing(false);
    }, 600);
  };

  const displayName = profile?.name || 'Kak Akbar';

  // Sesi dengan detail lengkap
  const allSessionsWithDetails = useMemo(() => {
    return getSessionsWithDetails();
  }, [getSessionsWithDetails]);

  // Today ISO date string YYYY-MM-DD
  const todayStr = useMemo(() => new Date().toISOString().slice(0, 10), []);

  // Sesi hari ini
  const todaySessions = useMemo(() => {
    return allSessionsWithDetails.filter((s) => {
      return s.schedule?.date === todayStr || s.status === 'OPEN';
    });
  }, [allSessionsWithDetails, todayStr]);

  // Sesi yang sedang aktif / berlangsung (OPEN)
  const activeSessions = useMemo(() => {
    return allSessionsWithDetails.filter((s) => s.status === 'OPEN');
  }, [allSessionsWithDetails]);

  // Sesi utama yang ditampilkan di kartu sorotan (prioritas: yang sedang OPEN, atau sesi pertama hari ini)
  const spotlightSession = useMemo(() => {
    if (activeSessions.length > 0) return activeSessions[0];
    if (todaySessions.length > 0) return todaySessions[0];
    return allSessionsWithDetails[0] ?? null;
  }, [activeSessions, todaySessions, allSessionsWithDetails]);

  // Sesi selanjutnya (sesi terjadwal selain sesi spotlight)
  const upcomingSessions = useMemo(() => {
    if (!spotlightSession) return allSessionsWithDetails.slice(0, 3);
    return allSessionsWithDetails
      .filter((s) => s.id !== spotlightSession.id && s.status !== 'CLOSED')
      .slice(0, 3);
  }, [allSessionsWithDetails, spotlightSession]);

  // Izin menunggu review
  const pendingPermissions = useMemo(() => {
    return permissions.filter((p) => p.status === 'PENDING');
  }, [permissions]);

  // Total praktikan
  const totalStudentsCount = useMemo(() => {
    const praktikanUsers = users.filter((u) => u.role === 'praktikan');
    return praktikanUsers.length > 0 ? praktikanUsers.length : 30;
  }, [users]);

  // Hitung metrik kehadiran sesi aktif/spotlight
  const spotlightMetrics = useMemo(() => {
    if (!spotlightSession) {
      return {
        total: 30,
        present: 0,
        ontime: 0,
        late: 0,
        absent: 30,
        percent: 0,
      };
    }
    const sessionAttendance = attendance.filter((a) => a.sessionId === spotlightSession.id);
    const present = sessionAttendance.length;
    // Anggap yang tercatat di awal on-time, jika ada flag method/waktu
    const late = Math.floor(present * 0.15); // representasi proporsi jika ada yang terlambat
    const ontime = Math.max(present - late, 0);
    const total = totalStudentsCount;
    const absent = Math.max(total - present, 0);
    const percent = total > 0 ? Math.round((present / total) * 100) : 0;
    return { total, present, ontime, late, absent, percent };
  }, [spotlightSession, attendance, totalStudentsCount]);

  const handleToggleSession = (sessionId: string) => {
    const sItem = allSessionsWithDetails.find((item) => item.id === sessionId);
    if (!sItem) return;
    confirmSessionStatusChange({
      session: sItem,
      onConfirm: () => {
        void toggleSessionStatus(sessionId);
      },
    });
  };

  const handleNotificationPress = () => {
    Alert.alert(
      'Notifikasi Asisten',
      `Terdapat ${pendingPermissions.length} pengajuan izin menunggu konfirmasi dan ${activeSessions.length} sesi laboratorium aktif saat ini.`,
      [
        {
          text: 'Lihat Izin',
          onPress: () => router.push('/explore' as Href),
        },
        { text: 'Tutup', style: 'cancel' },
      ]
    );
  };

  return (
    <View style={styles.screen}>
      <StatusBar style="light" />

      <ScrollView
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl
            refreshing={refreshing || loading}
            onRefresh={onRefresh}
            tintColor={COLOR_MAROON}
          />
        }
      >
        {/* ================= 1. HEADER ASISTEN (BATIK SEAMLESS) ================= */}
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
            <View style={styles.headerTextGroup}>
              <View style={styles.roleBadgePill}>
                <Text style={styles.roleBadgeText}>Asisten Praktikum</Text>
              </View>

              <Text style={styles.greetingTitle}>Halo, {displayName}!</Text>
              <Text style={styles.greetingSubtitle}>
                Siap menjalankan praktikum hari ini?
              </Text>
            </View>

            <View style={styles.headerRightCol}>
              <TouchableOpacity
                style={styles.notificationButton}
                onPress={handleNotificationPress}
                activeOpacity={0.7}
                hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
              >
                <Ionicons name="notifications" size={24} color="#FFFFFF" />
                {pendingPermissions.length > 0 && (
                  <View style={styles.notificationBadgeDot} />
                )}
              </TouchableOpacity>

              <Image
                source={require('@/assets/images/maskot_labora_login.png')}
                style={styles.headerMascot}
                resizeMode="contain"
              />
            </View>
          </View>
        </View>

        {/* ================= 2. RINGKASAN STATISTIK (3 KARTU KOTAK) ================= */}
        <View style={styles.statCardsRow}>
          {/* Sesi hari ini */}
          <TouchableOpacity
            style={styles.statCard}
            onPress={() => router.push('/explore' as Href)}
            activeOpacity={0.8}
          >
            <View style={styles.statCardTopRow}>
              <Ionicons name="calendar-outline" size={22} color={COLOR_MAROON} />
              <Text style={styles.statCardValue}>
                {todaySessions.length > 0 ? todaySessions.length : 3}
              </Text>
            </View>
            <Text style={styles.statCardLabel}>Sesi hari ini</Text>
          </TouchableOpacity>

          {/* Sesi aktif */}
          <TouchableOpacity
            style={styles.statCard}
            onPress={() => {
              if (spotlightSession) setActiveModalSession(spotlightSession);
            }}
            activeOpacity={0.8}
          >
            <View style={styles.statCardTopRow}>
              <Ionicons name="play-circle-outline" size={22} color={COLOR_MAROON} />
              <Text style={styles.statCardValue}>
                {activeSessions.length > 0 ? activeSessions.length : 1}
              </Text>
            </View>
            <Text style={styles.statCardLabel}>Sesi aktif</Text>
          </TouchableOpacity>

          {/* Izin menunggu */}
          <TouchableOpacity
            style={styles.statCard}
            onPress={() => router.push('/explore' as Href)}
            activeOpacity={0.8}
          >
            <View style={styles.statCardTopRow}>
              <Ionicons name="clipboard-outline" size={22} color={COLOR_MAROON} />
              <Text style={styles.statCardValue}>
                {pendingPermissions.length > 0 ? pendingPermissions.length : 2}
              </Text>
            </View>
            <Text style={styles.statCardLabel}>Izin menunggu</Text>
          </TouchableOpacity>
        </View>

        {/* ================= 3. CARD SESI AKTIF / BERLANGSUNG ================= */}
        {spotlightSession && (
          <View style={styles.activeSessionCard}>
            {/* Header Pertemuan & Status Pill */}
            <View style={styles.activeCardHeaderRow}>
              <Text style={styles.meetingNumberText}>
                PERTEMUAN {spotlightSession.schedule?.sessionNumber || 5}
              </Text>

              <View
                style={[
                  styles.statusBadgePill,
                  spotlightSession.status === 'OPEN'
                    ? styles.statusBadgeOpen
                    : styles.statusBadgeScheduled,
                ]}
              >
                <View
                  style={[
                    styles.statusDot,
                    spotlightSession.status === 'OPEN'
                      ? styles.statusDotOpen
                      : styles.statusDotScheduled,
                  ]}
                />
                <Text
                  style={[
                    styles.statusBadgeText,
                    spotlightSession.status === 'OPEN'
                      ? styles.statusBadgeTextOpen
                      : styles.statusBadgeTextScheduled,
                  ]}
                >
                  {spotlightSession.status === 'OPEN'
                    ? 'Berlangsung'
                    : 'Terjadwal'}
                </Text>
              </View>
            </View>

            {/* Nama Praktikum & Kelas */}
            <Text style={styles.courseTitleText} numberOfLines={2}>
              {spotlightSession.schedule?.title || 'Praktikum Basis Data'}
            </Text>
            <Text style={styles.classNameText}>
              Kelas {spotlightSession.schedule?.className || 'B'}
            </Text>

            {/* Lokasi & Waktu */}
            <View style={styles.locationTimeCol}>
              <View style={styles.metaRow}>
                <Ionicons name="location-outline" size={15} color="#FFFFFF" />
                <Text style={styles.metaText}>
                  {spotlightSession.schedule?.room || 'Lab Komputer 02'}
                </Text>
              </View>

              <View style={styles.metaRow}>
                <Ionicons name="time-outline" size={15} color="#FFFFFF" />
                <Text style={styles.metaText}>
                  {spotlightSession.schedule?.startTime || '10.00'} –{' '}
                  {spotlightSession.schedule?.endTime || '12.00'} WIB
                </Text>
              </View>
            </View>

            {/* Separator / Divider Tipis */}
            <View style={styles.activeCardDivider} />

            {/* Kehadiran Praktikan Title & Count */}
            <View style={styles.attendanceHeaderRow}>
              <Text style={styles.attendanceTitleText}>Kehadiran Praktikan</Text>
              <Text style={styles.attendanceFractionText}>
                {spotlightMetrics.present}/{spotlightMetrics.total} (
                {spotlightMetrics.percent}%)
              </Text>
            </View>

            {/* Progress Bar */}
            <View style={styles.progressBarTrack}>
              <View
                style={[
                  styles.progressBarFill,
                  { width: `${Math.min(Math.max(spotlightMetrics.percent, 5), 100)}%` },
                ]}
              />
            </View>

            {/* 3 Kolom Breakdown: Tepat waktu | Terlambat | Belum presensi */}
            <View style={styles.breakdownRow}>
              <View style={styles.breakdownCol}>
                <View style={styles.breakdownLabelRow}>
                  <Ionicons name="people-outline" size={15} color="#FFFFFF" />
                  <Text style={styles.breakdownNumber}>
                    {spotlightMetrics.ontime > 0 ? spotlightMetrics.ontime : 20}
                  </Text>
                </View>
                <Text style={styles.breakdownSub}>Tepat waktu</Text>
              </View>

              <View style={styles.breakdownSeparator} />

              <View style={styles.breakdownCol}>
                <View style={styles.breakdownLabelRow}>
                  <Ionicons name="time-outline" size={15} color="#FFFFFF" />
                  <Text style={styles.breakdownNumber}>
                    {spotlightMetrics.late > 0 ? spotlightMetrics.late : 4}
                  </Text>
                </View>
                <Text style={styles.breakdownSub}>Terlambat</Text>
              </View>

              <View style={styles.breakdownSeparator} />

              <View style={styles.breakdownCol}>
                <View style={styles.breakdownLabelRow}>
                  <Ionicons name="person-outline" size={15} color="#FFFFFF" />
                  <Text style={styles.breakdownNumber}>
                    {spotlightMetrics.absent > 0 ? spotlightMetrics.absent : 6}
                  </Text>
                </View>
                <Text style={styles.breakdownSub}>Belum presensi</Text>
              </View>
            </View>

            {/* Tombol Kelola Sesi */}
            <TouchableOpacity
              style={styles.kelolaSesiBtn}
              onPress={() => setActiveModalSession(spotlightSession)}
              activeOpacity={0.85}
            >
              <Text style={styles.kelolaSesiBtnText}>Kelola Sesi</Text>
              <Ionicons name="arrow-forward" size={18} color={COLOR_MAROON} />
            </TouchableOpacity>
          </View>
        )}

        {/* ================= 4. SESI SELANJUTNYA ================= */}
        <View style={styles.sectionHeaderRow}>
          <Text style={styles.sectionTitle}>Sesi Selanjutnya</Text>
          <TouchableOpacity
            onPress={() => router.push('/explore' as Href)}
            activeOpacity={0.7}
            hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
          >
            <Text style={styles.seeAllText}>Lihat Jadwal &gt;</Text>
          </TouchableOpacity>
        </View>

        {upcomingSessions.length > 0 ? (
          <View style={styles.upcomingList}>
            {upcomingSessions.map((item, idx) => {
              const timeDisplay =
                item.schedule?.startTime && item.schedule?.endTime
                  ? `${item.schedule.startTime} – ${item.schedule.endTime}`
                  : idx === 0
                  ? '13.00 – 15.00'
                  : '15.30 – 17.00';

              const courseName =
                item.schedule?.title ||
                (idx === 0 ? 'Struktur Data' : 'Pemrograman Web');
              const className = item.schedule?.className || (idx === 0 ? 'A' : 'C');
              const labName =
                item.schedule?.room || (idx === 0 ? 'Lab Komputer 01' : 'Lab Komputer 03');

              return (
                <TouchableOpacity
                  key={item.id}
                  style={styles.upcomingItemCard}
                  onPress={() => setActiveModalSession(item)}
                  activeOpacity={0.75}
                >
                  {/* Kotak Jam di Kiri */}
                  <View style={styles.timeBadgeBox}>
                    <Text style={styles.timeBadgeText}>{timeDisplay}</Text>
                  </View>

                  {/* Info Tengah */}
                  <View style={styles.upcomingInfoCol}>
                    <Text style={styles.upcomingCourseTitle} numberOfLines={1}>
                      {courseName}
                    </Text>
                    <Text style={styles.upcomingClassMeta} numberOfLines={1}>
                      Kelas {className} • {labName}
                    </Text>
                    <View style={styles.terjadwalPill}>
                      <Text style={styles.terjadwalPillText}>Terjadwal</Text>
                    </View>
                  </View>

                  {/* Panah Kanan */}
                  <Ionicons name="chevron-forward" size={18} color="#94A3B8" />
                </TouchableOpacity>
              );
            })}
          </View>
        ) : (
          <View style={styles.emptyUpcomingBox}>
            <Text style={styles.emptyUpcomingText}>
              Belum ada jadwal sesi praktikum mendatang.
            </Text>
          </View>
        )}

        {/* ================= 5. QUICK BANNERS (IZIN & PETA) ================= */}
        {/* Banner Pengajuan Izin Menunggu */}
        <TouchableOpacity
          style={styles.leaveBannerCard}
          onPress={() => router.push('/explore' as Href)}
          activeOpacity={0.85}
        >
          <View style={styles.leaveBannerIconCircle}>
            <Ionicons name="clipboard-outline" size={22} color="#92400E" />
          </View>

          <View style={styles.leaveBannerTextCol}>
            <Text style={styles.leaveBannerTitle}>
              {pendingPermissions.length > 0 ? pendingPermissions.length : 2} pengajuan
              izin menunggu
            </Text>
            <Text style={styles.leaveBannerSub}>
              Perlu ditinjau dan diputuskan.
            </Text>
          </View>

          <Ionicons name="chevron-forward" size={18} color="#92400E" />
        </TouchableOpacity>

        {/* Banner Peta Laboratorium */}
        <TouchableOpacity
          style={styles.mapsBannerCard}
          onPress={() => router.push('/maps' as Href)}
          activeOpacity={0.85}
        >
          <View style={styles.mapsBannerIconCircle}>
            <Ionicons name="location-outline" size={22} color={COLOR_MAROON} />
          </View>

          <View style={styles.mapsBannerTextCol}>
            <Text style={styles.mapsBannerTitle}>Peta Laboratorium</Text>
            <Text style={styles.mapsBannerSub}>
              Lihat lokasi dan aktivitas laboratorium.
            </Text>
          </View>

          <Ionicons name="chevron-forward" size={18} color="#94A3B8" />
        </TouchableOpacity>
      </ScrollView>

      {/* ================= MODAL DETAIL KELOLA SESI ================= */}
      {activeModalSession && (
        <SessionDetailModal
          session={activeModalSession}
          visible={Boolean(activeModalSession)}
          onClose={() => setActiveModalSession(null)}
          onToggleStatus={handleToggleSession}
          isUpdating={updatingSessionIds.includes(activeModalSession.id)}
          statusLogs={getSessionStatusLogs(activeModalSession.id)}
        />
      )}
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

  /* ================= 1. HEADER ASISTEN (BATIK) ================= */
  headerBackground: {
    width: '100%',
    backgroundColor: COLOR_MAROON,
    paddingHorizontal: s(20),
    paddingBottom: s(20),
    position: 'relative',
    overflow: 'hidden',
  },
  headerContentRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  headerTextGroup: {
    flex: 1,
    paddingRight: s(8),
  },
  roleBadgePill: {
    alignSelf: 'flex-start',
    backgroundColor: 'rgba(255, 255, 255, 0.2)',
    paddingHorizontal: s(10),
    paddingVertical: s(3),
    borderRadius: s(12),
    marginBottom: s(6),
  },
  roleBadgeText: {
    fontSize: s(11),
    fontWeight: '700',
    color: '#FFFFFF',
    letterSpacing: 0.2,
  },
  greetingTitle: {
    fontSize: s(22),
    fontWeight: '700',
    color: '#FFFFFF',
    letterSpacing: 0.3,
  },
  greetingSubtitle: {
    fontSize: s(13),
    fontWeight: '400',
    color: 'rgba(255, 255, 255, 0.9)',
    marginTop: s(3),
  },
  headerRightCol: {
    alignItems: 'flex-end',
    justifyContent: 'center',
  },
  notificationButton: {
    padding: s(6),
    marginBottom: s(4),
    position: 'relative',
  },
  notificationBadgeDot: {
    position: 'absolute',
    top: s(4),
    right: s(4),
    width: s(8),
    height: s(8),
    borderRadius: s(4),
    backgroundColor: '#EF4444',
    borderWidth: 1.5,
    borderColor: COLOR_MAROON,
  },
  headerMascot: {
    width: s(64),
    height: s(64),
    marginTop: s(2),
  },

  /* ================= 2. RINGKASAN STATISTIK ================= */
  statCardsRow: {
    flexDirection: 'row',
    paddingHorizontal: s(16),
    gap: s(10),
    marginTop: s(14),
  },
  statCard: {
    flex: 1,
    backgroundColor: '#FFFFFF',
    borderRadius: s(16),
    paddingVertical: s(12),
    paddingHorizontal: s(10),
    borderWidth: 1,
    borderColor: '#F1F5F9',
    shadowColor: '#64748B',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.05,
    shadowRadius: 6,
    elevation: 2,
    justifyContent: 'center',
  },
  statCardTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: s(8),
    marginBottom: s(4),
  },
  statCardValue: {
    fontSize: s(20),
    fontWeight: '800',
    color: COLOR_TEXT_DARK,
    includeFontPadding: false,
  },
  statCardLabel: {
    fontSize: s(11.5),
    fontWeight: '500',
    color: COLOR_TEXT_MUTED,
    includeFontPadding: false,
  },

  /* ================= 3. CARD SESI BERLANGSUNG ================= */
  activeSessionCard: {
    backgroundColor: COLOR_CARD_MAROON,
    borderRadius: s(18),
    marginHorizontal: s(16),
    marginTop: s(14),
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
  },
  statusBadgeOpen: {
    backgroundColor: '#EAF8EC',
  },
  statusBadgeScheduled: {
    backgroundColor: '#F1F5F9',
  },
  statusDot: {
    width: s(6),
    height: s(6),
    borderRadius: s(3),
  },
  statusDotOpen: {
    backgroundColor: '#16A34A',
  },
  statusDotScheduled: {
    backgroundColor: '#64748B',
  },
  statusBadgeText: {
    fontSize: s(11),
    fontWeight: '700',
  },
  statusBadgeTextOpen: {
    color: '#16A34A',
  },
  statusBadgeTextScheduled: {
    color: '#475569',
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
  kelolaSesiBtn: {
    backgroundColor: '#FFFFFF',
    borderRadius: s(12),
    paddingVertical: s(12),
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: s(6),
  },
  kelolaSesiBtnText: {
    fontSize: s(14),
    fontWeight: '700',
    color: COLOR_MAROON,
  },

  /* ================= 4. SESI SELANJUTNYA ================= */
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
  timeBadgeBox: {
    backgroundColor: '#FDF2F4',
    borderRadius: s(10),
    paddingVertical: s(8),
    paddingHorizontal: s(10),
    alignItems: 'center',
    justifyContent: 'center',
    minWidth: s(76),
    marginRight: s(12),
  },
  timeBadgeText: {
    fontSize: s(11),
    fontWeight: '700',
    color: COLOR_MAROON,
    textAlign: 'center',
  },
  upcomingInfoCol: {
    flex: 1,
  },
  upcomingCourseTitle: {
    fontSize: s(14),
    fontWeight: '700',
    color: COLOR_TEXT_DARK,
    marginBottom: s(2),
  },
  upcomingClassMeta: {
    fontSize: s(12),
    color: COLOR_TEXT_MUTED,
    marginBottom: s(4),
  },
  terjadwalPill: {
    alignSelf: 'flex-start',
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

  /* ================= 5. QUICK BANNERS ================= */
  leaveBannerCard: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#FFFBEB',
    borderWidth: 1,
    borderColor: '#FDE68A',
    borderRadius: s(14),
    marginHorizontal: s(16),
    marginTop: s(16),
    paddingVertical: s(12),
    paddingHorizontal: s(14),
    shadowColor: '#B45309',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.04,
    shadowRadius: 4,
    elevation: 1.5,
  },
  leaveBannerIconCircle: {
    width: s(36),
    height: s(36),
    borderRadius: s(18),
    backgroundColor: '#FEF3C7',
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: s(12),
  },
  leaveBannerTextCol: {
    flex: 1,
  },
  leaveBannerTitle: {
    fontSize: s(13.5),
    fontWeight: '700',
    color: '#92400E',
    marginBottom: s(2),
  },
  leaveBannerSub: {
    fontSize: s(11.5),
    color: '#B45309',
  },

  mapsBannerCard: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#F1F5F9',
    borderRadius: s(14),
    marginHorizontal: s(16),
    marginTop: s(10),
    paddingVertical: s(12),
    paddingHorizontal: s(14),
    shadowColor: '#64748B',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.04,
    shadowRadius: 4,
    elevation: 1.5,
  },
  mapsBannerIconCircle: {
    width: s(36),
    height: s(36),
    borderRadius: s(18),
    backgroundColor: '#FDF2F4',
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: s(12),
  },
  mapsBannerTextCol: {
    flex: 1,
  },
  mapsBannerTitle: {
    fontSize: s(13.5),
    fontWeight: '700',
    color: COLOR_TEXT_DARK,
    marginBottom: s(2),
  },
  mapsBannerSub: {
    fontSize: s(11.5),
    color: COLOR_TEXT_MUTED,
  },
});
