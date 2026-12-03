import React from 'react';
import { View, StyleSheet, Text } from 'react-native';
import { Marker, Circle } from 'react-native-maps';
import { Ionicons } from '@expo/vector-icons';
import type { MapRoom } from '@/features/maps/room-map';

interface LabMarkerProps {
  room: MapRoom;
  isSelected: boolean;
  hasOngoingOpenSession: boolean;
  onPress: () => void;
}

/** Marker satu ruangan; lingkaran radius presensi tampil saat ruangan dipilih. */
export const LabMarker = React.memo(function LabMarker({
  room,
  isSelected,
  hasOngoingOpenSession,
  onPress,
}: LabMarkerProps) {
  return (
    <>
      {isSelected ? (
        <Circle
          center={{
            latitude: room.latitude,
            longitude: room.longitude,
          }}
          radius={room.radiusMeters}
          fillColor="rgba(244, 63, 94, 0.16)"
          strokeColor="rgba(244, 63, 94, 0.45)"
          strokeWidth={1.5}
        />
      ) : null}

      <Marker
        coordinate={{
          latitude: room.latitude,
          longitude: room.longitude,
        }}
        anchor={{ x: 0.5, y: 1 }}
        onPress={onPress}
      >
        <View style={styles.markerContainer}>
          {/* Label Badge */}
          <View
            style={[
              styles.labelBadge,
              isSelected ? styles.labelBadgeSelected : styles.labelBadgeNormal,
            ]}
          >
            <Text
              style={[
                styles.labelText,
                isSelected ? styles.labelTextSelected : styles.labelTextNormal,
              ]}
              numberOfLines={1}
            >
              {room.name}
            </Text>
            {/* Titik hijau: ada sesi yang sedang dibuka di ruangan ini */}
            {hasOngoingOpenSession ? <View style={styles.liveDot} /> : null}
          </View>

          {/* Pin Icon with Teardrop Shape */}
          <View style={styles.pinWrapper}>
            <View
              style={[
                styles.pinCircle,
                isSelected && styles.pinCircleSelected,
              ]}
            >
              <Ionicons name="flask" size={14} color="#FFFFFF" />
            </View>
            <View
              style={[
                styles.pinTip,
                isSelected && styles.pinTipSelected,
              ]}
            />
          </View>
        </View>
      </Marker>
    </>
  );
});

const styles = StyleSheet.create({
  markerContainer: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  liveDot: {
    width: 7,
    height: 7,
    borderRadius: 3.5,
    backgroundColor: '#16A34A',
    marginLeft: 4,
  },
  labelBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 12,
    marginBottom: 4,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.18,
    shadowRadius: 2,
    elevation: 3,
  },
  labelBadgeNormal: {
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#E2E8F0',
  },
  labelBadgeSelected: {
    backgroundColor: '#64102A',
    borderWidth: 1,
    borderColor: '#4A0E17',
  },
  labelText: {
    fontSize: 10,
    fontWeight: '700',
  },
  labelTextNormal: {
    color: '#1E293B',
  },
  labelTextSelected: {
    color: '#FFFFFF',
  },
  pinWrapper: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  pinCircle: {
    width: 28,
    height: 28,
    borderRadius: 14,
    backgroundColor: '#64102A',
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1.5,
    borderColor: '#FFFFFF',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.25,
    shadowRadius: 2.5,
    elevation: 4,
  },
  pinCircleSelected: {
    backgroundColor: '#791636',
    transform: [{ scale: 1.1 }],
  },
  pinTip: {
    width: 0,
    height: 0,
    backgroundColor: 'transparent',
    borderStyle: 'solid',
    borderLeftWidth: 5,
    borderRightWidth: 5,
    borderBottomWidth: 0,
    borderTopWidth: 7,
    borderLeftColor: 'transparent',
    borderRightColor: 'transparent',
    borderTopColor: '#64102A',
    marginTop: -2,
  },
  pinTipSelected: {
    borderTopColor: '#791636',
  },
});
