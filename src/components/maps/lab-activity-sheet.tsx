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
import type { User } from '@/types';
import type { UserCoordinates } from '@/hooks/use-location';
import { useAuth } from '@/context/auth-context';
import type { MapRoom, RoomActivity, RoomActivityItem } from '@/features/maps/room-map';

if (Platform.OS === 'android' && UIManager.setLayoutAnimationEnabledExperimental) {
  UIManager.setLayoutAnimationEnabledExperimental(true);
}

interface LabActivitySheetProps {
  room: MapRoom;
  activity: RoomActivity;
  userLocation: UserCoordinates | null;
  users: User[];
  /** Waktu acuan (ms) dari layar peta, untuk label "hari ini" */
  now: number;
  onNavigateToPresensi?: (sessionId: string) => void;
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

export function formatDistance(distance: number): string {
  return distance >= 1000 ? `${(distance / 1000).toFixed(1)} km` : `${distance} m`;
}

// "Sistem Operasi A1 · Pertemuan 3"
function activityTitle(item: RoomActivityItem): string {
  const number = item.schedule.sessionNumber;
  return number != null ? `${item.classTitle} · Pertemuan ${number}` : item.classTitle;
}

// "10:00 – 12:00" untuk hari ini, "Sen, 12 Mei · 10:00" untuk hari lain
function activityTime(item: RoomActivityItem, now: number): string {
  const { date, startTime, endTime } = item.schedule;
  // Tanggal jadwal dalam WIB, sama dengan sessionScheduleView
  const today = new Date(now + 7 * 3600000).toISOString().slice(0, 10);
  if (date === today) return `${startTime} – ${endTime}`;
  const parsed = new Date(`${date}T00:00:00`);
  if (Number.isNaN(parsed.getTime())) return `${date} · ${startTime}`;
  const label = parsed.toLocaleDateString('id-ID', { weekday: 'short', day: 'numeric', month: 'short' });
  return `${label} · ${startTime}`;
}

/** Panel detail satu ruangan: info ruangan dan sesi dari semua kelas yang memakai ruangan itu. */
export function LabActivitySheet({
  room,
  activity,
  userLocation,
  users,
  now,
  onNavigateToPresensi,
}: LabActivitySheetProps) {
  const insets = useSafeAreaInsets();
  const { profile } = useAuth();
  const isPraktikan = profile?.role === 'praktikan';
  const [isExpanded, setIsExpanded] = useState(false);

  // Jarak perangkat ke ruangan; null bila lokasi belum tersedia
  const distance = userLocation
    ? getDistanceInMeters(userLocation.latitude, userLocation.longitude, room.latitude, room.longitude)
    : null;
  const isWithinRadius = distance !== null ? distance <= room.radiusMeters : null;

  const isOpen = activity.ongoing !== null;
  const highlight = activity.ongoing ?? activity.next;
  const ongoingAsprakId = activity.ongoing?.session.asprakId ?? activity.ongoing?.session.assistantId;
  const ongoingAssistant = ongoingAsprakId ? users.find((user) => user.id === ongoingAsprakId) : undefined;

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
            toggleExpanded(true);
          } else if (gestureState.dy > 25) {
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
    const mapsUrl = `https://www.google.com/maps/dir/?api=1${originParam}&destination=${room.latitude},${room.longitude}`;

    Linking.openURL(mapsUrl).catch(() => {
      Alert.alert(
        'Buka Google Maps',
        `Koordinat ${room.name}: ${room.latitude}, ${room.longitude}`,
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
          <Text style={styles.swipeHintText}>
            {isExpanded ? 'Geser ke bawah untuk ringkas' : 'Geser ke atas untuk detail'}
          </Text>
        </View>
      </TouchableOpacity>

      {/* Header: nama ruangan, gedung, jarak */}
      <View style={styles.headerRow}>
        <View style={styles.iconContainer}>
          <Ionicons name="business-outline" size={22} color="#FFFFFF" />
        </View>

        <View style={styles.headerInfo}>
          <Text style={styles.labTitle} numberOfLines={1}>
            {room.name}
          </Text>
          <View style={styles.subtitleRow}>
            <Ionicons name="location-sharp" size={13} color="#64102A" />
            <Text style={styles.subtitleText} numberOfLines={1}>{room.building}</Text>
            {distance !== null ? (
              <>
                <Text style={styles.subtitleDivider}>|</Text>
                <Ionicons name="navigate-outline" size={13} color="#64748B" />
                <Text style={styles.subtitleText}>{formatDistance(distance)}</Text>
              </>
            ) : null}
          </View>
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
            ● {isOpen ? 'Sesi dibuka' : 'Tidak ada sesi'}
          </Text>
        </View>
      </View>

      {/* Ringkasan sesi berlangsung / berikutnya */}
      {highlight ? (
        <View style={styles.activitySummary}>
          <Text style={[styles.activitySummaryLabel, isOpen && styles.activitySummaryLabelOpen]}>
            {isOpen ? 'Sedang berlangsung' : 'Sesi berikutnya'}
          </Text>
          <Text style={styles.activitySummaryTitle} numberOfLines={1}>
            {activityTitle(highlight)}
          </Text>
          <Text style={styles.activitySummaryTime}>{activityTime(highlight, now)}</Text>
        </View>
      ) : (
        <Text style={styles.idleText}>Belum ada sesi terjadwal di ruangan ini.</Text>
      )}

      <View style={styles.divider} />

      {/* ================= DETAIL RUANGAN (SAAT DI-SWIPE UP) ================= */}
      {isExpanded ? (
        <ScrollView
          style={styles.expandedScrollView}
          showsVerticalScrollIndicator={false}
          bounces={false}
        >
          <View style={styles.detailListContainer}>
            <Text style={styles.detailSectionTitle}>Informasi Ruangan</Text>

            <View style={styles.detailListItem}>
              <View style={styles.detailLabelCol}>
                <Ionicons name="business-outline" size={15} color="#64102A" style={{ marginRight: 8 }} />
                <Text style={styles.detailLabel}>Gedung</Text>
              </View>
              <Text style={styles.detailValue}>{room.building}</Text>
            </View>

            {room.address ? (
              <View style={[styles.detailListItem, { alignItems: 'flex-start' }]}>
                <View style={[styles.detailLabelCol, { marginTop: 2 }]}>
                  <Ionicons name="map-outline" size={15} color="#64102A" style={{ marginRight: 8 }} />
                  <Text style={styles.detailLabel}>Alamat</Text>
                </View>
                <Text style={[styles.detailValue, styles.detailValueWrap]}>{room.address}</Text>
              </View>
            ) : null}

            <View style={styles.detailListItem}>
              <View style={styles.detailLabelCol}>
                <Ionicons name="radio-outline" size={15} color="#64102A" style={{ marginRight: 8 }} />
                <Text style={styles.detailLabel}>Radius Presensi</Text>
              </View>
              <Text style={styles.detailValue}>{room.radiusMeters} meter</Text>
            </View>

            {room.capacity ? (
              <View style={styles.detailListItem}>
                <View style={styles.detailLabelCol}>
                  <Ionicons name="people-outline" size={15} color="#64102A" style={{ marginRight: 8 }} />
                  <Text style={styles.detailLabel}>Kapasitas</Text>
                </View>
                <Text style={styles.detailValue}>{room.capacity} orang</Text>
              </View>
            ) : null}

            {distance !== null ? (
              <View style={styles.detailListItem}>
                <View style={styles.detailLabelCol}>
                  <Ionicons name="location-outline" size={15} color="#64102A" style={{ marginRight: 8 }} />
                  <Text style={styles.detailLabel}>Jarak & Status</Text>
                </View>
                <View style={styles.distanceBadgeRow}>
                  <Text style={styles.detailValue}>{formatDistance(distance)}</Text>
                  <View
                    style={[
                      styles.geoStatusBadge,
                      isWithinRadius ? styles.geoStatusBadgeInside : styles.geoStatusBadgeOutside,
                    ]}
                  >
                    <Text
                      style={[
                        styles.geoStatusBadgeText,
                        isWithinRadius ? styles.geoStatusBadgeTextInside : styles.geoStatusBadgeTextOutside,
                      ]}
                    >
                      {isWithinRadius ? 'Dalam Radius' : 'Di Luar Radius'}
                    </Text>
                  </View>
                </View>
              </View>
            ) : null}

            {ongoingAssistant ? (
              <View style={styles.detailListItem}>
                <View style={styles.detailLabelCol}>
                  <Ionicons name="person-outline" size={15} color="#64102A" style={{ marginRight: 8 }} />
                  <Text style={styles.detailLabel}>Asisten Jaga</Text>
                </View>
                <Text style={styles.detailValue}>{ongoingAssistant.name}</Text>
              </View>
            ) : null}

            {/* Sesi berikutnya tetap ditampilkan saat ada sesi berlangsung */}
            {activity.ongoing && activity.next ? (
              <View style={[styles.detailListItem, { alignItems: 'flex-start' }]}>
                <View style={[styles.detailLabelCol, { marginTop: 2 }]}>
                  <Ionicons name="time-outline" size={15} color="#64102A" style={{ marginRight: 8 }} />
                  <Text style={styles.detailLabel}>Sesi Berikutnya</Text>
                </View>
                <View style={styles.detailValueCol}>
                  <Text style={[styles.detailValue, styles.detailValueWrap]}>{activityTitle(activity.next)}</Text>
                  <Text style={styles.detailValueMuted}>{activityTime(activity.next, now)}</Text>
                </View>
              </View>
            ) : null}

            <View style={[styles.detailListItem, { alignItems: 'flex-start', borderBottomWidth: 0 }]}>
              <View style={[styles.detailLabelCol, { marginTop: 2 }]}>
                <Ionicons name="school-outline" size={15} color="#64102A" style={{ marginRight: 8 }} />
                <Text style={styles.detailLabel}>Kelas di Ruangan</Text>
              </View>
              <Text style={[styles.detailValue, styles.detailValueWrap]}>
                {room.classTitles.length > 0 ? room.classTitles.join('\n') : '-'}
              </Text>
            </View>
          </View>

          {/* Tombol Presensi praktikan hanya bila ada sesi yang sedang dibuka */}
          {isPraktikan && activity.ongoing && onNavigateToPresensi ? (
            <TouchableOpacity
              style={styles.presensiActionBtn}
              onPress={() => onNavigateToPresensi(activity.ongoing!.session.id)}
              activeOpacity={0.8}
            >
              <Ionicons name="qr-code-outline" size={18} color="#FFFFFF" style={{ marginRight: 8 }} />
              <Text style={styles.presensiActionBtnText}>Buka Layar Presensi</Text>
            </TouchableOpacity>
          ) : null}
        </ScrollView>
      ) : null}

      {/* ================= TOMBOL NAVIGASI ================= */}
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
    maxHeight: 560,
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
    marginRight: 8,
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
    flexShrink: 1,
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
  activitySummary: {
    marginTop: 10,
    backgroundColor: '#FBF7F7',
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  activitySummaryLabel: {
    fontSize: 10.5,
    fontWeight: '700',
    color: '#64748B',
    textTransform: 'uppercase',
  },
  activitySummaryLabelOpen: {
    color: '#16A34A',
  },
  activitySummaryTitle: {
    fontSize: 13,
    fontWeight: '700',
    color: '#1E293B',
    marginTop: 2,
  },
  activitySummaryTime: {
    fontSize: 12,
    color: '#64748B',
    marginTop: 1,
  },
  idleText: {
    fontSize: 12,
    color: '#94A3B8',
    fontStyle: 'italic',
    marginTop: 10,
  },
  divider: {
    height: 1,
    backgroundColor: '#F1E9E9',
    marginVertical: 10,
  },
  expandedScrollView: {
    maxHeight: 270,
    marginBottom: 10,
  },
  detailListContainer: {
    paddingVertical: 4,
    marginBottom: 8,
  },
  detailSectionTitle: {
    fontSize: 13,
    fontWeight: '700',
    color: '#64102A',
    marginBottom: 6,
    paddingBottom: 4,
  },
  detailListItem: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 10,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: '#F1E9E9',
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
  detailValueWrap: {
    flex: 1,
    textAlign: 'right',
    marginLeft: 12,
    lineHeight: 18,
  },
  detailValueCol: {
    flex: 1,
    alignItems: 'flex-end',
  },
  detailValueMuted: {
    fontSize: 11,
    color: '#64748B',
    marginTop: 2,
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
