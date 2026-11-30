import React, { useState } from 'react';
import {
  View,
  StyleSheet,
  Text,
  TouchableOpacity,
  Linking,
  Alert,
  Modal,
  ScrollView,
  Pressable,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import type { Lab, Schedule, Session, User } from '@/types';
import type { UserCoordinates } from '@/hooks/use-location';
import { useAuth } from '@/context/auth-context';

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
  onClose,
  onNavigateToPresensi,
  onManageLab,
}: LabActivitySheetProps) {
  const { profile } = useAuth();
  const isAssistant = profile?.role === 'asisten';
  const [showDetailModal, setShowDetailModal] = useState(false);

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

  const isOpen = activity.ongoing?.session.status === 'OPEN' || true; // Lab default open in mockup

  const ongoingAssistant = activity.ongoing
    ? assistants.find((a) => a.id === activity.ongoing?.session.assistantId)
    : null;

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
    <>
      <View style={styles.sheetCard}>
        {/* Drag handle */}
        <View style={styles.dragHandleContainer}>
          <View style={styles.dragHandle} />
        </View>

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

        {/* Action Buttons */}
        <View style={styles.actionsRow}>
          <TouchableOpacity
            style={styles.detailButton}
            onPress={() => setShowDetailModal(true)}
            activeOpacity={0.7}
          >
            <Ionicons
              name="information-circle-outline"
              size={18}
              color="#64102A"
              style={{ marginRight: 6 }}
            />
            <Text style={styles.detailButtonText}>Lihat Detail</Text>
          </TouchableOpacity>

          <TouchableOpacity
            style={styles.navigasiButton}
            onPress={handleOpenGoogleMapsRoute}
            activeOpacity={0.7}
          >
            <Ionicons
              name="navigate"
              size={16}
              color="#FFFFFF"
              style={{ marginRight: 6 }}
            />
            <Text style={styles.navigasiButtonText}>Navigasi</Text>
          </TouchableOpacity>
        </View>
      </View>

      {/* Modal Detail Lab */}
      <Modal
        visible={showDetailModal}
        transparent
        animationType="fade"
        onRequestClose={() => setShowDetailModal(false)}
      >
        <Pressable
          style={styles.modalOverlay}
          onPress={() => setShowDetailModal(false)}
        >
          <Pressable
            style={styles.modalCard}
            onPress={(e) => e.stopPropagation()}
          >
            <View style={styles.modalHeader}>
              <View style={styles.modalTitleRow}>
                <Ionicons name="business" size={20} color="#64102A" />
                <Text style={styles.modalTitle}>{lab.name}</Text>
              </View>
              <TouchableOpacity
                onPress={() => setShowDetailModal(false)}
                hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
              >
                <Ionicons name="close" size={22} color="#64748B" />
              </TouchableOpacity>
            </View>

            <ScrollView showsVerticalScrollIndicator={false}>
              <View style={styles.modalInfoSection}>
                <View style={styles.modalInfoRow}>
                  <Text style={styles.modalInfoLabel}>Gedung / Ruangan:</Text>
                  <Text style={styles.modalInfoValue}>
                    {lab.building} ({lab.code || '-'})
                  </Text>
                </View>

                <View style={styles.modalInfoRow}>
                  <Text style={styles.modalInfoLabel}>Radius Geofence:</Text>
                  <Text style={styles.modalInfoValue}>{lab.radius || 30} meter</Text>
                </View>

                <View style={styles.modalInfoRow}>
                  <Text style={styles.modalInfoLabel}>Jarak Saat Ini:</Text>
                  <Text
                    style={[
                      styles.modalInfoValue,
                      {
                        color:
                          isWithinRadius !== null
                            ? isWithinRadius
                              ? '#16A34A'
                              : '#E11D48'
                            : '#1E293B',
                      },
                    ]}
                  >
                    {distance !== null ? `${distance} m` : 'Belum terdeteksi'}{' '}
                    {isWithinRadius !== null
                      ? isWithinRadius
                        ? '(Dalam Radius)'
                        : '(Di Luar Radius)'
                      : ''}
                  </Text>
                </View>

                {ongoingAssistant ? (
                  <View style={styles.modalInfoRow}>
                    <Text style={styles.modalInfoLabel}>Asisten Jaga:</Text>
                    <Text style={styles.modalInfoValue}>
                      {ongoingAssistant.name}
                    </Text>
                  </View>
                ) : null}
              </View>

              {/* Tombol Presensi praktikan */}
              {!isAssistant &&
              activity.ongoing?.session.status === 'OPEN' &&
              onNavigateToPresensi ? (
                <TouchableOpacity
                  style={styles.modalPresensiBtn}
                  onPress={() => {
                    setShowDetailModal(false);
                    onNavigateToPresensi(activity.ongoing!.session.id);
                  }}
                >
                  <Ionicons name="qr-code-outline" size={18} color="#FFFFFF" style={{ marginRight: 8 }} />
                  <Text style={styles.modalPresensiBtnText}>
                    Buka Halaman Presensi
                  </Text>
                </TouchableOpacity>
              ) : null}

              {/* Tombol Kelola untuk Asisten */}
              {isAssistant && onManageLab ? (
                <TouchableOpacity
                  style={styles.modalManageBtn}
                  onPress={() => {
                    setShowDetailModal(false);
                    onManageLab(lab);
                  }}
                >
                  <Ionicons name="settings-outline" size={18} color="#64102A" style={{ marginRight: 8 }} />
                  <Text style={styles.modalManageBtnText}>
                    Kelola Laboratorium
                  </Text>
                </TouchableOpacity>
              ) : null}
            </ScrollView>
          </Pressable>
        </Pressable>
      </Modal>
    </>
  );
}

