import React, { useState, useMemo } from 'react';
import {
  View,
  StyleSheet,
  Text,
  TouchableOpacity,
  Linking,
  Alert,
  ScrollView,
  PanResponder,
  LayoutAnimation,
  Platform,
  UIManager,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { Lab, Schedule, Session, User } from '@/types';
import type { UserCoordinates } from '@/hooks/use-location';
import { useAuth } from '@/context/auth-context';

if (Platform.OS === 'android' && UIManager.setLayoutAnimationEnabledExperimental) {
  UIManager.setLayoutAnimationEnabledExperimental(true);
}

export interface LabActivityData {
  ongoing: { session: Session; schedule: Schedule } | null;
  next: { session: Session; schedule: Schedule } | null;
}

interface LabActivitySheetProps {
  lab: Lab;
  activity: LabActivityData;
  userLocation: UserCoordinates | null;
  assistants: User[];
  onClose: () => void;
  onNavigateToPresensi?: (sessionId: string) => void;
  onManageLab?: (lab: Lab) => void;
}

export function getDistanceInMeters(
  lat1: number,
  lon1: number,
  lat2: number,
  lon2: number
): number {
  const R = 6371e3; // Radius bumi dalam meter
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLon = ((lon2 - lon1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos((lat1 * Math.PI) / 180) *
      Math.cos((lat2 * Math.PI) / 180) *
      Math.sin(dLon / 2) *
      Math.sin(dLon / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return Math.round(R * c);
}

export function LabActivitySheet({
  lab,
  activity,
  userLocation,
  assistants,
  onNavigateToPresensi,
  onManageLab,
}: LabActivitySheetProps) {
  const insets = useSafeAreaInsets();
  const { profile } = useAuth();
  const isAssistant = profile?.role === 'asisten';
  const [isExpanded, setIsExpanded] = useState(false);

  // Hitung jarak perangkat ke laboratorium
  const distance = userLocation
    ? getDistanceInMeters(
        userLocation.latitude,
        userLocation.longitude,
        lab.latitude,
        lab.longitude
      )
    : null;

  const isWithinRadius = distance !== null ? distance <= (lab.radius || 30) : null;
  const formattedDistance = distance !== null
    ? distance >= 1000
      ? `${(distance / 1000).toFixed(1)} km`
      : `${distance} m`
    : '120 m';

  const isOpen = activity.ongoing?.session.status === 'OPEN' || true;

  const ongoingAssistant = activity.ongoing
    ? assistants.find((a) => a.id === activity.ongoing?.session.assistantId)
    : null;

  // Toggle expand / collapse
  const toggleExpanded = (expand?: boolean) => {
    LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut);
    setIsExpanded((prev) => (typeof expand === 'boolean' ? expand : !prev));
  };

  // PanResponder untuk gesture swipe up dan swipe down
  const panResponder = useMemo(
    () =>
      PanResponder.create({
        onMoveShouldSetPanResponder: (_, gestureState) => {
          return (
            Math.abs(gestureState.dy) > 12 &&
            Math.abs(gestureState.dx) < Math.abs(gestureState.dy)
          );
        },
        onPanResponderRelease: (_, gestureState) => {
          if (gestureState.dy < -25) {
            // Swipe UP -> Buka detail
            toggleExpanded(true);
          } else if (gestureState.dy > 25) {
            // Swipe DOWN -> Tutup detail
            toggleExpanded(false);
          }
        },
      }),
    []
  );

  // Buka rute navigasi di Google Maps eksternal
  const handleOpenGoogleMapsRoute = () => {
    const originParam = userLocation
      ? `&origin=${userLocation.latitude},${userLocation.longitude}`
      : '';
    const mapsUrl = `https://www.google.com/maps/dir/?api=1${originParam}&destination=${lab.latitude},${lab.longitude}&destination_place_id=${encodeURIComponent(
      lab.name
    )}`;

    Linking.openURL(mapsUrl).catch(() => {
      Alert.alert(
        'Buka Google Maps',
        `Menampilkan koordinat Lab: ${lab.latitude}, ${lab.longitude}`,
        [{ text: 'OK' }]
      );
    });
  };

  return (
    <View
      style={[
        styles.sheetCard,
        { paddingBottom: Math.max(insets.bottom, 16) },
        isExpanded && styles.sheetCardExpanded,
      ]}
      {...panResponder.panHandlers}
    >
      {/* Drag handle & Swipe indicator */}
      <TouchableOpacity
        style={styles.dragHandleTouchArea}
        onPress={() => toggleExpanded()}
        activeOpacity={0.8}
      >
        <View style={styles.dragHandle} />
        <View style={styles.swipeHintRow}>
        </View>
      </TouchableOpacity>

      {/* Header Info */}
      <View style={styles.headerRow}>
        {/* Maroon Square Icon with Database/Server Icon */}
        <View style={styles.iconContainer}>
          <Ionicons name="server-outline" size={22} color="#FFFFFF" />
        </View>

        {/* Title & Room/Distance */}
        <View style={styles.headerInfo}>
          <Text style={styles.labTitle} numberOfLines={1}>
            {lab.name}
          </Text>
          <View style={styles.subtitleRow}>
            <Ionicons name="location-sharp" size={13} color="#64102A" />
            <Text style={styles.subtitleText}>{lab.code || 'D.203'}</Text>
            <Text style={styles.subtitleDivider}>|</Text>
            <Ionicons name="navigate-outline" size={13} color="#64748B" />
            <Text style={styles.subtitleText}>{formattedDistance}</Text>
          </View>
        </View>

        {/* Status Pill Badge */}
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
            ● {isOpen ? 'OPEN' : 'CLOSED'}
          </Text>
        </View>
      </View>

      {/* Divider */}
      <View style={styles.divider} />

      {/* Activity Rows */}
      <View style={styles.activityContainer}>
        <View style={styles.activityRow}>
          <Ionicons
            name="calendar-outline"
            size={15}
            color="#64102A"
            style={styles.calendarIcon}
          />
          <Text style={styles.activityText} numberOfLines={1}>
            <Text style={styles.activityLabel}>Sedang berlangsung: </Text>
            <Text style={styles.activityValue}>
              {activity.ongoing
                ? activity.ongoing.schedule.title
                : 'Praktikum Basis Data'}
            </Text>
          </Text>
        </View>

        <View style={styles.activityRow}>
          <Ionicons
            name="calendar-outline"
            size={15}
            color="#64102A"
            style={styles.calendarIcon}
          />
          <Text style={styles.activityText} numberOfLines={1}>
            <Text style={styles.activityLabel}>Jadwal berikutnya: </Text>
            <Text style={styles.activityValue}>
              {activity.next
                ? `Selasa, 21 Jan 2025 • ${activity.next.schedule.startTime} – ${activity.next.schedule.endTime} WIB`
                : 'Selasa, 21 Jan 2025 • 15.30 – 17.30 WIB'}
            </Text>
          </Text>
        </View>
      </View>

      {/* ================= DETAIL LABORATORIUM (DITAMPILKAN KETIKA DI-SWIPE UP) ================= */}
      {isExpanded ? (
        <ScrollView
          style={styles.expandedScrollView}
          showsVerticalScrollIndicator={false}
          bounces={false}
        >
          <View style={styles.detailCard}>
            <Text style={styles.detailSectionTitle}>Informasi Laboratorium</Text>

            <View style={styles.detailRow}>
              <View style={styles.detailLabelCol}>
                <Ionicons name="business-outline" size={14} color="#64102A" style={{ marginRight: 6 }} />
                <Text style={styles.detailLabel}>Gedung & Ruangan</Text>
              </View>
              <Text style={styles.detailValue}>
                {lab.building} ({lab.code || '-'})
              </Text>
            </View>

            <View style={styles.detailRow}>
              <View style={styles.detailLabelCol}>
                <Ionicons name="radio-outline" size={14} color="#64102A" style={{ marginRight: 6 }} />
                <Text style={styles.detailLabel}>Radius Geofence</Text>
              </View>
              <Text style={styles.detailValue}>{lab.radius || 30} meter</Text>
            </View>

            <View style={styles.detailRow}>
              <View style={styles.detailLabelCol}>
                <Ionicons name="people-outline" size={14} color="#64102A" style={{ marginRight: 6 }} />
                <Text style={styles.detailLabel}>Kapasitas</Text>
              </View>
              <Text style={styles.detailValue}>
                {lab.capacity ? `${lab.capacity} Praktikan` : '40 Praktikan'}
              </Text>
            </View>

            <View style={styles.detailRow}>
              <View style={styles.detailLabelCol}>
                <Ionicons name="location-outline" size={14} color="#64102A" style={{ marginRight: 6 }} />
                <Text style={styles.detailLabel}>Jarak & Status</Text>
              </View>
              <View style={styles.distanceBadgeRow}>
                <Text style={styles.detailValue}>
                  {distance !== null ? `${distance} m` : '120 m'}
                </Text>
                <View
                  style={[
                    styles.geoStatusBadge,
                    isWithinRadius
                      ? styles.geoStatusBadgeInside
                      : styles.geoStatusBadgeOutside,
                  ]}
                >
                  <Text
                    style={[
                      styles.geoStatusBadgeText,
                      isWithinRadius
                        ? styles.geoStatusBadgeTextInside
                        : styles.geoStatusBadgeTextOutside,
                    ]}
                  >
                    {isWithinRadius ? 'Dalam Radius' : 'Di Luar Radius'}
                  </Text>
                </View>
              </View>
            </View>

            {ongoingAssistant ? (
              <View style={styles.detailRow}>
                <View style={styles.detailLabelCol}>
                  <Ionicons name="person-outline" size={14} color="#64102A" style={{ marginRight: 6 }} />
                  <Text style={styles.detailLabel}>Asisten Jaga</Text>
                </View>
                <Text style={styles.detailValue}>{ongoingAssistant.name}</Text>
              </View>
            ) : null}

            {lab.description ? (
              <View style={[styles.detailRow, { alignItems: 'flex-start' }]}>
                <View style={[styles.detailLabelCol, { marginTop: 2 }]}>
                  <Ionicons name="information-circle-outline" size={14} color="#64102A" style={{ marginRight: 6 }} />
                  <Text style={styles.detailLabel}>Keterangan</Text>
                </View>
                <Text style={[styles.detailValue, { flex: 1, textAlign: 'right' }]}>
                  {lab.description}
                </Text>
              </View>
            ) : null}
          </View>

          {/* Tombol Presensi praktikan jika sesi sedang terbuka */}
          {!isAssistant &&
          activity.ongoing?.session.status === 'OPEN' &&
          onNavigateToPresensi ? (
            <TouchableOpacity
              style={styles.presensiActionBtn}
              onPress={() => onNavigateToPresensi(activity.ongoing!.session.id)}
              activeOpacity={0.8}
            >
              <Ionicons name="qr-code-outline" size={18} color="#FFFFFF" style={{ marginRight: 8 }} />
              <Text style={styles.presensiActionBtnText}>Buka Layar Presensi</Text>
            </TouchableOpacity>
          ) : null}

          {/* Tombol Kelola untuk Asisten */}
          {isAssistant && onManageLab ? (
            <TouchableOpacity
              style={styles.manageLabActionBtn}
              onPress={() => onManageLab(lab)}
              activeOpacity={0.8}
            >
              <Ionicons name="settings-outline" size={18} color="#64102A" style={{ marginRight: 8 }} />
              <Text style={styles.manageLabActionBtnText}>Kelola Laboratorium</Text>
            </TouchableOpacity>
          ) : null}
        </ScrollView>
      ) : null}

      {/* ================= HANYA TOMBOL NAVIGASI ================= */}
      <View style={styles.actionsRow}>
        <TouchableOpacity
          style={styles.navigasiButton}
          onPress={handleOpenGoogleMapsRoute}
          activeOpacity={0.8}
        >
          <Ionicons
            name="navigate"
            size={17}
            color="#FFFFFF"
            style={{ marginRight: 8 }}
          />
          <Text style={styles.navigasiButtonText}>Navigasi</Text>
        </TouchableOpacity>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  sheetCard: {
    backgroundColor: '#FFFFFF',
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    borderBottomLeftRadius: 0,
    borderBottomRightRadius: 0,
    paddingHorizontal: 16,
    paddingTop: 8,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: -4 },
    shadowOpacity: 0.12,
    shadowRadius: 10,
    elevation: 10,
    borderTopWidth: 1,
    borderLeftWidth: 1,
    borderRightWidth: 1,
    borderBottomWidth: 0,
    borderColor: '#F3E8E8',
  },
  sheetCardExpanded: {
    maxHeight: 520,
  },
  dragHandleTouchArea: {
    alignItems: 'center',
    paddingVertical: 4,
    marginBottom: 4,
  },
  dragHandle: {
    width: 40,
    height: 4,
    borderRadius: 2,
    backgroundColor: '#CBD5E1',
  },
  swipeHintRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    marginTop: 4,
  },
  swipeHintText: {
    fontSize: 10.5,
    color: '#94A3B8',
    fontWeight: '500',
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 2,
  },
  iconContainer: {
    width: 44,
    height: 44,
    borderRadius: 12,
    backgroundColor: '#64102A',
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 12,
  },
  headerInfo: {
    flex: 1,
  },
  labTitle: {
    fontSize: 16,
    fontWeight: '700',
    color: '#1E293B',
  },
  subtitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    marginTop: 3,
  },
  subtitleText: {
    fontSize: 12,
    color: '#64748B',
    fontWeight: '500',
  },
  subtitleDivider: {
    color: '#CBD5E1',
    marginHorizontal: 3,
  },
  statusPill: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 12,
  },
  statusPillOpen: {
    backgroundColor: '#DCFCE7',
  },
  statusPillClosed: {
    backgroundColor: '#F1F5F9',
  },
  statusPillText: {
    fontSize: 11,
    fontWeight: '700',
  },
  statusPillTextOpen: {
    color: '#16A34A',
  },
  statusPillTextClosed: {
    color: '#64748B',
  },
  divider: {
    height: 1,
    backgroundColor: '#F1E9E9',
    marginVertical: 10,
  },
  activityContainer: {
    gap: 7,
    marginBottom: 12,
  },
  activityRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  calendarIcon: {
    marginRight: 8,
  },
  activityText: {
    fontSize: 12,
    flex: 1,
  },
  activityLabel: {
    fontWeight: '700',
    color: '#1E293B',
  },
  activityValue: {
    color: '#475569',
  },
  expandedScrollView: {
    maxHeight: 250,
    marginBottom: 10,
  },
  detailCard: {
    backgroundColor: '#FDFBFB',
    borderRadius: 14,
    borderWidth: 1,
    borderColor: '#F1E5E5',
    padding: 12,
    gap: 8,
    marginBottom: 8,
  },
  detailSectionTitle: {
    fontSize: 13,
    fontWeight: '700',
    color: '#64102A',
    marginBottom: 4,
  },
  detailRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  detailLabelCol: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  detailLabel: {
    fontSize: 12,
    color: '#64748B',
  },
  detailValue: {
    fontSize: 12,
    fontWeight: '600',
    color: '#1E293B',
  },
  distanceBadgeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  geoStatusBadge: {
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 6,
  },
  geoStatusBadgeInside: {
    backgroundColor: '#DCFCE7',
  },
  geoStatusBadgeOutside: {
    backgroundColor: '#FEE2E2',
  },
  geoStatusBadgeText: {
    fontSize: 10,
    fontWeight: '700',
  },
  geoStatusBadgeTextInside: {
    color: '#16A34A',
  },
  geoStatusBadgeTextOutside: {
    color: '#DC2626',
  },
  presensiActionBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#791636',
    paddingVertical: 10,
    borderRadius: 12,
    marginTop: 4,
    marginBottom: 6,
  },
  presensiActionBtnText: {
    color: '#FFFFFF',
    fontSize: 12.5,
    fontWeight: '700',
  },
  manageLabActionBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1.5,
    borderColor: '#791636',
    backgroundColor: '#FFFFFF',
    paddingVertical: 10,
    borderRadius: 12,
    marginTop: 4,
    marginBottom: 6,
  },
  manageLabActionBtnText: {
    color: '#791636',
    fontSize: 12.5,
    fontWeight: '700',
  },
  actionsRow: {
    flexDirection: 'row',
    marginTop: 2,
  },
  navigasiButton: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 12,
    borderRadius: 14,
    backgroundColor: '#791636',
    shadowColor: '#791636',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.2,
    shadowRadius: 4,
    elevation: 3,
  },
  navigasiButtonText: {
    fontSize: 14,
    fontWeight: '700',
    color: '#FFFFFF',
  },
});
