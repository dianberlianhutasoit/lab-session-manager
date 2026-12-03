import { Ionicons } from "@expo/vector-icons";
import { router, useLocalSearchParams } from "expo-router";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  Modal,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from "react-native";
import MapView, { Polyline, PROVIDER_GOOGLE, Region } from "react-native-maps";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { LabActivitySheet } from "@/components/maps/lab-activity-sheet";
import { LabMarker } from "@/components/maps/lab-marker";
import { MapFallbackList } from "@/components/maps/map-fallback-list";
import { UserMarker } from "@/components/maps/user-marker";
import { LaboraColors } from "@/constants/theme";
import { useSessionContext } from "@/context/session-context";
import {
  buildMapRooms,
  getRoomActivity,
  matchesRoomQuery,
  type MapRoom,
} from "@/features/maps/room-map";
import { useLocation } from "@/hooks/use-location";
import { useTheme } from "@/hooks/use-theme";
import { BatikBackground } from "@/components/common/batik-background";

const FOCUS_DELTA = 0.0035;

export default function MapsScreen() {
  const insets = useSafeAreaInsets();
  const theme = useTheme();
  const { rooms, labs, classes, sessions, schedules, users } = useSessionContext();
  // roomId dari detail sesi ("Lihat Lokasi Lab") untuk langsung fokus ke ruangan sesi
  const { roomId: roomIdParam } = useLocalSearchParams<{ roomId?: string }>();

  const mapRef = useRef<MapView | null>(null);

  // Hook Geolocation & WatchPosition (SRS-02 & SRS-09)
  const {
    location: userLocation,
    error: locationError,
    isLoading: isLocationLoading,
    permissionStatus,
    requestPermission,
  } = useLocation({
    autoWatch: true,
    distanceInterval: 5,
    timeInterval: 5000,
  });

  const mapsApiKey = process.env.EXPO_PUBLIC_GOOGLE_MAPS_API_KEY;
  const isMapKeyConfigured = Boolean(
    mapsApiKey &&
    mapsApiKey !== "NOT_CONFIGURED" &&
    mapsApiKey !== "YOUR_GOOGLE_MAPS_API_KEY" &&
    mapsApiKey !== "your_google_maps_api_key",
  );

  // Waktu acuan sesi berikutnya, diperbarui tiap menit
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 60_000);
    return () => clearInterval(timer);
  }, []);

  // Satu marker per ruangan (rooms), bukan per kelas
  const mapRooms = useMemo(
    () => buildMapRooms(rooms, labs, classes),
    [rooms, labs, classes],
  );

  const [selectedRoomId, setSelectedRoomId] = useState<string | null>(
    () => roomIdParam ?? null,
  );
  // Layar tab tetap ter-mount: parameter roomId baru (dari detail sesi lain) memilih ruangan itu
  const [handledRoomParam, setHandledRoomParam] = useState(roomIdParam);
  if (roomIdParam !== handledRoomParam) {
    setHandledRoomParam(roomIdParam);
    if (roomIdParam) setSelectedRoomId(roomIdParam);
  }

  const [viewMode, setViewMode] = useState<"map" | "list">(
    Platform.OS === "web" ? "list" : "map",
  );

  // Search & Filter state
  const [searchQuery, setSearchQuery] = useState("");
  const [filterBuilding, setFilterBuilding] = useState<string>("ALL");
  const [isFilterModalVisible, setIsFilterModalVisible] = useState(false);

  // Pilihan filter gedung dari data ruangan
  const buildingOptions = useMemo(
    () =>
      [...new Set(mapRooms.map((room) => room.building))].sort((a, b) =>
        a.localeCompare(b, "id"),
      ),
    [mapRooms],
  );

  // Ruangan sesuai pencarian (nama, gedung, alamat, kelas) dan filter gedung
  const filteredRooms = useMemo(
    () =>
      mapRooms.filter(
        (room) =>
          matchesRoomQuery(room, searchQuery) &&
          (filterBuilding === "ALL" || room.building === filterBuilding),
      ),
    [mapRooms, searchQuery, filterBuilding],
  );

  // Ruangan aktif untuk panel (cadangan: ruangan pertama hasil filter)
  const activeRoom =
    mapRooms.find((room) => room.id === selectedRoomId) ??
    filteredRooms[0] ??
    mapRooms[0] ??
    null;

  const getActivity = useCallback(
    (roomId: string) => getRoomActivity(roomId, sessions, schedules, now),
    [sessions, schedules, now],
  );

  // Region awal: ruangan dari parameter, atau ruangan pertama
  const defaultRegion: Region = useMemo(() => {
    const centerRoom =
      mapRooms.find((room) => room.id === roomIdParam) ?? mapRooms[0];
    if (centerRoom) {
      return {
        latitude: centerRoom.latitude,
        longitude: centerRoom.longitude,
        latitudeDelta: FOCUS_DELTA,
        longitudeDelta: FOCUS_DELTA,
      };
    }
    return {
      latitude: -7.048253449091173,
      longitude: 110.4408429769738,
      latitudeDelta: 0.005,
      longitudeDelta: 0.005,
    };
  }, [mapRooms, roomIdParam]);

  const [currentRegion, setCurrentRegion] = useState<Region>(defaultRegion);

  // Fokus kamera ke ruangan dari parameter (setelah data ruangan tersedia)
  const focusRoom = roomIdParam
    ? mapRooms.find((room) => room.id === roomIdParam)
    : undefined;
  useEffect(() => {
    if (!focusRoom) return;
    mapRef.current?.animateToRegion(
      {
        latitude: focusRoom.latitude,
        longitude: focusRoom.longitude,
        latitudeDelta: FOCUS_DELTA,
        longitudeDelta: FOCUS_DELTA,
      },
      500,
    );
  }, [focusRoom]);

  // Recenter map on user location or default lab
  const handleRecenter = useCallback(() => {
    if (userLocation) {
      mapRef.current?.animateToRegion(
        {
          latitude: userLocation.latitude,
          longitude: userLocation.longitude,
          latitudeDelta: 0.0035,
          longitudeDelta: 0.0035,
        },
        600,
      );
    } else if (activeRoom) {
      mapRef.current?.animateToRegion(
        {
          latitude: activeRoom.latitude,
          longitude: activeRoom.longitude,
          latitudeDelta: FOCUS_DELTA,
          longitudeDelta: FOCUS_DELTA,
        },
        600,
      );
    }
  }, [userLocation, activeRoom]);

  // Zoom controls (+ / -)
  const handleZoomIn = useCallback(() => {
    mapRef.current
      ?.getCamera()
      .then((camera) => {
        if (camera && typeof camera.zoom === "number") {
          mapRef.current?.animateCamera(
            { zoom: camera.zoom + 1 },
            { duration: 300 },
          );
        } else {
          const nextRegion = {
            ...currentRegion,
            latitudeDelta: currentRegion.latitudeDelta / 1.8,
            longitudeDelta: currentRegion.longitudeDelta / 1.8,
          };
          setCurrentRegion(nextRegion);
          mapRef.current?.animateToRegion(nextRegion, 300);
        }
      })
      .catch(() => {
        const nextRegion = {
          ...currentRegion,
          latitudeDelta: currentRegion.latitudeDelta / 1.8,
          longitudeDelta: currentRegion.longitudeDelta / 1.8,
        };
        setCurrentRegion(nextRegion);
        mapRef.current?.animateToRegion(nextRegion, 300);
      });
  }, [currentRegion]);

  const handleZoomOut = useCallback(() => {
    mapRef.current
      ?.getCamera()
      .then((camera) => {
        if (camera && typeof camera.zoom === "number") {
          mapRef.current?.animateCamera(
            { zoom: Math.max(1, camera.zoom - 1) },
            { duration: 300 },
          );
        } else {
          const nextRegion = {
            ...currentRegion,
            latitudeDelta: currentRegion.latitudeDelta * 1.8,
            longitudeDelta: currentRegion.longitudeDelta * 1.8,
          };
          setCurrentRegion(nextRegion);
          mapRef.current?.animateToRegion(nextRegion, 300);
        }
      })
      .catch(() => {
        const nextRegion = {
          ...currentRegion,
          latitudeDelta: currentRegion.latitudeDelta * 1.8,
          longitudeDelta: currentRegion.longitudeDelta * 1.8,
        };
        setCurrentRegion(nextRegion);
        mapRef.current?.animateToRegion(nextRegion, 300);
      });
  }, [currentRegion]);

  // Handle marker selection
  const handleSelectRoom = useCallback((room: MapRoom) => {
    setSelectedRoomId(room.id);
    mapRef.current?.animateToRegion(
      {
        latitude: room.latitude,
        longitude: room.longitude,
        latitudeDelta: FOCUS_DELTA,
        longitudeDelta: FOCUS_DELTA,
      },
      500,
    );
  }, []);

  const handleNavigateToPresensi = (sessionId: string) => {
    router.push({
      pathname: "/praktikan/presensi",
      params: { sessionId },
    } as any);
  };

  // Sesi berlangsung & berikutnya di ruangan aktif (semua kelas)
  const activeRoomActivity = useMemo(() => {
    if (!activeRoom) return { ongoing: null, next: null };
    return getActivity(activeRoom.id);
  }, [activeRoom, getActivity]);

  const isMapPlatformAvailable = Platform.OS !== "web";

  return (
    <View style={[styles.container, { backgroundColor: theme.background }]}>
      {/* ================= 1. HEADER SEAMLESS BATIK ================= */}
      <View
        style={[
          styles.headerBackground,
          { paddingTop: Math.max(insets.top, 20) + 10 },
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

          <Text style={styles.headerTitle}>Maps</Text>

          <View style={styles.headerRightPlaceholder} />
        </View>
      </View>

      {/* ================= 2. SUBHEADER: PETA LABORATORIUM & SEARCH/FILTER ================= */}
      <View style={styles.subHeaderContainer}>
        {/* Search & Filter Row */}
        <View style={styles.searchFilterRow}>
          {/* Search Box */}
          <View style={styles.searchBox}>
            <Ionicons
              name="search"
              size={17}
              color="#8E7F7F"
              style={styles.searchIcon}
            />
            <TextInput
              style={styles.searchInput}
              placeholder="Cari ruangan, gedung, atau kelas"
              placeholderTextColor="#8E7F7F"
              value={searchQuery}
              onChangeText={setSearchQuery}
            />
            {searchQuery.length > 0 ? (
              <TouchableOpacity
                onPress={() => setSearchQuery("")}
                hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
              >
                <Ionicons name="close-circle" size={16} color="#8E7F7F" />
              </TouchableOpacity>
            ) : null}
          </View>

          {/* Filter Button */}
          <TouchableOpacity
            style={[
              styles.filterButton,
              filterBuilding !== "ALL" && styles.filterButtonActive,
            ]}
            onPress={() => setIsFilterModalVisible(true)}
            activeOpacity={0.7}
          >
            <Ionicons
              name="funnel-outline"
              size={14}
              color={filterBuilding !== "ALL" ? "#64102A" : "#1E293B"}
              style={{ marginRight: 4 }}
            />
            <Text
              style={[
                styles.filterButtonText,
                filterBuilding !== "ALL" && styles.filterButtonTextActive,
              ]}
            >
              Filter
            </Text>
            <Ionicons
              name="chevron-down"
              size={13}
              color={filterBuilding !== "ALL" ? "#64102A" : "#1E293B"}
              style={{ marginLeft: 2 }}
            />
          </TouchableOpacity>
        </View>

        {/* Warning Banner untuk Izin Lokasi / GPS bila ada error */}
        {locationError && permissionStatus !== "granted" ? (
          <View style={styles.warningBanner}>
            <Text style={styles.warningBannerText}>⚠️ {locationError}</Text>
            <Pressable
              style={styles.permissionActionBtn}
              onPress={requestPermission}
            >
              <Text style={styles.permissionActionText}>Izinkan Lokasi</Text>
            </Pressable>
          </View>
        ) : null}
      </View>

      {/* ================= 3. MAP CANVAS & CONTROLS ================= */}
      <View style={styles.content}>
        {viewMode === "map" && isMapPlatformAvailable ? (
          <View style={StyleSheet.absoluteFill}>
            <MapView
              ref={mapRef}
              style={StyleSheet.absoluteFill}
              provider={Platform.OS === "android" ? PROVIDER_GOOGLE : undefined}
              initialRegion={defaultRegion}
              onRegionChangeComplete={(region) => setCurrentRegion(region)}
              showsUserLocation={false}
              showsMyLocationButton={false}
              showsCompass={false}
            >
              {/* Satu marker per ruangan */}
              {filteredRooms.map((room) => (
                <LabMarker
                  key={room.id}
                  room={room}
                  isSelected={activeRoom?.id === room.id}
                  hasOngoingOpenSession={getActivity(room.id).ongoing !== null}
                  onPress={() => handleSelectRoom(room)}
                />
              ))}

              {/* Marker Posisi Pengguna */}
              {userLocation ? <UserMarker location={userLocation} /> : null}

              {/* Polyline Rute Navigasi */}
              {activeRoom && userLocation ? (
                <Polyline
                  coordinates={[
                    {
                      latitude: userLocation.latitude,
                      longitude: userLocation.longitude,
                    },
                    {
                      latitude: activeRoom.latitude,
                      longitude: activeRoom.longitude,
                    },
                  ]}
                  strokeColor={LaboraColors.primary}
                  strokeWidth={3}
                  lineDashPattern={[6, 4]}
                />
              ) : null}
            </MapView>

            {/* Floating Control: Recenter Button (Top Right) */}
            <View style={styles.topRightControls}>
              <TouchableOpacity
                style={styles.recenterButton}
                onPress={handleRecenter}
                activeOpacity={0.8}
              >
                {isLocationLoading ? (
                  <ActivityIndicator size="small" color="#64102A" />
                ) : (
                  <Ionicons name="locate-outline" size={22} color="#1E293B" />
                )}
              </TouchableOpacity>
            </View>

            {/* Floating Control: Zoom In / Out Pill (Bottom Right above Sheet) */}
            <View style={styles.zoomControlsContainer}>
              <TouchableOpacity
                style={styles.zoomButton}
                onPress={handleZoomIn}
                activeOpacity={0.7}
              >
                <Ionicons name="add" size={20} color="#1E293B" />
              </TouchableOpacity>
              <View style={styles.zoomDivider} />
              <TouchableOpacity
                style={styles.zoomButton}
                onPress={handleZoomOut}
                activeOpacity={0.7}
              >
                <Ionicons name="remove" size={20} color="#1E293B" />
              </TouchableOpacity>
            </View>

            {/* Floating Bottom Card */}
            {activeRoom ? (
              <View style={styles.bottomSheetWrapper}>
                <LabActivitySheet
                  key={activeRoom.id}
                  room={activeRoom}
                  activity={activeRoomActivity}
                  userLocation={userLocation}
                  users={users}
                  now={now}
                  onNavigateToPresensi={handleNavigateToPresensi}
                />
              </View>
            ) : null}
          </View>
        ) : (
          /* Fallback List View */
          <MapFallbackList
            rooms={filteredRooms}
            selectedRoomId={activeRoom?.id || null}
            onSelectRoom={(room) => {
              setSelectedRoomId(room.id);
              if (isMapPlatformAvailable) {
                setViewMode("map");
                handleSelectRoom(room);
              }
            }}
            getRoomActivity={getActivity}
            userLocation={userLocation}
            isMapAvailable={isMapPlatformAvailable}
            onRetryMap={() => setViewMode("map")}
          />
        )}
      </View>

      {/* ================= 4. FILTER MODAL ================= */}
      <Modal
        visible={isFilterModalVisible}
        transparent
        animationType="fade"
        onRequestClose={() => setIsFilterModalVisible(false)}
      >
        <Pressable
          style={styles.filterModalOverlay}
          onPress={() => setIsFilterModalVisible(false)}
        >
          <View style={styles.filterModalCard}>
            <View style={styles.filterModalHeader}>
              <Text style={styles.filterModalTitle}>Filter Laboratorium</Text>
              <TouchableOpacity
                onPress={() => setIsFilterModalVisible(false)}
                hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
              >
                <Ionicons name="close" size={20} color="#64748B" />
              </TouchableOpacity>
            </View>

            <Text style={styles.filterSectionLabel}>Pilih Gedung</Text>
            {["ALL", ...buildingOptions].map(
              (building) => (
                <TouchableOpacity
                  key={building}
                  style={[
                    styles.filterOptionItem,
                    filterBuilding === building &&
                      styles.filterOptionItemActive,
                  ]}
                  onPress={() => {
                    setFilterBuilding(building);
                    setIsFilterModalVisible(false);
                  }}
                >
                  <Text
                    style={[
                      styles.filterOptionText,
                      filterBuilding === building &&
                        styles.filterOptionTextActive,
                    ]}
                  >
                    {building === "ALL" ? "Semua Gedung" : building}
                  </Text>
                  {filterBuilding === building ? (
                    <Ionicons name="checkmark" size={18} color="#64102A" />
                  ) : null}
                </TouchableOpacity>
              ),
            )}
          </View>
        </Pressable>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  headerBackground: {
    backgroundColor: "#64102A",
    paddingBottom: 16,
    paddingHorizontal: 20,
    overflow: "hidden",
  },
  headerContentRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  backButton: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: "center",
    justifyContent: "center",
  },
  headerTitle: {
    fontSize: 18,
    fontWeight: "700",
    color: "#FFFFFF",
    textAlign: "center",
  },
  headerRightPlaceholder: {
    width: 36,
    height: 36,
  },
  subHeaderContainer: {
    backgroundColor: "#FFFFFF",
    paddingHorizontal: 16,
    paddingTop: 12,
    paddingBottom: 12,
    borderBottomWidth: 1,
    borderBottomColor: "#F1E9E9",
    zIndex: 10,
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.05,
    shadowRadius: 3,
    elevation: 3,
  },
  subHeaderTitleRow: {
    flexDirection: "row",
    alignItems: "center",
    marginBottom: 10,
  },
  subHeaderTitle: {
    fontSize: 18,
    fontWeight: "700",
    color: "#64102A",
  },
  searchFilterRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  searchBox: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "#FFFFFF",
    borderWidth: 1,
    borderColor: "#E2E8F0",
    borderRadius: 22,
    paddingHorizontal: 12,
    height: 40,
  },
  searchIcon: {
    marginRight: 6,
  },
  searchInput: {
    flex: 1,
    fontSize: 12.5,
    color: "#1E293B",
    paddingVertical: 0,
  },
  filterButton: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "#FFFFFF",
    borderWidth: 1,
    borderColor: "#E2E8F0",
    borderRadius: 20,
    paddingHorizontal: 12,
    height: 40,
  },
  filterButtonActive: {
    borderColor: "#64102A",
    backgroundColor: "#FDF2F4",
  },
  filterButtonText: {
    fontSize: 12.5,
    fontWeight: "600",
    color: "#1E293B",
  },
  filterButtonTextActive: {
    color: "#64102A",
  },
  warningBanner: {
    backgroundColor: "#FEF2F2",
    borderColor: "#FCA5A5",
    borderWidth: 1,
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 6,
    marginTop: 8,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
  },
  warningBannerText: {
    fontSize: 11,
    color: "#B91C1C",
    flex: 1,
  },
  permissionActionBtn: {
    backgroundColor: "#B91C1C",
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 6,
  },
  permissionActionText: {
    color: "#ffffff",
    fontSize: 10,
    fontWeight: "700",
  },
  content: {
    flex: 1,
    position: "relative",
  },
  topRightControls: {
    position: "absolute",
    top: 14,
    right: 14,
    zIndex: 20,
  },
  recenterButton: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: "#FFFFFF",
    alignItems: "center",
    justifyContent: "center",
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.18,
    shadowRadius: 4,
    elevation: 4,
    borderWidth: 1,
    borderColor: "#E2E8F0",
  },
  zoomControlsContainer: {
    position: "absolute",
    right: 14,
    bottom: 160,
    width: 40,
    backgroundColor: "#FFFFFF",
    borderRadius: 12,
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.18,
    shadowRadius: 4,
    elevation: 4,
    borderWidth: 1,
    borderColor: "#E2E8F0",
    zIndex: 20,
    overflow: "hidden",
  },
  zoomButton: {
    height: 40,
    alignItems: "center",
    justifyContent: "center",
  },
  zoomDivider: {
    height: 1,
    backgroundColor: "#E2E8F0",
  },
  bottomSheetWrapper: {
    position: "absolute",
    left: 0,
    right: 0,
    bottom: 0,
    zIndex: 30,
  },
  filterModalOverlay: {
    flex: 1,
    backgroundColor: "rgba(0,0,0,0.4)",
    justifyContent: "center",
    alignItems: "center",
    padding: 24,
  },
  filterModalCard: {
    width: "100%",
    maxWidth: 320,
    backgroundColor: "#FFFFFF",
    borderRadius: 18,
    padding: 16,
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.2,
    shadowRadius: 8,
    elevation: 8,
  },
  filterModalHeader: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    marginBottom: 12,
  },
  filterModalTitle: {
    fontSize: 16,
    fontWeight: "700",
    color: "#1E293B",
  },
  filterSectionLabel: {
    fontSize: 12,
    fontWeight: "600",
    color: "#64748B",
    marginBottom: 8,
  },
  filterOptionItem: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingVertical: 10,
    paddingHorizontal: 8,
    borderRadius: 8,
  },
  filterOptionItemActive: {
    backgroundColor: "#FDF2F4",
  },
  filterOptionText: {
    fontSize: 13,
    color: "#1E293B",
  },
  filterOptionTextActive: {
    color: "#64102A",
    fontWeight: "700",
  },
});
