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
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { UserCoordinates } from '@/hooks/use-location';
import type { MapRoom } from '@/features/maps/room-map';

// LayoutAnimation sudah aktif bawaan di New Architecture (Android & iOS); pemanggilan
// UIManager.setLayoutAnimationEnabledExperimental tidak lagi diperlukan dan hanya memicu warning.

interface LabActivitySheetProps {
  room: MapRoom;
  /** Lokasi perangkat, dipakai sebagai titik awal rute Google Maps */
  userLocation: UserCoordinates | null;
}

/** Panel detail satu ruangan: nama, gedung, alamat, radius, kapasitas (dari rooms/{roomId}). */
export function LabActivitySheet({ room, userLocation }: LabActivitySheetProps) {
  const insets = useSafeAreaInsets();
  const [isExpanded, setIsExpanded] = useState(false);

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
        { paddingBottom: Math.max(insets.bottom, 24) },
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

      {/* Header: nama ruangan & gedung */}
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
          </View>
        </View>
      </View>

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
          </View>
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
