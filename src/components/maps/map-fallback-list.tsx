import React, { useState, useMemo } from 'react';
import {
  View,
  StyleSheet,
  ScrollView,
  Pressable,
  TextInput,
  Linking,
} from 'react-native';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import type { UserCoordinates } from '@/hooks/use-location';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { matchesRoomQuery, type MapRoom } from '@/features/maps/room-map';

interface MapFallbackListProps {
  rooms: MapRoom[];
  selectedRoomId: string | null;
  onSelectRoom: (room: MapRoom) => void;
  userLocation: UserCoordinates | null;
  onRetryMap?: () => void;
  isMapAvailable?: boolean;
}

/** Daftar ruangan (pengganti peta di web atau saat peta tidak tersedia). */
export function MapFallbackList({
  rooms,
  selectedRoomId,
  onSelectRoom,
  userLocation,
  onRetryMap,
  isMapAvailable = true,
}: MapFallbackListProps) {
  const theme = useTheme();
  const [searchQuery, setSearchQuery] = useState('');

  const filteredRooms = useMemo(
    () => rooms.filter((room) => matchesRoomQuery(room, searchQuery)),
    [rooms, searchQuery]
  );

  return (
    <View style={styles.container}>
      {/* Search Bar */}
      <View style={[styles.searchBox, { backgroundColor: theme.backgroundElement, borderColor: '#CBD5E1' }]}>
        <ThemedText style={styles.searchIcon}>🔍</ThemedText>
        <TextInput
          style={[styles.searchInput, { color: theme.text }]}
          placeholder="Cari ruangan, gedung, atau kelas..."
          placeholderTextColor={theme.textSecondary}
          value={searchQuery}
          onChangeText={setSearchQuery}
        />
        {searchQuery ? (
          <Pressable onPress={() => setSearchQuery('')}>
            <ThemedText type="small" themeColor="textSecondary">✕</ThemedText>
          </Pressable>
        ) : null}
      </View>

      {/* Info Banner jika fallback aktif */}
      <View style={[styles.infoBanner, { backgroundColor: theme.backgroundElement }]}>
        <ThemedText type="small" themeColor="textSecondary">
          📋 Daftar Ruangan Laboratorium
        </ThemedText>
        {isMapAvailable && onRetryMap ? (
          <Pressable onPress={onRetryMap} style={styles.retryBtn}>
            <ThemedText type="smallBold" style={{ color: '#0284C7' }}>
              🗺️ Tampilkan Peta
            </ThemedText>
          </Pressable>
        ) : null}
      </View>

      {/* Daftar Laboratorium */}
      <ScrollView style={styles.list} showsVerticalScrollIndicator={false}>
        {filteredRooms.length === 0 ? (
          <ThemedView style={[styles.emptyBox, { borderColor: '#E2E8F0' }]}>
            <ThemedText style={styles.emptyIcon}>🏢</ThemedText>
            <ThemedText type="smallBold" style={styles.emptyTitle}>
              Ruangan Tidak Ditemukan
            </ThemedText>
            <ThemedText type="small" themeColor="textSecondary" style={styles.emptySubtitle}>
              {searchQuery
                ? <>Tidak ada ruangan yang cocok dengan kata kunci &quot;{searchQuery}&quot;.</>
                : 'Belum ada ruangan aktif.'}
            </ThemedText>
          </ThemedView>
        ) : (
          filteredRooms.map((room) => {
            const isSelected = selectedRoomId === room.id;

            return (
              <Pressable
                key={room.id}
                style={({ pressed }) => [
                  styles.card,
                  {
                    backgroundColor: theme.backgroundElement,
                    borderColor: isSelected ? '#0284C7' : '#E2E8F0',
                    borderWidth: isSelected ? 2 : 1,
                  },
                  pressed && { opacity: 0.8 },
                ]}
                onPress={() => onSelectRoom(room)}
              >
                <View style={styles.cardHeader}>
                  <View style={styles.cardTitleArea}>
                    <ThemedText type="smallBold" style={styles.cardLabName}>
                      {room.name}
                    </ThemedText>
                    <ThemedText
                      type="small"
                      themeColor="textSecondary"
                      style={styles.cardBuilding}
                    >
                      🏢 {room.building}
                    </ThemedText>
                  </View>

                  <View style={styles.badgeRadius}>
                    <ThemedText type="small" themeColor="textSecondary">
                      R: {room.radiusMeters}m
                    </ThemedText>
                  </View>
                </View>

                {/* Alamat / koordinat */}
                <View style={styles.footerRow}>
                  <ThemedText type="small" themeColor="textSecondary" style={styles.coordsText} numberOfLines={1}>
                    {room.address ? `📍 ${room.address}` : `🌐 ${room.latitude.toFixed(4)}, ${room.longitude.toFixed(4)}`}
                  </ThemedText>

                  <Pressable
                    style={styles.directRouteBtn}
                    onPress={() => {
                      const originParam = userLocation
                        ? `&origin=${userLocation.latitude},${userLocation.longitude}`
                        : '';
                      Linking.openURL(
                        `https://www.google.com/maps/dir/?api=1${originParam}&destination=${room.latitude},${room.longitude}`
                      );
                    }}
                  >
                    <ThemedText style={styles.directRouteBtnText}>🧭 Buka Rute</ThemedText>
                  </Pressable>
                </View>
              </Pressable>
            );
          })
        )}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    padding: Spacing.two,
  },
  searchBox: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 8,
    marginBottom: Spacing.one,
    gap: 8,
  },
  searchIcon: {
    fontSize: 14,
  },
  searchInput: {
    flex: 1,
    fontSize: 14,
    padding: 0,
  },
  infoBanner: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 8,
    marginBottom: Spacing.one,
  },
  retryBtn: {
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 6,
  },
  list: {
    flex: 1,
  },
  card: {
    borderRadius: 12,
    padding: 12,
    marginBottom: 8,
  },
  cardHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    marginBottom: 6,
  },
  cardTitleArea: {
    flex: 1,
  },
  cardLabName: {
    fontSize: 15,
  },
  cardBuilding: {
    fontSize: 12,
    marginTop: 2,
  },
  badgeRadius: {
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 6,
    backgroundColor: 'rgba(0,0,0,0.04)',
  },
  footerRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginTop: 2,
  },
  coordsText: {
    fontSize: 10,
    flexShrink: 1,
    marginRight: 6,
  },
  emptyBox: {
    padding: 24,
    borderRadius: 12,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 20,
    gap: 6,
  },
  emptyIcon: {
    fontSize: 32,
  },
  emptyTitle: {
    fontSize: 16,
  },
  emptySubtitle: {
    fontSize: 12,
    textAlign: 'center',
  },
  directRouteBtn: {
    backgroundColor: '#0284C7',
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 6,
  },
  directRouteBtnText: {
    color: '#FFFFFF',
    fontSize: 11,
    fontWeight: '700',
  },
});