const styles = StyleSheet.create({
  sheetCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 24,
    paddingHorizontal: 16,
    paddingTop: 8,
    paddingBottom: 16,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: -3 },
    shadowOpacity: 0.12,
    shadowRadius: 10,
    elevation: 8,
    borderWidth: 1,
    borderColor: '#F3E8E8',
  },
  dragHandleContainer: {
    alignItems: 'center',
    paddingVertical: 6,
  },
  dragHandle: {
    width: 38,
    height: 4,
    borderRadius: 2,
    backgroundColor: '#E2E8F0',
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 4,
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
    marginVertical: 12,
  },
  activityContainer: {
    gap: 8,
    marginBottom: 14,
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
  actionsRow: {
    flexDirection: 'row',
    gap: 12,
  },
  detailButton: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 11,
    borderRadius: 14,
    borderWidth: 1.5,
    borderColor: '#791636',
    backgroundColor: '#FFFFFF',
  },
  detailButtonText: {
    fontSize: 13,
    fontWeight: '700',
    color: '#791636',
  },
  navigasiButton: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 11,
    borderRadius: 14,
    backgroundColor: '#791636',
  },
  navigasiButtonText: {
    fontSize: 13,
    fontWeight: '700',
    color: '#FFFFFF',
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.5)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 20,
  },
  modalCard: {
    width: '100%',
    maxWidth: 360,
    backgroundColor: '#FFFFFF',
    borderRadius: 20,
    padding: 20,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.25,
    shadowRadius: 10,
    elevation: 10,
  },
  modalHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 16,
    paddingBottom: 10,
    borderBottomWidth: 1,
    borderBottomColor: '#F1E9E9',
  },
  modalTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  modalTitle: {
    fontSize: 16,
    fontWeight: '700',
    color: '#1E293B',
  },
  modalInfoSection: {
    gap: 10,
    marginBottom: 16,
  },
  modalInfoRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  modalInfoLabel: {
    fontSize: 13,
    color: '#64748B',
  },
  modalInfoValue: {
    fontSize: 13,
    fontWeight: '600',
    color: '#1E293B',
  },
  modalPresensiBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#791636',
    paddingVertical: 11,
    borderRadius: 12,
    marginTop: 8,
  },
  modalPresensiBtnText: {
    color: '#FFFFFF',
    fontSize: 13,
    fontWeight: '700',
  },
  modalManageBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1.5,
    borderColor: '#791636',
    backgroundColor: '#FFFFFF',
    paddingVertical: 11,
    borderRadius: 12,
    marginTop: 8,
  },
  modalManageBtnText: {
    color: '#791636',
    fontSize: 13,
    fontWeight: '700',
  },
});
