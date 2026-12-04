import React, { useEffect, useMemo, useState } from 'react';
import { Stack, useLocalSearchParams, useRouter, type Href } from 'expo-router';
import {
  ActivityIndicator,
  Alert,
  Dimensions,
  Modal,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { StatusBar } from 'expo-status-bar';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useSessionContext, type SessionWithDetails } from '@/context/session-context';
import { useAuth } from '@/context/auth-context';
import { SessionQRModal } from '@/components/asisten/session-qr-modal';
import { confirmSessionStatusChange } from '@/components/asisten/session-card';
import { getSessionOpenBlockReason, isAsprakAssignedToSession } from '@/features/asprak/asprak-dashboard-helpers';
import { isAsprakRole } from '@/features/asprak/role-utils';
import type { RoomDoc, Schedule, Session, SessionStatus } from '@/types';
import { BatikBackground } from '@/components/common/batik-background';
import { getLeaveBlockReason } from '@/utils/leave-eligibility';
import { formatClassTitle } from '@/utils/class-title';
import { pickCourseIcon } from '@/utils/course-icon';
import { getMeetingLabel } from '@/features/praktikan/session-display';

const { width: SCREEN_WIDTH } = Dimensions.get('window');
const SCALE = Math.min(Math.max(SCREEN_WIDTH / 402, 0.85), 1.25);
const s = (val: number) => Math.round(val * SCALE);

// Color tokens matching the app theme
const COLOR_BG = '#FBF9F9';
const COLOR_WHITE = '#FFFFFF';
const COLOR_MAROON = '#64102A';
const COLOR_BUTTON = '#791636';
const COLOR_TEXT_DARK = '#1E293B';
const COLOR_TEXT_MUTED = '#64748B';
const COLOR_DIVIDER = '#F1F5F9';
const COLOR_CARD_BORDER = '#F1E9E9';

const SESSION_STATUS_LABEL: Record<SessionStatus, string> = {
  SCHEDULED: 'Terjadwal',
  OPEN: 'Aktif',
  CLOSED: 'Selesai',
};

const MONTH_NAMES_INDO = [
  'Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni',
  'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember',
];

const DAY_NAMES_INDO = ['Minggu', 'Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu'];

function formatDateIndo(dateStr?: string) {
  if (!dateStr) return '';
  try {
    const d = new Date(dateStr);
    if (!isNaN(d.getTime())) {
      const day = DAY_NAMES_INDO[d.getDay()];
      const dateNum = d.getDate();
      const month = MONTH_NAMES_INDO[d.getMonth()].slice(0, 3);
      const year = d.getFullYear();
      return `${day}, ${dateNum} ${month} ${year}`;
    }
  } catch {}
  return dateStr;
}

function formatTime(timeStr?: string) {
  if (!timeStr) return '';
  return timeStr.replace(':', '.');
}

interface SessionPlace {
  roomId?: string;
  roomName?: string;
  building?: string;
  address?: string;
  radiusMeters?: number;
}

/**
 * Lokasi sesi dari ruangan (`rooms` lewat `session.roomId`), bukan dari nama kelas.
 * Radius memakai snapshot sesi bila sudah dibuka (yang dipakai server saat presensi),
 * selain itu radius ruangan saat ini.
 */
function getSessionPlace(session: Session, schedule: Schedule, rooms: RoomDoc[]): SessionPlace {
  const room = session.roomId ? rooms.find((item) => item.id === session.roomId) : undefined;
  const address = room?.address?.trim();
  return {
    roomId: session.roomId,
    roomName: room?.name || schedule.roomName,
    building: room?.building || schedule.building,
    address: address || undefined,
    radiusMeters: session.snapshot?.radiusMeters ?? room?.radiusMeters,
  };
}

// "Lab A · Gedung Laboratorium"; kosong bila ruangan tidak diketahui
function formatPlaceLabel(place: SessionPlace): string {
  return [place.roomName, place.building && place.building !== place.roomName ? place.building : undefined]
    .filter(Boolean)
    .join(' · ');
}


