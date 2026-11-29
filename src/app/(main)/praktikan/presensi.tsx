import React, { useState, useEffect, useMemo, useCallback } from 'react';
import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import {
  ActivityIndicator,
  Alert,
  Dimensions,
  Image,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { StatusBar } from 'expo-status-bar';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import * as Location from 'expo-location';
import { useSessionContext } from '@/context/session-context';
import { useAuth } from '@/context/auth-context';
import { findLabForRoom, distanceInMeters } from '@/utils/attendance-location';
import { getLabLocationForRoom, formatDistance } from '@/constants/lab-location';

const { width: SCREEN_WIDTH } = Dimensions.get('window');
const SCALE = Math.min(Math.max(SCREEN_WIDTH / 402, 0.85), 1.25);
const s = (val: number) => Math.round(val * SCALE);

// Brand theme colors
const COLOR_BG = '#FFFFFF';
const COLOR_MAROON = '#64102A';
const COLOR_BUTTON = '#791636';
const COLOR_TEXT_DARK = '#1E293B';
const COLOR_TEXT_MUTED = '#64748B';
const COLOR_DIVIDER = '#F1F5F9';

export default function PraktikanPresensiScreen() {
  const params = useLocalSearchParams<{ id?: string; sessionId?: string }>();
  const sessionId = params.sessionId || params.id;
  const router = useRouter();
  const safeAreaInsets = useSafeAreaInsets();

  const [submitting, setSubmitting] = useState(false);
  const [gpsLoading, setGpsLoading] = useState(true);
  const [permissionStatus, setPermissionStatus] = useState<
    Location.PermissionStatus | 'undetermined'
  >('undetermined');
  const [gpsServicesEnabled, setGpsServicesEnabled] = useState(true);
  const [currentCoords, setCurrentCoords] = useState<{
    latitude: number;
    longitude: number;
    accuracy: number | null;
  } | null>(null);

  const { sessions, schedules, attendance, recordAttendance, loading, labs } =
    useSessionContext();
  const { profile } = useAuth();

  // Temukan sesi aktif atau yang diteruskan dari id
  const session = useMemo(() => {
    if (sessionId) {
      return sessions.find((item) => item.id === sessionId);
    }
    return sessions.find((item) => item.status === 'OPEN') || sessions[0];
  }, [sessions, sessionId]);

  const schedule = useMemo(() => {
    if (!session) return undefined;
    return schedules.find((item) => item.id === session.scheduleId);
  }, [session, schedules]);

  const practitioner = profile;
  const attendanceRecord = useMemo(() => {
    if (!session || !practitioner) return undefined;
    return attendance.find(
      (item) => item.sessionId === session.id && item.userId === practitioner.id
    );
  }, [session, practitioner, attendance]);

  // Cari objek lab dan koordinat target
  const lab = useMemo(() => {
    return findLabForRoom(labs, schedule?.room);
  }, [labs, schedule?.room]);

  const labConfig = useMemo(() => {
    return getLabLocationForRoom(schedule?.room);
  }, [schedule?.room]);

  const targetCoords = useMemo(() => {
    if (lab) {
      return { latitude: lab.latitude, longitude: lab.longitude };
    }
    return { latitude: labConfig.latitude, longitude: labConfig.longitude };
  }, [lab, labConfig]);

  const maxRadius = lab?.radius || labConfig.radiusMeters || 30;

  // Inisialisasi pengambilan lokasi real dari GPS perangkat saat mount
  useEffect(() => {
    let isMounted = true;
    (async () => {
      try {
        const services = await Location.hasServicesEnabledAsync();
        if (!isMounted) return;
        setGpsServicesEnabled(services);
        if (!services) {
          setGpsLoading(false);
          return;
        }

        const { status } = await Location.requestForegroundPermissionsAsync();
        if (!isMounted) return;
        setPermissionStatus(status);
        if (status !== Location.PermissionStatus.GRANTED) {
          setGpsLoading(false);
          return;
        }

        const position = await Location.getCurrentPositionAsync({
          accuracy: Location.Accuracy.Balanced,
        });
        if (!isMounted) return;
        setCurrentCoords({
          latitude: position.coords.latitude,
          longitude: position.coords.longitude,
          accuracy: position.coords.accuracy,
        });
      } catch {
        if (isMounted) {
          setGpsServicesEnabled(false);
        }
      } finally {
        if (isMounted) {
          setGpsLoading(false);
        }
      }
    })();

    return () => {
      isMounted = false;
    };
  }, []);

  // Fungsi refresh manual ketika tombol refresh ditekan oleh pengguna
  const fetchLocation = useCallback(async () => {
    setGpsLoading(true);
    try {
      const services = await Location.hasServicesEnabledAsync();
      setGpsServicesEnabled(services);
      if (!services) {
        setGpsLoading(false);
        return;
      }

      const { status } = await Location.requestForegroundPermissionsAsync();
      setPermissionStatus(status);
      if (status !== Location.PermissionStatus.GRANTED) {
        setGpsLoading(false);
        return;
      }

      const position = await Location.getCurrentPositionAsync({
        accuracy: Location.Accuracy.Balanced,
      });

      setCurrentCoords({
        latitude: position.coords.latitude,
        longitude: position.coords.longitude,
        accuracy: position.coords.accuracy,
      });
    } catch {
      setGpsServicesEnabled(false);
    } finally {
      setGpsLoading(false);
    }
  }, []);

  // Status GPS riil
  const isGpsActive =
    permissionStatus === Location.PermissionStatus.GRANTED &&
    gpsServicesEnabled &&
    currentCoords !== null;

  // Hitung jarak riil ke lab dalam meter
  const distance = useMemo(() => {
    if (!currentCoords) return null;
    return distanceInMeters(
      currentCoords.latitude,
      currentCoords.longitude,
      targetCoords.latitude,
      targetCoords.longitude
    );
  }, [currentCoords, targetCoords]);

  // Kondisi Radius & Validasi
  const isWithinRadius = distance !== null && distance <= maxRadius;
  const isOpen = session?.status === 'OPEN';
  const hasAttended = attendanceRecord !== undefined;

  // Penentuan Status Validasi (UX yang akurat)
  const validationState = useMemo(() => {
    if (hasAttended) {
      return {
        type: 'attended' as const,
        icon: 'checkmark-circle' as const,
        iconColor: '#16A34A',
        title: 'Sudah Melakukan Presensi',
        subtext: 'Kehadiran Anda pada sesi ini telah tersimpan di sistem.',
      };
    }
    if (!isOpen) {
      return {
        type: 'closed' as const,
        icon: 'lock-closed' as const,
        iconColor: '#DC2626',
        title: 'Sesi Belum Dibuka / Telah Ditutup',
        subtext: 'Presensi hanya dapat dilakukan saat sesi praktikum berstatus dibuka.',
      };
    }
    if (gpsLoading) {
      return {
        type: 'loading' as const,
        icon: 'time' as const,
        iconColor: '#D97706',
        title: 'Sedang Memverifikasi Lokasi GPS...',
        subtext: 'Menghubungkan ke sensor satelit GPS perangkat Anda.',
      };
    }
    if (!isGpsActive) {
      return {
        type: 'no_gps' as const,
        icon: 'alert-circle' as const,
        iconColor: '#DC2626',
        title: 'Tidak Dapat Melakukan Presensi',
        subtext: 'Aktifkan GPS perangkat dan izinkan akses lokasi untuk memvalidasi posisi Anda.',
      };
    }
    if (!isWithinRadius) {
      return {
        type: 'out_of_radius' as const,
        icon: 'close-circle' as const,
        iconColor: '#DC2626',
        title: 'Di Luar Jangkauan Laboratorium',
        subtext: `Anda berjarak ${distance !== null ? formatDistance(distance) : '-'} dari lab`,
      };
    }
    return {
      type: 'valid' as const,
      icon: 'shield-checkmark' as const,
      iconColor: '#16A34A',
      title: 'Dapat Melakukan Presensi',
      subtext: 'Anda berada di lokasi laboratorium yang sesuai.',
    };
  }, [hasAttended, isOpen, gpsLoading, isGpsActive, isWithinRadius, distance]);

  // Nilai data sesi dengan fallback
  const courseTitle = schedule?.title || 'Data tidak ditemukan';
  const sessionNumberText =
    schedule?.sessionNumber != null ? `Pertemuan ${schedule.sessionNumber}` : 'Data tidak ditemukan';
  const topicText = schedule?.topic || 'Data tidak ditemukan';
  const bannerSubtitle = `${sessionNumberText} – ${topicText}`;
  const roomName = schedule?.room || 'Data tidak ditemukan';
  const sessionTime =
    schedule?.startTime && schedule?.endTime
      ? `${schedule.startTime} – ${schedule.endTime}`
      : 'Data tidak ditemukan';

  const handlePresensiSekarang = async () => {
    if (hasAttended) {
      Alert.alert('Informasi Presensi', 'Anda sudah melakukan presensi pada sesi praktikum ini');
      return;
    }

    if (!isOpen) {
      Alert.alert(
        'Sesi Ditutup',
        'Sesi praktikum ini belum dibuka atau telah ditutup oleh asisten laboratorium'
      );
      return;
    }

    if (!isGpsActive) {
      Alert.alert(
        'GPS Nonaktif',
        'Layanan GPS atau izin lokasi belum aktif. Silakan aktifkan GPS perangkat Anda',
        [
          { text: 'Batal', style: 'cancel' },
          { text: 'Coba Lagi', onPress: fetchLocation },
        ]
      );
      return;
    }

    if (!isWithinRadius) {
      Alert.alert(
        'Di Luar Radius Lab',
        `Anda saat ini berjarak ${distance !== null ? formatDistance(distance) : '-'} dari ${roomName}. Maksimal radius yang diizinkan adalah ${maxRadius} meter`
      );
      return;
    }

    if (!session || !practitioner) return;

    try {
      setSubmitting(true);
      const coords = currentCoords || {
        latitude: targetCoords.latitude,
        longitude: targetCoords.longitude,
        accuracy: 10,
      };

      const success = await recordAttendance(
        session.id,
        practitioner.id,
        new Date().toISOString(),
        {
          latitude: coords.latitude,
          longitude: coords.longitude,
          accuracy: coords.accuracy || 10,
        }
      );

      if (success) {
        Alert.alert(
          'Presensi Berhasil',
          'Presensi Anda telah berhasil dicatat tepat waktu di laboratorium',
          [
            {
              text: 'OK',
              onPress: () => router.back(),
            },
          ]
        );
      } else {
        Alert.alert('Informasi Presensi', 'Presensi Anda pada sesi ini sudah tercatat sebelumnya');
      }
    } catch (err) {
      Alert.alert(
        'Presensi Gagal',
        err instanceof Error ? err.message : 'Terjadi kesalahan saat memproses presensi'
      );
    } finally {
      setSubmitting(false);
    }
  };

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
          Sesi praktikum aktif tidak ditemukan atau telah ditutup.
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
        <Image
          source={require('@/assets/images/bg_batik.png')}
          style={StyleSheet.absoluteFill}
          resizeMode="cover"
        />

        <View style={styles.headerContentRow}>
          <TouchableOpacity
            style={styles.backButton}
            onPress={() => router.back()}
            activeOpacity={0.7}
            hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}
          >
            <Ionicons name="arrow-back" size={24} color="#FFFFFF" />
          </TouchableOpacity>

          <Text style={styles.headerTitle}>Presensi</Text>

          <View style={styles.headerRightPlaceholder} />
        </View>
      </View>

      <ScrollView
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
      >
        {/* ================= 2. TOP COURSE CARD BANNER ================= */}
        <View style={styles.topCard}>
          <View style={styles.flaskBadge}>
            <Ionicons name="flask-outline" size={24} color="#FFFFFF" />
          </View>

          <View style={styles.topCardTextCol}>
            <Text style={styles.topCardTitle} numberOfLines={1}>
              {courseTitle}
            </Text>
            <Text style={styles.topCardSubtitle} numberOfLines={1}>
              {bannerSubtitle}
            </Text>
          </View>

          <View
            style={[
              styles.statusPill,
              isOpen ? styles.statusPillOpen : styles.statusPillClosed,
            ]}
          >
            <Text
              style={[
                styles.statusPillText,
                isOpen ? styles.statusPillTextOpen : styles.statusPillTextClosed,
              ]}
            >
              {isOpen ? 'Dibuka' : 'Ditutup'}
            </Text>
          </View>
        </View>

        {/* ================= 3. CARD: RINGKASAN SESI ================= */}
        <View style={styles.contentCard}>
          <View style={styles.cardHeaderRow}>
            <Ionicons name="calendar-outline" size={18} color={COLOR_MAROON} />
            <Text style={styles.cardHeaderTitle}>Ringkasan Sesi</Text>
          </View>

          <View style={styles.itemDivider} />

          {/* Row 1: Laboratorium */}
          <View style={styles.infoRow}>
            <View style={styles.infoLeft}>
              <Ionicons name="flask-outline" size={17} color={COLOR_TEXT_MUTED} />
              <Text style={styles.infoLabel}>Laboratorium</Text>
            </View>
            <Text style={styles.infoValue}>{roomName}</Text>
          </View>

          <View style={styles.itemDivider} />

          {/* Row 2: Waktu Sesi */}
          <View style={styles.infoRow}>
            <View style={styles.infoLeft}>
              <Ionicons name="calendar-outline" size={17} color={COLOR_TEXT_MUTED} />
              <Text style={styles.infoLabel}>Waktu Sesi</Text>
            </View>
            <Text style={styles.infoValue}>{sessionTime}</Text>
          </View>

          <View style={styles.itemDivider} />

          {/* Row 3: Status GPS Riil */}
          <View style={styles.infoRow}>
            <View style={styles.infoLeft}>
              <Ionicons
                name={isGpsActive ? 'location' : 'location-outline'}
                size={17}
                color={isGpsActive ? '#16A34A' : '#DC2626'}
              />
              <Text style={styles.infoLabel}>Status GPS</Text>
            </View>
            <TouchableOpacity
              style={styles.gpsStatusRow}
              onPress={fetchLocation}
              activeOpacity={0.7}
            >
              <View
                style={[
                  styles.gpsBadge,
                  gpsLoading
                    ? styles.gpsBadgeLoading
                    : isGpsActive
                    ? styles.gpsBadgeActive
                    : styles.gpsBadgeInactive,
                ]}
              >
                <Text
                  style={[
                    styles.gpsBadgeText,
                    gpsLoading
                      ? styles.gpsBadgeTextLoading
                      : isGpsActive
                      ? styles.gpsBadgeTextActive
                      : styles.gpsBadgeTextInactive,
                  ]}
                >
                  {gpsLoading
                    ? 'Mencari...'
                    : isGpsActive
                    ? 'Aktif'
                    : 'Nonaktif'}
                </Text>
              </View>
              <Text style={styles.gpsDot}>•</Text>
              <Text style={styles.gpsAccuracyText}>
                {gpsLoading
                  ? 'Mendeteksi...'
                  : isGpsActive
                  ? currentCoords?.accuracy
                    ? `Akurasi ±${Math.round(currentCoords.accuracy)}m`
                    : 'Akurasi Baik'
                  : 'Lokasi Terbatas'}
              </Text>
              <Ionicons name="refresh" size={14} color={COLOR_TEXT_MUTED} />
            </TouchableOpacity>
          </View>
        </View>

        {/* ================= 4. CARD: GEOFENCE RADIUS (SESUAI KONDISI RIIL) ================= */}
        <View
          style={[
            styles.radiusCard,
            !isGpsActive
              ? styles.radiusCardDisabled
              : isWithinRadius
              ? styles.radiusCardValid
              : styles.radiusCardInvalid,
          ]}
        >
          {/* Radar Ilustrasi Konsentris Sesuai Status */}
          <View
            style={[
              styles.radarOuter,
              !isGpsActive
                ? styles.radarOuterDisabled
                : isWithinRadius
                ? styles.radarOuterValid
                : styles.radarOuterInvalid,
            ]}
          >
            <View
              style={[
                styles.radarMiddle,
                !isGpsActive
                  ? styles.radarMiddleDisabled
                  : isWithinRadius
                  ? styles.radarMiddleValid
                  : styles.radarMiddleInvalid,
              ]}
            >
              <View
                style={[
                  styles.radarInner,
                  !isGpsActive
                    ? styles.radarInnerDisabled
                    : isWithinRadius
                    ? styles.radarInnerValid
                    : styles.radarInnerInvalid,
                ]}
              >
                {gpsLoading ? (
                  <ActivityIndicator size="small" color="#FFFFFF" />
                ) : (
                  <Ionicons
                    name={
                      !isGpsActive
                        ? 'alert'
                        : isWithinRadius
                        ? 'location'
                        : 'close'
                    }
                    size={18}
                    color="#FFFFFF"
                  />
                )}
              </View>
            </View>
          </View>

          {/* Info Radius Kanan */}
          <View style={styles.radiusContentCol}>
            <Text style={styles.radiusTitle}>
              {gpsLoading
                ? 'Mendeteksi sinyal GPS...'
                : !isGpsActive
                ? 'GPS tidak terdeteksi'
                : isWithinRadius
                ? 'Anda berada dalam radius'
                : 'Anda berada di luar radius'}
            </Text>

            {/* Badge Pill Status Radius */}
            <View
              style={[
                styles.radiusPill,
                gpsLoading
                  ? styles.radiusPillLoading
                  : !isGpsActive
                  ? styles.radiusPillDisabled
                  : isWithinRadius
                  ? styles.radiusPillValid
                  : styles.radiusPillInvalid,
              ]}
            >
              <Text
                style={[
                  styles.radiusPillText,
                  gpsLoading
                    ? styles.radiusPillTextLoading
                    : !isGpsActive
                    ? styles.radiusPillTextDisabled
                    : isWithinRadius
                    ? styles.radiusPillTextValid
                    : styles.radiusPillTextInvalid,
                ]}
              >
                {gpsLoading
                  ? '⏳ Memindai GPS'
                  : !isGpsActive
                  ? '⚠ Lokasi Tidak Terdeteksi'
                  : isWithinRadius
                  ? '✔ Dalam Radius'
                  : '✖ Di Luar Radius'}
              </Text>
            </View>

            <View style={styles.radiusStatsRow}>
              {/* Jarak dari Lab */}
              <View style={styles.radiusStatCol}>
                <Text style={styles.radiusStatLabel}>Jarak dari Lab</Text>
                <Text style={styles.radiusStatValue}>
                  {gpsLoading
                    ? '...'
                    : !isGpsActive || distance === null
                    ? '-'
                    : formatDistance(distance)}
                </Text>
              </View>

              {/* Garis Pemisah Vertikal */}
              <View style={styles.verticalDivider} />

              {/* Radius Diizinkan */}
              <View style={styles.radiusStatCol}>
                <Text style={styles.radiusStatLabel}>Radius Diizinkan</Text>
                <Text style={styles.radiusStatValue}>{maxRadius} meter</Text>
              </View>
            </View>
          </View>
        </View>

        {/* ================= 5. CARD: STATUS VALIDASI & TOLERANSI ================= */}
        <View style={styles.contentCard}>
          {/* Row 1: Status Validasi Dinamis Sesuai Realita */}
          <View style={styles.validationRow}>
            <Ionicons
              name={validationState.icon}
              size={26}
              color={validationState.iconColor}
            />
            <View style={styles.validationTextCol}>
              <Text style={styles.validationTitle}>Status Validasi</Text>
              <Text
                style={[
                  styles.validationState,
                  { color: validationState.iconColor },
                ]}
              >
                {validationState.title}
              </Text>
              <Text style={styles.validationSubtext}>
                {validationState.subtext}
              </Text>
            </View>
          </View>

          <View style={styles.itemDivider} />

          {/* Row 2: Toleransi Keterlambatan */}
          <View style={styles.validationRow}>
            <Ionicons name="time-outline" size={24} color={COLOR_TEXT_DARK} />
            <View style={styles.validationTextCol}>
              <View style={styles.toleranceHeaderRow}>
                <Text style={styles.validationTitle}>Toleransi Keterlambatan</Text>
                <View style={styles.toleranceBadge}>
                  <Text style={styles.toleranceBadgeText}>10 menit</Text>
                </View>
              </View>
              <Text style={styles.validationSubtext}>
                Setelah 10 menit, akan dikenakan denda
              </Text>
            </View>
          </View>
        </View>

        {/* ================= 6. TOMBOL AKSI: PRESENSI SEKARANG ================= */}
        <View style={styles.actionContainer}>
          <TouchableOpacity
            style={[
              styles.presensiButton,
              (hasAttended || !isOpen || !isWithinRadius || !isGpsActive) &&
                styles.presensiButtonDisabled,
            ]}
            onPress={
              !isGpsActive ? fetchLocation : handlePresensiSekarang
            }
            disabled={submitting || (isGpsActive && (hasAttended || !isOpen || !isWithinRadius))}
            activeOpacity={0.85}
          >
            {submitting ? (
              <ActivityIndicator color="#FFFFFF" size="small" />
            ) : !isGpsActive ? (
              <>
                <Ionicons name="refresh-outline" size={20} color="#FFFFFF" />
                <Text style={styles.presensiButtonText}>Aktifkan & Coba Lagi</Text>
              </>
            ) : (
              <>
                <Ionicons name="qr-code-outline" size={22} color="#FFFFFF" />
                <Text style={styles.presensiButtonText}>
                  {hasAttended
                    ? 'Sudah Presensi'
                    : !isOpen
                    ? 'Sesi Ditutup'
                    : !isWithinRadius
                    ? 'Di Luar Jangkauan'
                    : 'Presensi Sekarang'}
                </Text>
              </>
            )}
          </TouchableOpacity>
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
    padding: s(6),
  },
  headerTitle: {
    fontSize: s(18),
    fontWeight: '700',
    color: '#FFFFFF',
    letterSpacing: 0.3,
  },
  headerRightPlaceholder: {
    width: s(36),
  },

  /* ================= 2. TOP CARD BANNER ================= */
  topCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: s(16),
    marginHorizontal: s(16),
    marginTop: s(14),
    padding: s(14),
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1,
    borderColor: '#F1F5F9',
    shadowColor: '#64748B',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.05,
    shadowRadius: 8,
    elevation: 2,
  },
  flaskBadge: {
    width: s(46),
    height: s(46),
    borderRadius: s(14),
    backgroundColor: '#64102A',
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: s(12),
  },
  topCardTextCol: {
    flex: 1,
    paddingRight: s(8),
  },
  topCardTitle: {
    fontSize: s(15),
    fontWeight: '700',
    color: COLOR_TEXT_DARK,
    marginBottom: s(3),
    includeFontPadding: false,
  },
  topCardSubtitle: {
    fontSize: s(12),
    fontWeight: '500',
    color: COLOR_TEXT_MUTED,
    includeFontPadding: false,
  },
  statusPill: {
    paddingVertical: s(4),
    paddingHorizontal: s(10),
    borderRadius: s(12),
  },
  statusPillOpen: {
    backgroundColor: '#EAF8EC',
  },
  statusPillClosed: {
    backgroundColor: '#F1F5F9',
  },
  statusPillText: {
    fontSize: s(11.5),
    fontWeight: '600',
    includeFontPadding: false,
  },
  statusPillTextOpen: {
    color: '#16A34A',
  },
  statusPillTextClosed: {
    color: COLOR_TEXT_MUTED,
  },

  /* ================= 3. CONTENT CARD UMUM ================= */
  contentCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: s(16),
    marginHorizontal: s(16),
    marginTop: s(12),
    padding: s(16),
    borderWidth: 1,
    borderColor: '#F1F5F9',
    shadowColor: '#64748B',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.05,
    shadowRadius: 8,
    elevation: 2,
  },
  cardHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: s(8),
    marginBottom: s(10),
  },
  cardHeaderTitle: {
    fontSize: s(15.5),
    fontWeight: '700',
    color: COLOR_MAROON,
    includeFontPadding: false,
  },
  infoRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: s(8),
  },
  infoLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: s(8),
  },
  infoLabel: {
    fontSize: s(13),
    fontWeight: '500',
    color: COLOR_TEXT_MUTED,
    includeFontPadding: false,
  },
  infoValue: {
    fontSize: s(13),
    fontWeight: '700',
    color: COLOR_TEXT_DARK,
    includeFontPadding: false,
  },
  gpsStatusRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: s(6),
  },
  gpsBadge: {
    paddingVertical: s(2),
    paddingHorizontal: s(8),
    borderRadius: s(10),
  },
  gpsBadgeActive: {
    backgroundColor: '#EAF8EC',
  },
  gpsBadgeInactive: {
    backgroundColor: '#FEE2E2',
  },
  gpsBadgeLoading: {
    backgroundColor: '#FEF3C7',
  },
  gpsBadgeText: {
    fontSize: s(11),
    fontWeight: '600',
    includeFontPadding: false,
  },
  gpsBadgeTextActive: {
    color: '#16A34A',
  },
  gpsBadgeTextInactive: {
    color: '#DC2626',
  },
  gpsBadgeTextLoading: {
    color: '#B45309',
  },
  gpsDot: {
    color: COLOR_TEXT_MUTED,
    fontSize: s(12),
  },
  gpsAccuracyText: {
    fontSize: s(12),
    color: COLOR_TEXT_MUTED,
    includeFontPadding: false,
  },
  itemDivider: {
    height: 1,
    backgroundColor: COLOR_DIVIDER,
  },

  /* ================= 4. RADIUS CARD DINAMIS ================= */
  radiusCard: {
    borderRadius: s(16),
    borderWidth: 1,
    marginHorizontal: s(16),
    marginTop: s(12),
    padding: s(16),
    flexDirection: 'row',
    alignItems: 'center',
    gap: s(14),
  },
  radiusCardValid: {
    backgroundColor: '#F0FDF4',
    borderColor: '#DCFCE7',
  },
  radiusCardInvalid: {
    backgroundColor: '#FEF2F2',
    borderColor: '#FECDD3',
  },
  radiusCardDisabled: {
    backgroundColor: '#F8FAFC',
    borderColor: '#E2E8F0',
  },

  /* Radar Circles */
  radarOuter: {
    width: s(76),
    height: s(76),
    borderRadius: s(38),
    alignItems: 'center',
    justifyContent: 'center',
  },
  radarOuterValid: {
    backgroundColor: '#DCFCE7',
  },
  radarOuterInvalid: {
    backgroundColor: '#FEE2E2',
  },
  radarOuterDisabled: {
    backgroundColor: '#E2E8F0',
  },

  radarMiddle: {
    width: s(54),
    height: s(54),
    borderRadius: s(27),
    alignItems: 'center',
    justifyContent: 'center',
  },
  radarMiddleValid: {
    backgroundColor: '#BBF7D0',
  },
  radarMiddleInvalid: {
    backgroundColor: '#FECDD3',
  },
  radarMiddleDisabled: {
    backgroundColor: '#CBD5E1',
  },

  radarInner: {
    width: s(34),
    height: s(34),
    borderRadius: s(17),
    alignItems: 'center',
    justifyContent: 'center',
  },
  radarInnerValid: {
    backgroundColor: '#22C55E',
  },
  radarInnerInvalid: {
    backgroundColor: '#EF4444',
  },
  radarInnerDisabled: {
    backgroundColor: '#94A3B8',
  },

  radiusContentCol: {
    flex: 1,
  },
  radiusTitle: {
    fontSize: s(13),
    fontWeight: '600',
    color: '#1E293B',
    marginBottom: s(4),
    includeFontPadding: false,
  },
  radiusPill: {
    alignSelf: 'flex-start',
    paddingVertical: s(3),
    paddingHorizontal: s(10),
    borderRadius: s(10),
    marginBottom: s(10),
  },
  radiusPillValid: {
    backgroundColor: '#DCFCE7',
  },
  radiusPillInvalid: {
    backgroundColor: '#FEE2E2',
  },
  radiusPillDisabled: {
    backgroundColor: '#F1F5F9',
  },
  radiusPillLoading: {
    backgroundColor: '#FEF3C7',
  },
  radiusPillText: {
    fontSize: s(12),
    fontWeight: '700',
    includeFontPadding: false,
  },
  radiusPillTextValid: {
    color: '#15803D',
  },
  radiusPillTextInvalid: {
    color: '#B91C1C',
  },
  radiusPillTextDisabled: {
    color: '#64748B',
  },
  radiusPillTextLoading: {
    color: '#B45309',
  },
  radiusStatsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: s(14),
  },
  radiusStatCol: {
    flex: 1,
  },
  radiusStatLabel: {
    fontSize: s(11),
    color: COLOR_TEXT_MUTED,
    marginBottom: s(2),
    includeFontPadding: false,
  },
  radiusStatValue: {
    fontSize: s(15.5),
    fontWeight: '800',
    color: COLOR_TEXT_DARK,
    includeFontPadding: false,
  },
  verticalDivider: {
    width: 1,
    height: s(28),
    backgroundColor: '#CBD5E1',
  },

  /* ================= 5. STATUS VALIDASI & TOLERANSI ================= */
  validationRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: s(12),
    paddingVertical: s(8),
  },
  validationTextCol: {
    flex: 1,
  },
  validationTitle: {
    fontSize: s(13.5),
    fontWeight: '700',
    color: COLOR_TEXT_DARK,
    marginBottom: s(2),
    includeFontPadding: false,
  },
  validationState: {
    fontSize: s(13),
    fontWeight: '700',
    marginBottom: s(2),
    includeFontPadding: false,
  },
  validationSubtext: {
    fontSize: s(11.5),
    color: COLOR_TEXT_MUTED,
    includeFontPadding: false,
    lineHeight: s(16),
  },
  toleranceHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: s(2),
  },
  toleranceBadge: {
    backgroundColor: '#FDE8EC',
    paddingVertical: s(2),
    paddingHorizontal: s(8),
    borderRadius: s(10),
  },
  toleranceBadgeText: {
    fontSize: s(11),
    fontWeight: '700',
    color: COLOR_BUTTON,
    includeFontPadding: false,
  },

  /* ================= 6. TOMBOL AKSI ================= */
  actionContainer: {
    paddingHorizontal: s(16),
    marginTop: s(16),
    marginBottom: s(24),
  },
  presensiButton: {
    backgroundColor: COLOR_MAROON,
    height: s(50),
    borderRadius: s(14),
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: s(8),
    shadowColor: COLOR_MAROON,
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.2,
    shadowRadius: 6,
    elevation: 3,
  },
  presensiButtonDisabled: {
    backgroundColor: '#9F6877',
    elevation: 0,
  },
  presensiButtonText: {
    fontSize: s(15.5),
    fontWeight: '700',
    color: '#FFFFFF',
    letterSpacing: 0.2,
    includeFontPadding: false,
  },

  /* Center / Error */
  centerContainer: {
    alignItems: 'center',
    justifyContent: 'center',
    padding: s(24),
  },
  errorTitle: {
    fontSize: s(18),
    fontWeight: '700',
    color: COLOR_TEXT_DARK,
    marginTop: s(12),
    marginBottom: s(4),
  },
  errorSubtitle: {
    fontSize: s(13),
    color: COLOR_TEXT_MUTED,
    textAlign: 'center',
    marginBottom: s(16),
  },
  errorBackButton: {
    backgroundColor: COLOR_MAROON,
    paddingVertical: s(10),
    paddingHorizontal: s(20),
    borderRadius: s(20),
  },
  errorBackButtonText: {
    fontSize: s(13),
    fontWeight: '600',
    color: '#FFFFFF',
  },
});