export default function SessionDetailScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const safeAreaInsets = useSafeAreaInsets();
  const {
    sessions,
    schedules,
    attendance,
    loading,
    users,
    classes,
    toggleSessionStatus,
    actionError,
    updatingSessionIds,
    getSessionAttendanceRecords,
    getSessionLeaveRequests,
    labMembers,
    rooms,
  } = useSessionContext();
  const { profile } = useAuth();
  // Waktu acuan syarat izin (tombol Ajukan Izin), diperbarui tiap menit
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);

  const [showQRModal, setShowQRModal] = useState(false);
  const [showMonitoringModal, setShowMonitoringModal] = useState(false);

  const session = sessions.find((item) => item.id === id);
  const schedule = session
    ? schedules.find((item) => item.id === session.scheduleId)
    : undefined;

  // Data presensi sesi untuk monitoring asisten
  const sessionAttendanceRecords = useMemo(() => {
    if (!session) return [];
    return getSessionAttendanceRecords(session.id);
  }, [session, getSessionAttendanceRecords]);

  // Data izin sesi untuk monitoring asisten
  const sessionLeaveRequests = useMemo(() => {
    if (!session) return [];
    return getSessionLeaveRequests(session.id);
  }, [session, getSessionLeaveRequests]);

  // SessionWithDetails object for QR Modal
  const sessionWithDetails: SessionWithDetails | null = useMemo(() => {
    if (!session) return null;
    return {
      ...session,
      schedule,
      attendanceCount: sessionAttendanceRecords.length,
    };
  }, [session, schedule, sessionAttendanceRecords.length]);

  // Total praktikan terdaftar
  const totalStudentsCount = useMemo(() => {
    const matchingClass = classes.find((c) => c.id === schedule?.classId);
    if (matchingClass?.capacity) return matchingClass.capacity;
    const praktikanUsers = users.filter((u) => u.role === 'praktikan');
    return praktikanUsers.length > 0 ? praktikanUsers.length : 36;
  }, [classes, schedule, users]);

  // Temukan nama asisten praktikum
  const assistantUser = useMemo(() => {
    if (!session && !schedule) return undefined;
    if (session?.assistantId) {
      const u = users.find((user) => user.id === session.assistantId);
      if (u) return u;
    }
    if (schedule?.classId) {
      const c = classes.find((item) => item.id === schedule.classId);
      if (c?.assistantId) {
        return users.find((user) => user.id === c.assistantId);
      }
    }
    return undefined;
  }, [session, schedule, users, classes]);

  if (!session || !schedule) {
    if (loading) {
      return (
        <View style={[styles.screen, styles.centerContainer]}>
          <ActivityIndicator color={COLOR_MAROON} size="large" />
        </View>
      );
    }
    return (
      <View style={[styles.screen, styles.centerContainer]}>
        <Stack.Screen options={{ headerShown: false }} />
        <Ionicons name="alert-circle-outline" size={54} color={COLOR_MAROON} />
        <Text style={styles.errorTitle}>Data tidak ditemukan</Text>
        <Text style={styles.errorSubtitle}>
          Informasi sesi praktikum ini tidak tersedia atau sudah dihapus
        </Text>
        <TouchableOpacity
          style={styles.errorBackButton}
          onPress={() => router.back()}
          activeOpacity={0.8}
        >
          <Text style={styles.errorBackButtonText}>Kembali</Text>
        </TouchableOpacity>
      </View>
    );
  }

  const isOpen = session.status === 'OPEN';
  const assigned = isAsprakAssignedToSession(session, profile?.id);
  const hasRequiredData = Boolean(session.labId && session.startAt && (!isOpen || session.snapshot));
  const isUpdating = updatingSessionIds.includes(session.id);
  const openBlockReason = getSessionOpenBlockReason(session, now);
  const canOpen = assigned && hasRequiredData && !isUpdating && session.status === 'SCHEDULED' && !openBlockReason;
  const canClose = assigned && hasRequiredData && !isUpdating && isOpen;

  // Lokasi dari ruangan sesi (dipakai tampilan asprak dan praktikan)
  const place = getSessionPlace(session, schedule, rooms);
  const placeLabel = formatPlaceLabel(place) || 'Lokasi belum diatur';
  const radiusLabel = place.radiusMeters != null ? `${place.radiusMeters} m` : undefined;
  const classTitle = formatClassTitle(schedule.courseName, schedule.className, schedule.title);

  // ==========================================
  // HANDLERS UNTUK ASISTEN PRAKTIKUM
  // ==========================================
  const handleOpenSession = () => {
    if (!canOpen) return;
    if (!sessionWithDetails) return;
    confirmSessionStatusChange({
      session: sessionWithDetails,
      onConfirm: () => {
        void toggleSessionStatus(session.id);
      },
    });
  };

  const handleCloseSession = () => {
    if (!canClose) return;
    if (!sessionWithDetails) return;
    confirmSessionStatusChange({
      session: sessionWithDetails,
      onConfirm: () => {
        void toggleSessionStatus(session.id);
      },
    });
  };

  const handleQRCodePress = () => {
    // ATURAN USER: qr code sesi hanya bisa dilakukan hanya ketika sesi sudah dibuka
    if (!isOpen) {
      Alert.alert(
        'QR Code Sesi',
        'QR Code sesi hanya dapat diakses saat sesi praktikum telah dibuka (Aktif). Silakan buka sesi terlebih dahulu.',
        [{ text: 'Mengerti' }]
      );
      return;
    }
    setShowQRModal(true);
  };

  // ==========================================
  // 1. TAMPILAN KHUSUS ASISTEN PRAKTIKUM
  // ==========================================
  if (isAsprakRole(profile?.role)) {
    const formattedDate = formatDateIndo(schedule.date) || 'Senin, 28 Apr 2025';
    const startTime = formatTime(schedule.startTime) || '08.00';
    const endTime = formatTime(schedule.endTime) || '10.00';
    const sessionNumber = schedule.sessionNumber ?? 3;

    return (
      <View style={styles.screen}>
        <StatusBar style="light" />
        <Stack.Screen options={{ headerShown: false }} />

        {/* ================= 1. HEADER BATIK SEAMLESS (DETAIL SESI) ================= */}
        <View
          style={[
            styles.headerBackground,
            { paddingTop: Math.max(safeAreaInsets.top, s(20)) + s(10) },
          ]}
        >
          <BatikBackground />

          <View style={styles.headerContentRow}>
            <TouchableOpacity
              style={styles.backButton}
              onPress={() => {
                if (router.canGoBack()) {
                  router.back();
                } else {
                  router.replace('/explore' as Href);
                }
              }}
              activeOpacity={0.7}
              hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}
            >
              <Ionicons name="arrow-back" size={24} color="#FFFFFF" />
            </TouchableOpacity>

            <Text style={styles.headerTitle}>Detail Sesi</Text>

            <View style={styles.headerRightPlaceholder} />
          </View>
        </View>

        <ScrollView
          contentContainerStyle={[
            styles.scrollContent,
            { paddingBottom: Math.max(safeAreaInsets.bottom, s(20)) + s(30) },
          ]}
          showsVerticalScrollIndicator={false}
        >
          {/* ================= 2. KARTU DETAIL SESI UTAMA ================= */}
          <View style={styles.assistantDetailCard}>
            {/* Header Card: Icon Flask, Nama Praktikum, Kelas */}
            <View style={styles.cardHeaderTopRow}>
              <View style={styles.flaskAvatar}>
                <Ionicons name={pickCourseIcon(classTitle)} size={24} color={COLOR_BUTTON} />
              </View>

              <View style={styles.cardHeaderTitleCol}>
                <Text style={styles.courseTitle} numberOfLines={1}>
                  {classTitle}
                </Text>
                {schedule.topic && schedule.topic !== classTitle ? (
                  <Text style={styles.classSubtitle}>{schedule.topic}</Text>
                ) : null}
              </View>
            </View>

            <View style={styles.cardDivider} />

            {/* List 7 Spesifikasi Detail Sesi */}
            <View style={styles.specsList}>
              {/* 1. Sesi ke- */}
              <View style={styles.specItemRow}>
                <View style={styles.specLabelGroup}>
                  <Ionicons name="calendar-outline" size={18} color={COLOR_TEXT_MUTED} />
                  <Text style={styles.specLabel}>Pertemuan</Text>
                </View>
                <Text style={styles.specValueBold}>{sessionNumber}</Text>
              </View>

              {/* 2. Jadwal */}
              <View style={styles.specItemRow}>
                <View style={styles.specLabelGroup}>
                  <Ionicons name="calendar-outline" size={18} color={COLOR_TEXT_MUTED} />
                  <Text style={styles.specLabel}>Jadwal</Text>
                </View>
                <View style={styles.scheduleValueCol}>
                  <Text style={styles.specValueDark}>{formattedDate}</Text>
                  <Text style={styles.specValueDark}>{startTime} – {endTime}</Text>
                </View>
              </View>

              {/* 3. Laboratorium (ruangan sesi) */}
              <View style={styles.specItemRow}>
                <View style={styles.specLabelGroup}>
                  <Ionicons name="flask-outline" size={18} color={COLOR_TEXT_MUTED} />
                  <Text style={styles.specLabel}>Laboratorium</Text>
                </View>
                <View style={styles.scheduleValueCol}>
                  <Text style={styles.specValueDark}>{placeLabel}</Text>
                  {place.address ? (
                    <Text style={styles.specValueMuted}>{place.address}</Text>
                  ) : null}
                </View>
              </View>

              {/* 3b. Radius presensi (snapshot sesi bila sudah dibuka) */}
              {radiusLabel ? (
                <View style={styles.specItemRow}>
                  <View style={styles.specLabelGroup}>
                    <Ionicons name="navigate-circle-outline" size={18} color={COLOR_TEXT_MUTED} />
                    <Text style={styles.specLabel}>Radius Presensi</Text>
                  </View>
                  <Text style={styles.specValueDark}>{radiusLabel}</Text>
                </View>
              ) : null}

              {/* 4. Status Sesi */}
              <View style={styles.specItemRow}>
                <View style={styles.specLabelGroup}>
                  <Ionicons name="pulse-outline" size={18} color={COLOR_TEXT_MUTED} />
                  <Text style={styles.specLabel}>Status Sesi</Text>
                </View>
                <View
                  style={[
                    styles.statusPillBadge,
                    isOpen ? styles.statusPillOpen : styles.statusPillScheduled,
                  ]}
                >
                  {isOpen && <View style={styles.statusGreenDot} />}
                  <Text
                    style={[
                      styles.statusPillText,
                      isOpen ? styles.statusPillTextOpen : styles.statusPillTextScheduled,
                    ]}
                  >
                    {SESSION_STATUS_LABEL[session.status]}
                  </Text>
                </View>
              </View>

              {/* 5. Jumlah Praktikan */}
              <View style={styles.specItemRow}>
                <View style={styles.specLabelGroup}>
                  <Ionicons name="people-outline" size={18} color={COLOR_TEXT_MUTED} />
                  <Text style={styles.specLabel}>Jumlah Praktikan</Text>
                </View>
                <Text style={styles.specValueDark}>{totalStudentsCount} orang</Text>
              </View>

              {/* 6. Masa Toleransi */}
              <View style={styles.specItemRow}>
                <View style={styles.specLabelGroup}>
                  <Ionicons name="hourglass-outline" size={18} color={COLOR_TEXT_MUTED} />
                  <Text style={styles.specLabel}>Waktu Toleransi</Text>
                </View>
                <Text style={styles.specValueDark}>10 menit</Text>
              </View>

              {/* 7. Denda Keterlambatan */}
              <View style={[styles.specItemRow, { borderBottomWidth: 0 }]}>
                <View style={styles.specLabelGroup}>
                  <Ionicons name="layers-outline" size={18} color={COLOR_TEXT_MUTED} />
                  <Text style={styles.specLabel}>Denda Keterlambatan</Text>
                </View>
                <Text style={styles.specValueDark}>Rp5.000</Text>
              </View>
            </View>
          </View>

          {/* ================= 3. DUA TOMBOL AKSI: BUKA SESI & TUTUP SESI ================= */}
          <View style={styles.actionButtonsRow}>
            {/* Tombol Buka Sesi */}
            <TouchableOpacity
              style={[
                styles.openSessionBtn,
                !canOpen && styles.btnDisabledStyle,
              ]}
              onPress={handleOpenSession}
              disabled={!canOpen}
              activeOpacity={0.8}
            >
              <Ionicons name="play" size={18} color="#FFFFFF" />
              <Text style={styles.openSessionBtnText}>Buka Sesi</Text>
            </TouchableOpacity>

            {/* Tombol Tutup Sesi */}
            <TouchableOpacity
              style={[
                styles.closeSessionBtn,
                !canClose && styles.btnDisabledStyle,
              ]}
              onPress={handleCloseSession}
              disabled={!canClose}
              activeOpacity={0.8}
            >
              <Ionicons name="stop" size={16} color={isOpen ? COLOR_BUTTON : COLOR_TEXT_MUTED} />
              <Text style={[styles.closeSessionBtnText, !isOpen && { color: COLOR_TEXT_MUTED }]}>
                Tutup Sesi
              </Text>
            </TouchableOpacity>
          </View>
          <Text style={styles.actionHint}>
            {!assigned ? 'Sesi ini tidak ditugaskan kepada akun Anda.'
              : !hasRequiredData ? 'Data sesi lama belum lengkap. Minta Aslab membuat sesi uji baru.'
              : isUpdating ? 'Memperbarui status sesi…'
              : actionError ?? openBlockReason ?? (isOpen ? 'Sesi aktif bisa ditutup.' : 'Sesi terjadwal siap dibuka.')}
          </Text>

          {/* ================= 4. MENU KARTU: MONITORING PRESENSI & QR CODE SESI ================= */}
          <View style={styles.navigationCardsContainer}>
            {/* Card Monitoring Presensi */}
            <TouchableOpacity
              style={styles.navMenuCard}
              onPress={() => router.push(`/praktikan/monitoring?sessionId=${session.id}` as any)}
              activeOpacity={0.75}
            >
              <View style={styles.navMenuLeftGroup}>
                <Ionicons name="bar-chart" size={22} color={COLOR_BUTTON} />
                <Text style={styles.navMenuTitle}>Monitoring Presensi</Text>
              </View>
              <Ionicons name="chevron-forward" size={18} color="#94A3B8" />
            </TouchableOpacity>

            {/* Card QR Code Sesi */}
            <TouchableOpacity
              style={styles.navMenuCard}
              onPress={handleQRCodePress}
              activeOpacity={0.75}
            >
              <View style={styles.navMenuLeftGroup}>
                <Ionicons name="qr-code-outline" size={22} color={COLOR_BUTTON} />
                <Text style={styles.navMenuTitle}>QR Code Sesi</Text>
              </View>
              <Ionicons name="chevron-forward" size={18} color="#94A3B8" />
            </TouchableOpacity>
          </View>
        </ScrollView>

        {/* Modal QR Code (Hanya muncul jika sesi Aktif) */}
        {showQRModal && sessionWithDetails && (
          <SessionQRModal
            visible={showQRModal}
            session={sessionWithDetails}
            onClose={() => setShowQRModal(false)}
          />
        )}

        {/* Modal Monitoring Presensi */}
        <Modal
          visible={showMonitoringModal}
          transparent
          animationType="slide"
          onRequestClose={() => setShowMonitoringModal(false)}
        >
          <View style={styles.monitoringModalOverlay}>
            <View style={styles.monitoringModalSheet}>
              {/* Header Modal */}
              <View style={styles.monitoringModalHeader}>
                <View>
                  <Text style={styles.monitoringModalTitle}>Monitoring Presensi</Text>
                  <Text style={styles.monitoringModalSubtitle}>
                    {classTitle} · {getMeetingLabel(schedule.sessionNumber)}
                  </Text>
                </View>
                <TouchableOpacity
                  onPress={() => setShowMonitoringModal(false)}
                  hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
                >
                  <Ionicons name="close" size={24} color={COLOR_TEXT_MUTED} />
                </TouchableOpacity>
              </View>

              {/* Ringkasan 3 Angka Kehadiran */}
              <View style={styles.recapSummaryRow}>
                <View style={styles.recapItemBox}>
                  <Text style={[styles.recapNumber, { color: '#15803D' }]}>
                    {sessionAttendanceRecords.length}
                  </Text>
                  <Text style={styles.recapLabel}>Hadir</Text>
                </View>

                <View style={styles.recapItemBox}>
                  <Text style={[styles.recapNumber, { color: '#D97706' }]}>
                    {sessionLeaveRequests.length}
                  </Text>
                  <Text style={styles.recapLabel}>Izin</Text>
                </View>

                <View style={styles.recapItemBox}>
                  <Text style={[styles.recapNumber, { color: '#DC2626' }]}>
                    {Math.max(totalStudentsCount - sessionAttendanceRecords.length - sessionLeaveRequests.length, 0)}
                  </Text>
                  <Text style={styles.recapLabel}>Belum Presensi</Text>
                </View>
              </View>

              {/* List Data Kehadiran */}
              <Text style={styles.recapSectionTitle}>Daftar Mahasiswa Terdata</Text>
              <ScrollView
                style={styles.recapRecordsList}
                showsVerticalScrollIndicator={false}
              >
                {sessionAttendanceRecords.length === 0 && sessionLeaveRequests.length === 0 ? (
                  <View style={styles.emptyAttendanceWrap}>
                    <Ionicons name="people-outline" size={38} color="#CBD5E1" />
                    <Text style={styles.emptyAttendanceText}>
                      Belum ada praktikan yang melakukan presensi pada sesi ini.
                    </Text>
                  </View>
                ) : (
                  <>
                    {sessionAttendanceRecords.map((item) => (
                      <View key={item.id} style={styles.studentAttendanceCard}>
                        <View style={styles.studentInitialAvatar}>
                          <Text style={styles.studentInitialText}>
                            {item.userName ? item.userName.charAt(0).toUpperCase() : 'M'}
                          </Text>
                        </View>
                        <View style={styles.studentAttendanceInfo}>
                          <Text style={styles.studentNameText} numberOfLines={1}>
                            {item.userName || 'Mahasiswa'}
                          </Text>
                          <Text style={styles.studentTimeText}>
                            Waktu: {item.recordedAt ? new Date(item.recordedAt).toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' }) : '-'} WIB
                          </Text>
                        </View>
                        <View style={styles.badgeHadir}>
                          <Text style={styles.badgeHadirText}>Hadir</Text>
                        </View>
                      </View>
                    ))}

                    {sessionLeaveRequests.map((item) => (
                      <View key={`leave-${item.id}`} style={styles.studentAttendanceCard}>
                        <View style={[styles.studentInitialAvatar, { backgroundColor: '#FEF3C7' }]}>
                          <Text style={[styles.studentInitialText, { color: '#D97706' }]}>
                            {item.userName ? item.userName.charAt(0).toUpperCase() : 'I'}
                          </Text>
                        </View>
                        <View style={styles.studentAttendanceInfo}>
                          <Text style={styles.studentNameText} numberOfLines={1}>
                            {item.userName || 'Mahasiswa'}
                          </Text>
                          <Text style={styles.studentTimeText}>
                            Izin: {item.category || 'Alasan Sakit / Izin'}
                          </Text>
                        </View>
                        <View style={styles.badgeIzin}>
                          <Text style={styles.badgeIzinText}>Izin</Text>
                        </View>
                      </View>
                    ))}
                  </>
                )}
              </ScrollView>
            </View>
          </View>
        </Modal>
      </View>
    );
  }

  // ==========================================
  // 2. TAMPILAN KHUSUS PRAKTIKAN
  // ==========================================
  const practitioner = profile;
  const attendanceRecord =
    session && practitioner
      ? attendance.find(
          (item) => item.sessionId === session.id && item.userId === practitioner.id
        )
      : undefined;

  const hasAttended = attendanceRecord !== undefined;
  const courseTitle = classTitle || 'Data tidak ditemukan';
  const sessionNumberText =
    schedule.sessionNumber != null ? `Pertemuan ${schedule.sessionNumber}` : 'Data tidak ditemukan';
  // Topik hanya ditambahkan bila berbeda dari "Pertemuan N" (judul default sesi)
  const topicText = schedule.topic?.trim();
  const bannerSubtitle = topicText && topicText.toLowerCase() !== sessionNumberText.toLowerCase()
    ? `${sessionNumberText} – ${topicText}`
    : sessionNumberText;
  // Nama dari salinan di dokumen sesi (praktikan tidak boleh membaca users); cadangan users bila tersedia
  const assistantName = session.asprakName?.trim() || assistantUser?.name || '-';
  const substituteName = session.substituteAsprakId
    ? session.substituteAsprakName?.trim() ||
      users.find((user) => user.id === session.substituteAsprakId)?.name ||
      '-'
    : null;

  const formattedDate = formatDateIndo(schedule.date);
  const timeRange =
    schedule.startTime && schedule.endTime
      ? `${schedule.startTime} – ${schedule.endTime}`
      : 'Data tidak ditemukan';
  const dateTimeString = formattedDate
    ? `${formattedDate}  |  ${timeRange}`
    : timeRange !== 'Data tidak ditemukan'
    ? timeRange
    : 'Data tidak ditemukan';

  const handlePresensi = () => {
    router.push(`/praktikan/presensi?id=${session.id}` as Href);
  };

  // roomId dikirim agar peta bisa fokus ke ruangan sesi (fokus marker dikerjakan di P5)
  const handleLihatLokasiLab = () => {
    router.push((place.roomId ? { pathname: '/maps', params: { roomId: place.roomId } } : '/maps') as Href);
  };

  const handleAjukanIzin = () => {
    router.push({ pathname: '/praktikan/izin', params: { sessionId: session.id } });
  };
  // Aturan sama dengan form izin dan server: belum ditutup/berakhir, maks. 7 hari ke depan, belum presensi
  const canSubmitLeave = profile?.role === 'praktikan' &&
    !getLeaveBlockReason(session, profile.id, attendance, now) &&
    labMembers.some(member => member.labId === session.labId && member.userId === profile.id &&
      member.role === 'praktikan' && member.isActive === true) &&
    !getSessionLeaveRequests(session.id).some(request => request.userId === profile.id);

  return (
    <View style={styles.screen}>
      <StatusBar style="light" />
      <Stack.Screen options={{ headerShown: false }} />

      {/* ================= 1. HEADER BATIK DENGAN TOMBOL BACK ================= */}
      <View
        style={[
          styles.headerBackground,
          { paddingTop: Math.max(safeAreaInsets.top, s(20)) + s(10) },
        ]}
      >
        <BatikBackground />

        <View style={styles.headerContentRow}>
          <TouchableOpacity
            style={styles.backButton}
            onPress={() => router.back()}
            activeOpacity={0.7}
            hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}
          >
            <Ionicons name="arrow-back" size={24} color="#FFFFFF" />
          </TouchableOpacity>

          <Text style={styles.headerTitle}>Detail Sesi Praktikum</Text>

          <View style={styles.headerRightPlaceholder} />
        </View>
      </View>

      <ScrollView
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
      >
        {/* ================= 2. KARTU DETAIL UTAMA (PUTIH) ================= */}
        <View style={styles.detailCard}>
          {/* Banner Top Praktikum */}
          <View style={styles.courseBanner}>
            <View style={styles.flaskBadge}>
              <Ionicons name={pickCourseIcon(courseTitle)} size={26} color="#FFFFFF" />
            </View>

            <View style={styles.courseBannerTextCol}>
              <Text style={styles.courseBannerTitle} numberOfLines={1}>
                {courseTitle}
              </Text>
              <Text style={styles.courseBannerSubtitle} numberOfLines={2}>
                {bannerSubtitle}
              </Text>
            </View>
          </View>

          {/* 1. Baris Asisten Praktikum */}
          <View style={styles.infoRow}>
            <Ionicons name="person-outline" size={20} color={COLOR_TEXT_MUTED} />
            <View style={styles.infoCol}>
              <Text style={styles.infoLabel}>Asisten Praktikum</Text>
              <Text style={styles.infoValue}>{assistantName}</Text>
              {substituteName ? (
                <Text style={styles.infoLabel}>Asisten pengganti: {substituteName}</Text>
              ) : null}
            </View>
          </View>

          <View style={styles.rowDivider} />

          {/* 2. Baris Tanggal & Waktu */}
          <View style={styles.infoRow}>
            <Ionicons name="calendar-outline" size={20} color={COLOR_TEXT_MUTED} />
            <View style={styles.infoCol}>
              <Text style={styles.infoLabel}>Tanggal & Waktu</Text>
              <Text style={styles.infoValue}>{dateTimeString}</Text>
            </View>
          </View>

          <View style={styles.rowDivider} />

          {/* 3. Baris Lokasi Laboratorium */}
          <View style={styles.infoRow}>
            <Ionicons name="location-outline" size={20} color={COLOR_TEXT_MUTED} />
            <View style={styles.infoCol}>
              <Text style={styles.infoLabel}>Lokasi Laboratorium</Text>
              <Text style={styles.infoValue}>{placeLabel}</Text>
              {place.address ? (
                <Text style={styles.statusSubtext}>{place.address}</Text>
              ) : null}
              {radiusLabel ? (
                <Text style={styles.statusSubtext}>
                  Presensi dalam radius {radiusLabel} dari ruangan
                </Text>
              ) : null}
            </View>
          </View>

          <View style={styles.rowDivider} />

          {/* 4. Baris Status Sesi */}
          <View style={styles.infoRow}>
            <Ionicons
              name="checkmark-circle-outline"
              size={22}
              color={isOpen ? '#16A34A' : COLOR_TEXT_MUTED}
            />
            <View style={styles.infoCol}>
              <View style={styles.statusHeaderRow}>
                <Text style={styles.statusLabelTitle}>Status Sesi</Text>
                <View
                  style={[
                    styles.statusPill,
                    isOpen ? styles.statusPillOpenPraktikan : styles.statusPillClosedPraktikan,
                  ]}
                >
                  <Text
                    style={[
                      styles.statusPillText,
                      isOpen ? styles.statusPillTextOpenPraktikan : styles.statusPillTextClosedPraktikan,
                    ]}
                  >
                    {isOpen ? 'Dibuka' : 'Ditutup'}
                  </Text>
                </View>
              </View>
              <Text style={styles.statusSubtext}>
                {isOpen
                  ? 'Sesi presensi sedang berlangsung'
                  : 'Sesi presensi telah ditutup atau belum dibuka'}
              </Text>
            </View>
          </View>

          {/* 5. Box Status Kehadiran Anda */}
          <View style={styles.attendanceBox}>
            <View style={styles.attendanceHeaderRow}>
              <Text style={styles.attendanceBoxTitle}>Status Kehadiran Anda</Text>
              <View
                style={[
                  styles.attendanceBadge,
                  hasAttended ? styles.attendanceBadgeAttended : styles.attendanceBadgePending,
                ]}
              >
                <Text
                  style={[
                    styles.attendanceBadgeText,
                    hasAttended
                      ? styles.attendanceBadgeTextAttended
                      : styles.attendanceBadgeTextPending,
                  ]}
                >
                  {hasAttended ? 'Hadir' : 'Belum Presensi'}
                </Text>
              </View>
            </View>
            <Text style={styles.attendanceBoxSubtext}>
              {hasAttended
                ? 'Presensi Anda telah berhasil tercatat pada sesi ini'
                : 'Anda belum melakukan presensi pada sesi ini'}
            </Text>
          </View>
        </View>

        {/* ================= 3. TOMBOL AKSI ================= */}
        <View style={styles.actionButtonsContainer}>
          {/* Tombol Utama: Presensi */}
          <TouchableOpacity
            style={[
              styles.primaryButton,
              (hasAttended || !isOpen) && styles.primaryButtonDisabled,
            ]}
            onPress={handlePresensi}
            activeOpacity={0.85}
          >
            <Ionicons name="qr-code-outline" size={20} color="#FFFFFF" />
            <Text style={styles.primaryButtonText}>
              {hasAttended ? 'Sudah Presensi' : 'Presensi'}
            </Text>
          </TouchableOpacity>

          {/* Tombol Kedua: Lihat Lokasi Lab */}
          <TouchableOpacity
            style={styles.secondaryButton}
            onPress={handleLihatLokasiLab}
            activeOpacity={0.8}
          >
            <Ionicons name="location-outline" size={19} color={COLOR_MAROON} />
            <Text style={styles.secondaryButtonText}>Lihat Lokasi Lab</Text>
          </TouchableOpacity>

          {canSubmitLeave && (
          <TouchableOpacity
            style={styles.secondaryButton}
            onPress={handleAjukanIzin}
            activeOpacity={0.8}
          >
            <Ionicons name="paper-plane-outline" size={18} color={COLOR_MAROON} />
            <Text style={styles.secondaryButtonText}>Ajukan Izin</Text>
          </TouchableOpacity>
          )}
        </View>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: COLOR_BG,
  },
  centerContainer: {
    alignItems: 'center',
    justifyContent: 'center',
    padding: s(24),
  },
  scrollContent: {
    flexGrow: 1,
    paddingBottom: s(36),
  },

  /* ================= 1. HEADER ================= */
  headerBackground: {
    width: '100%',
    backgroundColor: '#64102A',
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
    width: s(40),
    height: s(40),
    alignItems: 'flex-start',
    justifyContent: 'center',
  },
  headerTitle: {
    fontSize: s(18),
    fontWeight: '700',
    color: '#FFFFFF',
    letterSpacing: 0.3,
  },
  headerRightPlaceholder: {
    width: s(40),
  },

  /* ================= 2. ASISTEN DETAIL CARD ================= */
  assistantDetailCard: {
    backgroundColor: COLOR_WHITE,
    borderRadius: s(20),
    marginHorizontal: s(16),
    marginTop: s(14),
    padding: s(18),
    borderWidth: 1,
    borderColor: COLOR_CARD_BORDER,
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.05,
    shadowRadius: 8,
    elevation: 2,
  },
  cardHeaderTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  flaskAvatar: {
    width: s(48),
    height: s(48),
    borderRadius: s(14),
    backgroundColor: '#FDF2F4',
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: s(14),
  },
  cardHeaderTitleCol: {
    flex: 1,
  },
  courseTitle: {
    fontSize: s(16),
    fontWeight: '700',
    color: COLOR_TEXT_DARK,
    lineHeight: s(22),
  },
  classSubtitle: {
    fontSize: s(14),
    fontWeight: '500',
    color: COLOR_TEXT_MUTED,
    marginTop: s(2),
  },
  cardDivider: {
    height: 1,
    backgroundColor: COLOR_DIVIDER,
    marginVertical: s(14),
  },

  /* Spesifikasi List */
  specsList: {
    gap: s(14),
  },
  specItemRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  specLabelGroup: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: s(10),
    flex: 1,
  },
  specLabel: {
    fontSize: s(13.5),
    color: COLOR_TEXT_DARK,
    fontWeight: '500',
  },
  specValueDark: {
    fontSize: s(13.5),
    color: COLOR_TEXT_DARK,
    fontWeight: '600',
    textAlign: 'right',
  },
  specValueBold: {
    fontSize: s(14),
    color: COLOR_TEXT_DARK,
    fontWeight: '700',
    textAlign: 'right',
  },
  scheduleValueCol: {
    alignItems: 'flex-end',
    flexShrink: 1,
    marginLeft: s(12),
  },
  specValueMuted: {
    fontSize: s(12),
    color: COLOR_TEXT_MUTED,
    textAlign: 'right',
    marginTop: s(2),
  },

  /* Status Pill Badge */
  statusPillBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: s(10),
    paddingVertical: s(4),
    borderRadius: s(12),
    gap: s(5),
  },
  statusGreenDot: {
    width: s(6),
    height: s(6),
    borderRadius: s(3),
    backgroundColor: '#15803D',
  },
  statusPillOpen: {
    backgroundColor: '#DCFCE7',
  },
  statusPillScheduled: {
    backgroundColor: '#F1F5F9',
  },
  statusPillText: {
    fontSize: s(12),
    fontWeight: '700',
  },
  statusPillTextOpen: {
    color: '#15803D',
  },
  statusPillTextScheduled: {
    color: '#475569',
  },

  /* ================= 3. DUA TOMBOL AKSI ================= */
  actionHint: {
    color: COLOR_TEXT_MUTED,
    fontSize: s(13),
    marginHorizontal: s(20),
    marginBottom: s(12),
  },
  actionButtonsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: s(16),
    marginTop: s(16),
    gap: s(12),
  },
  openSessionBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: COLOR_BUTTON,
    borderRadius: s(14),
    paddingVertical: s(13),
    gap: s(8),
    shadowColor: COLOR_BUTTON,
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.2,
    shadowRadius: 4,
    elevation: 3,
  },
  openSessionBtnText: {
    fontSize: s(14),
    fontWeight: '700',
    color: '#FFFFFF',
  },
  closeSessionBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: COLOR_WHITE,
    borderWidth: 1.5,
    borderColor: COLOR_BUTTON,
    borderRadius: s(14),
    paddingVertical: s(13),
    gap: s(8),
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.04,
    shadowRadius: 3,
    elevation: 1,
  },
  closeSessionBtnText: {
    fontSize: s(14),
    fontWeight: '700',
    color: COLOR_BUTTON,
  },
  btnDisabledStyle: {
    opacity: 0.45,
  },

  /* ================= 4. MENU NAVIGASI KARTU ================= */
  navigationCardsContainer: {
    paddingHorizontal: s(16),
    marginTop: s(14),
    gap: s(10),
  },
  navMenuCard: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: COLOR_WHITE,
    borderRadius: s(16),
    paddingVertical: s(15),
    paddingHorizontal: s(16),
    borderWidth: 1,
    borderColor: COLOR_CARD_BORDER,
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.05,
    shadowRadius: 4,
    elevation: 2,
  },
  navMenuLeftGroup: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: s(12),
  },
  navMenuTitle: {
    fontSize: s(14.5),
    fontWeight: '700',
    color: COLOR_TEXT_DARK,
  },

  /* ================= 5. MODAL MONITORING PRESENSI ================= */
  monitoringModalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.45)',
    justifyContent: 'flex-end',
  },
  monitoringModalSheet: {
    backgroundColor: COLOR_WHITE,
    borderTopLeftRadius: s(24),
    borderTopRightRadius: s(24),
    maxHeight: '80%',
    paddingHorizontal: s(18),
    paddingTop: s(18),
    paddingBottom: s(30),
  },
  monitoringModalHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingBottom: s(14),
    borderBottomWidth: 1,
    borderBottomColor: COLOR_DIVIDER,
  },
  monitoringModalTitle: {
    fontSize: s(17),
    fontWeight: '700',
    color: COLOR_TEXT_DARK,
  },
  monitoringModalSubtitle: {
    fontSize: s(13),
    color: COLOR_TEXT_MUTED,
    marginTop: s(2),
  },
  recapSummaryRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginVertical: s(14),
    gap: s(10),
  },
  recapItemBox: {
    flex: 1,
    backgroundColor: '#F8FAFC',
    borderRadius: s(12),
    paddingVertical: s(12),
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: '#E2E8F0',
  },
  recapNumber: {
    fontSize: s(20),
    fontWeight: '800',
  },
  recapLabel: {
    fontSize: s(11),
    color: COLOR_TEXT_MUTED,
    fontWeight: '600',
    marginTop: s(2),
  },
  recapSectionTitle: {
    fontSize: s(14),
    fontWeight: '700',
    color: COLOR_TEXT_DARK,
    marginBottom: s(10),
  },
  recapRecordsList: {
    maxHeight: s(280),
  },
  studentAttendanceCard: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#FFFFFF',
    borderRadius: s(12),
    padding: s(12),
    marginBottom: s(8),
    borderWidth: 1,
    borderColor: '#F1F5F9',
  },
  studentInitialAvatar: {
    width: s(36),
    height: s(36),
    borderRadius: s(18),
    backgroundColor: '#DCFCE7',
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: s(12),
  },
  studentInitialText: {
    fontSize: s(14),
    fontWeight: '700',
    color: '#15803D',
  },
  studentAttendanceInfo: {
    flex: 1,
  },
  studentNameText: {
    fontSize: s(13.5),
    fontWeight: '700',
    color: COLOR_TEXT_DARK,
  },
  studentTimeText: {
    fontSize: s(12),
    color: COLOR_TEXT_MUTED,
    marginTop: s(2),
  },
  badgeHadir: {
    backgroundColor: '#DCFCE7',
    paddingHorizontal: s(8),
    paddingVertical: s(3),
    borderRadius: s(10),
  },
  badgeHadirText: {
    fontSize: s(11),
    fontWeight: '700',
    color: '#15803D',
  },
  badgeIzin: {
    backgroundColor: '#FEF3C7',
    paddingHorizontal: s(8),
    paddingVertical: s(3),
    borderRadius: s(10),
  },
  badgeIzinText: {
    fontSize: s(11),
    fontWeight: '700',
    color: '#D97706',
  },
  emptyAttendanceWrap: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: s(30),
    paddingHorizontal: s(20),
  },
  emptyAttendanceText: {
    fontSize: s(13),
    color: COLOR_TEXT_MUTED,
    textAlign: 'center',
    marginTop: s(8),
    lineHeight: s(18),
  },

  /* ================= 6. PRAKTIKAN VIEW STYLES ================= */
  detailCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: s(20),
    marginHorizontal: s(16),
    marginTop: s(14),
    padding: s(16),
    borderWidth: 1,
    borderColor: '#F1F5F9',
    shadowColor: '#64748B',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.05,
    shadowRadius: 8,
    elevation: 2,
  },
  courseBanner: {
    backgroundColor: COLOR_MAROON,
    borderRadius: s(14),
    padding: s(14),
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: s(16),
  },
  flaskBadge: {
    width: s(44),
    height: s(44),
    borderRadius: s(12),
    backgroundColor: 'rgba(255, 255, 255, 0.18)',
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: s(12),
  },
  courseBannerTextCol: {
    flex: 1,
  },
  courseBannerTitle: {
    color: '#FFFFFF',
    fontSize: s(16),
    fontWeight: '700',
  },
  courseBannerSubtitle: {
    color: '#F8D7DA',
    fontSize: s(12),
    fontWeight: '500',
    marginTop: s(2),
  },
  infoRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    paddingVertical: s(8),
    gap: s(12),
  },
  infoCol: {
    flex: 1,
  },
  infoLabel: {
    color: COLOR_TEXT_MUTED,
    fontSize: s(12),
    fontWeight: '500',
  },
  infoValue: {
    color: COLOR_TEXT_DARK,
    fontSize: s(14),
    fontWeight: '600',
    marginTop: s(2),
  },
  rowDivider: {
    height: 1,
    backgroundColor: COLOR_DIVIDER,
    marginVertical: s(4),
  },
  statusHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  statusLabelTitle: {
    color: COLOR_TEXT_MUTED,
    fontSize: s(12),
    fontWeight: '500',
  },
  statusPill: {
    paddingHorizontal: s(10),
    paddingVertical: s(2),
    borderRadius: s(12),
  },
  statusPillOpenPraktikan: {
    backgroundColor: '#DCFCE7',
  },
  statusPillClosedPraktikan: {
    backgroundColor: '#F1F5F9',
  },
  statusPillTextOpenPraktikan: {
    color: '#15803D',
    fontSize: s(11),
    fontWeight: '700',
  },
  statusPillTextClosedPraktikan: {
    color: '#64748B',
    fontSize: s(11),
    fontWeight: '700',
  },
  statusSubtext: {
    color: COLOR_TEXT_MUTED,
    fontSize: s(11),
    marginTop: s(2),
  },
  attendanceBox: {
    backgroundColor: '#F8FAFC',
    borderRadius: s(12),
    padding: s(12),
    marginTop: s(12),
    borderWidth: 1,
    borderColor: '#E2E8F0',
  },
  attendanceHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  attendanceBoxTitle: {
    color: COLOR_TEXT_DARK,
    fontSize: s(13),
    fontWeight: '600',
  },
  attendanceBadge: {
    paddingHorizontal: s(8),
    paddingVertical: s(2),
    borderRadius: s(10),
  },
  attendanceBadgeAttended: {
    backgroundColor: '#DCFCE7',
  },
  attendanceBadgePending: {
    backgroundColor: '#FEF3C7',
  },
  attendanceBadgeText: {
    fontSize: s(11),
    fontWeight: '700',
  },
  attendanceBadgeTextAttended: {
    color: '#16A34A',
  },
  attendanceBadgeTextPending: {
    color: '#D97706',
  },
  attendanceBoxSubtext: {
    color: COLOR_TEXT_MUTED,
    fontSize: s(11),
    marginTop: s(4),
  },
  actionButtonsContainer: {
    paddingHorizontal: s(16),
    marginTop: s(16),
    gap: s(10),
  },
  primaryButton: {
    backgroundColor: COLOR_MAROON,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: s(13),
    borderRadius: s(14),
    gap: s(8),
    shadowColor: COLOR_MAROON,
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.25,
    shadowRadius: 8,
    elevation: 4,
  },
  primaryButtonDisabled: {
    backgroundColor: '#CBD5E1',
    shadowOpacity: 0,
    elevation: 0,
  },
  primaryButtonText: {
    color: '#FFFFFF',
    fontSize: s(14),
    fontWeight: '700',
  },
  secondaryButton: {
    backgroundColor: '#FFFFFF',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: s(12),
    borderRadius: s(14),
    borderWidth: 1.5,
    borderColor: COLOR_MAROON,
    gap: s(6),
  },
  secondaryButtonText: {
    color: COLOR_MAROON,
    fontSize: s(13),
    fontWeight: '700',
  },
  errorTitle: {
    fontSize: s(18),
    fontWeight: '700',
    color: COLOR_TEXT_DARK,
    marginTop: s(12),
  },
  errorSubtitle: {
    fontSize: s(13),
    color: COLOR_TEXT_MUTED,
    textAlign: 'center',
    marginTop: s(6),
    lineHeight: s(18),
  },
  errorBackButton: {
    marginTop: s(18),
    backgroundColor: COLOR_MAROON,
    paddingHorizontal: s(24),
    paddingVertical: s(10),
    borderRadius: s(20),
  },
  errorBackButtonText: {
    color: '#FFFFFF',
    fontSize: s(13),
    fontWeight: '600',
  },
});
