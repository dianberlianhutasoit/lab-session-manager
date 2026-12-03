import { Ionicons } from "@expo/vector-icons";
import * as Location from "expo-location";
import { Stack, useLocalSearchParams, useRouter } from "expo-router";
import { StatusBar } from "expo-status-bar";
import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  Animated,
  Easing,
  Modal,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { formatDistance, getLabLocationForRoom } from "@/constants/lab-location";
import { useAuth } from "@/context/auth-context";
import { useSessionContext } from "@/context/session-context";
import { distanceInMeters, findLabForRoom } from "@/utils/attendance-location";
import { BatikBackground } from "@/components/common/batik-background";

// Safe wrapper untuk expo-camera agar aplikasi tidak crash jika native module belum dikompilasi
let CameraViewComponent: any = null;
let useCameraPermissionsHook: () => [any, () => Promise<{ granted: boolean }>] = () => [
  null,
  async () => ({ granted: false }),
];
let isNativeCameraAvailable = false;

try {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const ExpoCamera = require("expo-camera");
  if (ExpoCamera && ExpoCamera.CameraView) {
    CameraViewComponent = ExpoCamera.CameraView;
    useCameraPermissionsHook = ExpoCamera.useCameraPermissions || useCameraPermissionsHook;
    isNativeCameraAvailable = true;
  }
} catch {
  isNativeCameraAvailable = false;
}

const COLOR_MAROON = "#64102A";
const COLOR_BG = "#FDFBF9";
const COLOR_TEXT_PRIMARY = "#0F172A";
const COLOR_TEXT_SECONDARY = "#64748B";
const COLOR_BORDER = "#E2E8F0";

function formatDateIndo(dateStr?: string): string {
  if (!dateStr) return "Selasa, 21 Jan 2025";
  const dateObj = new Date(dateStr);
  if (isNaN(dateObj.getTime())) return dateStr;
  const days = ["Minggu", "Senin", "Selasa", "Rabu", "Kamis", "Jumat", "Sabtu"];
  const months = [
    "Jan", "Feb", "Mar", "Apr", "Mei", "Jun",
    "Jul", "Agu", "Sep", "Okt", "Nov", "Des",
  ];
  const dayName = days[dateObj.getDay()];
  const dayNum = dateObj.getDate();
  const monthName = months[dateObj.getMonth()];
  const year = dateObj.getFullYear();
  return `${dayName}, ${dayNum} ${monthName} ${year}`;
}

function formatTime(timeStr?: string): string {
  if (!timeStr) return "-";
  return timeStr.replace(":", ".");
}

export default function ScanPresensiScreen() {
  const router = useRouter();
  const safeAreaInsets = useSafeAreaInsets();
  const params = useLocalSearchParams<{ id?: string; sessionId?: string }>();
  const targetSessionId = params.sessionId || params.id;

  const {
    sessions,
    schedules,
    attendance,
    recordAttendance,
    labs,
  } = useSessionContext();
  const { profile } = useAuth();

  // State hardware & scanner
  const [gpsLoading, setGpsLoading] = useState(true);
  const [permissionStatus, setPermissionStatus] = useState<
    Location.PermissionStatus | "undetermined"
  >("undetermined");
  const [gpsServicesEnabled, setGpsServicesEnabled] = useState(true);
  const [currentCoords, setCurrentCoords] = useState<{
    latitude: number;
    longitude: number;
    accuracy: number | null;
  } | null>(null);

  const [cameraPermission, requestCameraPermission] = useCameraPermissionsHook();
  const [isCameraActive, setIsCameraActive] = useState(false);
  const [torchOn, setTorchOn] = useState(false);
  const [cameraFacingBack, setCameraFacingBack] = useState(true);
  const [isScanning, setIsScanning] = useState(false);
  const [showManualModal, setShowManualModal] = useState(false);
  const [manualCode, setManualCode] = useState("");
  const [submittingManual, setSubmittingManual] = useState(false);

  // Animasi Laser Scanner
  const [scanLineAnim] = useState(() => new Animated.Value(0));

  useEffect(() => {
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(scanLineAnim, {
          toValue: 1,
          duration: 1800,
          easing: Easing.inOut(Easing.quad),
          useNativeDriver: true,
        }),
        Animated.timing(scanLineAnim, {
          toValue: 0,
          duration: 1800,
          easing: Easing.inOut(Easing.quad),
          useNativeDriver: true,
        }),
      ])
    );
    loop.start();
    return () => loop.stop();
  }, [scanLineAnim]);

  // Temukan sesi aktif atau yang diteruskan dari id
  const session = useMemo(() => {
    if (targetSessionId) {
      const match = sessions.find((s) => s.id === targetSessionId);
      if (match) return match;
    }
    return sessions.find((s) => s.status === "OPEN") || sessions[0];
  }, [sessions, targetSessionId]);

  const schedule = useMemo(() => {
    if (!session) return undefined;
    return schedules.find((sch) => sch.id === session.scheduleId);
  }, [session, schedules]);

  const practitioner = profile;
  const attendanceRecord = useMemo(() => {
    if (!session || !practitioner) return undefined;
    return attendance.find(
      (a) => a.sessionId === session.id && a.userId === practitioner.id
    );
  }, [session, practitioner, attendance]);

  // Validasi Lokasi Lab & Radius
  const sessionLabId = session?.labId;
  const lab = useMemo(() => sessionLabId
    ? labs.find(item => item.id === sessionLabId)
    : findLabForRoom(labs, schedule?.room), [labs, schedule?.room, sessionLabId]);
  const pinned = session?.snapshot ?? session?.geofenceSnapshot;
  const labConfig = useMemo(() => getLabLocationForRoom(schedule?.room), [schedule?.room]);

  const targetCoords = useMemo(() => {
    if (pinned) return { latitude: pinned.latitude, longitude: pinned.longitude };
    if (lab) return { latitude: lab.latitude, longitude: lab.longitude };
    return { latitude: labConfig.latitude, longitude: labConfig.longitude };
  }, [lab, labConfig, pinned]);

  const maxRadius = pinned?.radiusMeters ?? (lab?.radius || labConfig.radiusMeters || 30);

  // Inisialisasi pengambilan lokasi real dari GPS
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
        if (isMounted) setGpsServicesEnabled(false);
      } finally {
        if (isMounted) setGpsLoading(false);
      }
    })();

    return () => {
      isMounted = false;
    };
  }, []);

  const fetchLocation = useCallback(async () => {
    setGpsLoading(true);
    try {
      const services = await Location.hasServicesEnabledAsync();
      setGpsServicesEnabled(services);
      if (!services) return;

      const { status } = await Location.requestForegroundPermissionsAsync();
      setPermissionStatus(status);
      if (status !== Location.PermissionStatus.GRANTED) return;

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

  // Status GPS & Radius
  const isGpsActive =
    permissionStatus === Location.PermissionStatus.GRANTED &&
    gpsServicesEnabled &&
    currentCoords !== null;

  const distance = useMemo(() => {
    if (!currentCoords) return null;
    return distanceInMeters(
      currentCoords.latitude,
      currentCoords.longitude,
      targetCoords.latitude,
      targetCoords.longitude,
      false
    );
  }, [currentCoords, targetCoords]);

  const isWithinRadius = (!session?.labId || Boolean(pinned || (lab && !lab.roomId))) &&
    distance !== null && distance <= maxRadius;
  const isOpen = session?.status === "OPEN";
  const hasAttended = attendanceRecord !== undefined;

  // Eksekusi Scan Presensi (Buka Kamera atau Tutup)
  const handleStartScan = async () => {
    if (hasAttended) {
      Alert.alert("Informasi Presensi", "Anda sudah melakukan presensi pada sesi praktikum ini.");
      return;
    }

    if (!isOpen) {
      Alert.alert(
        "Sesi Ditutup",
        "Sesi praktikum ini belum dibuka atau telah ditutup oleh asisten laboratorium."
      );
      return;
    }

    if (!isGpsActive) {
      Alert.alert(
        "GPS Belum Aktif",
        "Aktifkan GPS dan izinkan akses lokasi perangkat untuk memvalidasi presensi.",
        [
          { text: "Batal", style: "cancel" },
          { text: "Coba Lagi", onPress: fetchLocation },
        ]
      );
      return;
    }

    if (!isWithinRadius) {
      Alert.alert(
        "Di Luar Radius Laboratorium",
        `Anda berjarak ${distance !== null ? formatDistance(distance) : "-"} dari ${schedule?.room || "laboratorium"}. Maksimal radius yang diizinkan adalah ${maxRadius} meter.`
      );
      return;
    }

    // Jika modul kamera native belum tersedia di runtime binary APK saat ini
    if (!isNativeCameraAvailable) {
      if (!session || !practitioner) return;
      Alert.alert(
        "Kamera Fisik Belum Tersedia di APK Ini",
        "Modul native 'expo-camera' baru saja ditambahkan ke proyek dan memerlukan kompilasi ulang (rebuild APK) agar hardware kamera dapat dibuka.\n\nApakah Anda ingin menjalankan simulasi scan presensi untuk pengujian?",
        [
          { text: "Batal", style: "cancel" },
          {
            text: "Coba Simulasi Scan",
            onPress: async () => {
              setIsScanning(true);
              try {
                await new Promise((resolve) => setTimeout(resolve, 1000));
                const success = await recordAttendance(
                  session.id,
                  practitioner.id,
                  new Date().toISOString(),
                  {
                    latitude: currentCoords?.latitude || targetCoords.latitude,
                    longitude: currentCoords?.longitude || targetCoords.longitude,
                    distanceMeters: distance || 0,
                    method: "QR",
                    qrCodeToken: `QR-${session.id}`,
                  }
                );

                if (success) {
                  Alert.alert(
                    "Presensi Berhasil!",
                    `Presensi sesi "${schedule?.title || "Praktikum"}" berhasil dicatat (Mode Simulasi).`,
                    [
                      {
                        text: "Lihat Detail",
                        onPress: () => router.replace(`/praktikan/${session.id}` as any),
                      },
                      {
                        text: "Selesai",
                        style: "cancel",
                      },
                    ]
                  );
                } else {
                  Alert.alert("Gagal", "Gagal menyimpan presensi.");
                }
              } catch {
                Alert.alert("Gagal", "Terjadi kesalahan saat memproses presensi.");
              } finally {
                setIsScanning(false);
              }
            },
          },
        ]
      );
      return;
    }

    // Jika kamera sedang terbuka, tekan tombol ini untuk menutup kamera
    if (isCameraActive) {
      setIsCameraActive(false);
      return;
    }

    // Cek dan minta izin akses kamera perangkat
    if (!cameraPermission?.granted) {
      const permissionResult = await requestCameraPermission();
      if (!permissionResult.granted) {
        Alert.alert(
          "Izin Kamera Diperlukan",
          "Aplikasi membutuhkan izin akses kamera untuk memindai QR Code presensi. Silakan aktifkan izin kamera di pengaturan perangkat Anda."
        );
        return;
      }
    }

    // Buka kamera perangkat untuk memindai
    setIsCameraActive(true);
  };

  // Callback ketika kamera mendeteksi QR Code secara live
  const handleBarcodeScanned = async ({ data }: { data: string }) => {
    if (isScanning || hasAttended) return;
    setIsScanning(true);

    try {
      if (!session || !practitioner) return;

      const success = await recordAttendance(
        session.id,
        practitioner.id,
        new Date().toISOString(),
        {
          latitude: currentCoords?.latitude || targetCoords.latitude,
          longitude: currentCoords?.longitude || targetCoords.longitude,
          distanceMeters: distance || 0,
          method: "QR",
          qrCodeToken: data || `QR-${session.id}`,
        }
      );

      if (success) {
        setIsCameraActive(false);
        Alert.alert(
          "Presensi Berhasil!",
          `Presensi sesi "${schedule?.title || "Praktikum"}" berhasil dicatat melalui scan QR Code.`,
          [
            {
              text: "Lihat Detail",
              onPress: () => router.replace(`/praktikan/${session.id}` as any),
            },
            {
              text: "Selesai",
              style: "cancel",
            },
          ]
        );
      } else {
        Alert.alert("Gagal", "QR Code tidak valid atau presensi gagal dicatat.");
      }
    } catch {
      Alert.alert("Gagal", "Terjadi kesalahan saat memproses presensi.");
    } finally {
      setIsScanning(false);
    }
  };

  // Eksekusi Submit Kode Manual
  const handleSubmitManualCode = async () => {
    const trimmed = manualCode.trim().toUpperCase();
    if (trimmed.length < 3) {
      Alert.alert("Kode Tidak Valid", "Silakan masukkan kode sesi manual yang valid (minimal 3 karakter).");
      return;
    }

    if (!session || !practitioner) return;

    setSubmittingManual(true);
    try {
      const success = await recordAttendance(
        session.id,
        practitioner.id,
        new Date().toISOString(),
        {
          latitude: currentCoords?.latitude || targetCoords.latitude,
          longitude: currentCoords?.longitude || targetCoords.longitude,
          distanceMeters: distance || 0,
          method: "MANUAL",
          qrCodeToken: trimmed,
        }
      );

      setShowManualModal(false);
      setManualCode("");

      if (success) {
        Alert.alert(
          "Presensi Berhasil!",
          `Presensi sesi "${schedule?.title || "Praktikum"}" berhasil dicatat melalui kode manual (${trimmed}).`,
          [
            {
              text: "Lihat Detail",
              onPress: () => router.replace(`/praktikan/${session.id}` as any),
            },
            {
              text: "Selesai",
              style: "cancel",
            },
          ]
        );
      } else {
        Alert.alert("Gagal", "Kode manual tidak cocok atau presensi gagal dicatat.");
      }
    } catch {
      Alert.alert("Gagal", "Terjadi kesalahan koneksi saat memverifikasi kode manual.");
    } finally {
      setSubmittingManual(false);
    }
  };

  const translateYScan = useMemo(
    () =>
      scanLineAnim.interpolate({
        inputRange: [0, 1],
        outputRange: [0, 175],
      }),
    [scanLineAnim]
  );

  return (
    <View style={styles.screen}>
      <StatusBar style="light" />
      <Stack.Screen options={{ headerShown: false }} />

      {/* ================= 1. HEADER SEAMLESS BATIK LABORA ================= */}
      <View
        style={[
          styles.headerBackground,
          { paddingTop: Math.max(safeAreaInsets.top, 20) + 10 },
        ]}
      >
        <BatikBackground />

        <View style={styles.headerContent}>
          <TouchableOpacity
            onPress={() => {
              if (router.canGoBack()) {
                router.back();
              } else {
                router.replace("/praktikan" as any);
              }
            }}
            style={styles.backButton}
            hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}
            activeOpacity={0.7}
          >
            <Ionicons name="arrow-back" size={24} color="#FFFFFF" />
          </TouchableOpacity>

          {/* Center Labora Brand Logo & Title */}
          <View style={styles.headerCenterLogo}>
            <Text style={styles.headerBrandTitle}>Presensi</Text>
          </View>

          <View style={styles.headerPlaceholder} />
        </View>
      </View>

      {/* ================= 2. BODY KONTEN ================= */}
      <ScrollView
        contentContainerStyle={[
          styles.scrollContent,
          { paddingBottom: Math.max(safeAreaInsets.bottom, 20) + 70 },
        ]}
        showsVerticalScrollIndicator={false}
      >

        {/* ================= KARTU INFO PRAKTIKUM ================= */}
        <View style={styles.courseCard}>
          <View style={styles.courseHeaderRow}>
            {/* Icon Database / Lab */}
            <View style={styles.courseIconBox}>
              <Ionicons name="server" size={22} color="#FFFFFF" />
            </View>

            <View style={styles.courseTitleCol}>
              <Text style={styles.courseTitleText} numberOfLines={1}>
                {schedule?.title || "Praktikum Basis Data"}
              </Text>
              <Text style={styles.courseSessionText}>
                {schedule?.sessionNumber != null
                  ? `Pertemuan ke-${schedule.sessionNumber}`
                  : "Pertemuan ke-5"}
              </Text>
            </View>

            {/* Status Pill: OPEN / CLOSED */}
            {isOpen ? (
              <View style={styles.badgeOpen}>
                <Text style={styles.badgeOpenText}>OPEN</Text>
              </View>
            ) : (
              <View style={styles.badgeClosed}>
                <Text style={styles.badgeClosedText}>CLOSED</Text>
              </View>
            )}
          </View>

          {/* 4 Detail Metadata Praktikum */}
          <View style={styles.metaGrid}>
            <View style={styles.metaItemRow}>
              <Ionicons name="calendar-outline" size={13} color="#64748B" />
              <Text style={styles.metaText} numberOfLines={1}>
                {formatDateIndo(schedule?.date)}
              </Text>
            </View>

            <View style={styles.metaItemRow}>
              <Ionicons name="time-outline" size={13} color="#64748B" />
              <Text style={styles.metaText} numberOfLines={1}>
                {schedule?.startTime && schedule?.endTime
                  ? `${formatTime(schedule.startTime)}–${formatTime(schedule.endTime)} WIB`
                  : "13.00–15.00 WIB"}
              </Text>
            </View>

            <View style={styles.metaItemRow}>
              <Ionicons name="location-outline" size={13} color="#64748B" />
              <Text style={styles.metaText} numberOfLines={1}>
                {schedule?.room || "Lab. Basis Data (D.203)"}
              </Text>
            </View>

            <View style={styles.metaItemRow}>
              <Ionicons name="people-outline" size={13} color="#64748B" />
              <Text style={styles.metaText} numberOfLines={1}>
                {schedule?.className || "IF-2A"}
              </Text>
            </View>
          </View>
        </View>

        {/* ================= 3 STATUS INDICATOR PILLS ================= */}
        <View style={styles.statusPillsRow}>
          {/* 1. GPS Status */}
          <View
            style={[
              styles.statusPill,
              !isGpsActive && !gpsLoading && styles.statusPillError,
            ]}
          >
            <Ionicons
              name="navigate-outline"
              size={12}
              color={gpsLoading ? "#D97706" : isGpsActive ? "#16A34A" : "#DC2626"}
            />
            <Text
              style={[
                styles.statusPillText,
                !isGpsActive && !gpsLoading && styles.statusPillTextError,
              ]}
              numberOfLines={1}
            >
              GPS: {gpsLoading ? "Cek..." : isGpsActive ? "Aktif" : "Nonaktif"}
            </Text>
            <Ionicons
              name={
                gpsLoading
                  ? "time-outline"
                  : isGpsActive
                  ? "checkmark-circle"
                  : "close-circle"
              }
              size={13}
              color={gpsLoading ? "#D97706" : isGpsActive ? "#16A34A" : "#DC2626"}
            />
          </View>

          {/* 2. Lokasi Radius Status */}
          <View
            style={[
              styles.statusPill,
              !isWithinRadius && styles.statusPillError,
            ]}
          >
            <Ionicons
              name="location-outline"
              size={12}
              color={isWithinRadius ? "#16A34A" : "#DC2626"}
            />
            <Text
              style={[
                styles.statusPillText,
                !isWithinRadius && styles.statusPillTextError,
              ]}
              numberOfLines={1}
            >
              {isWithinRadius ? "Dalam Radius" : "Di Luar Radius"}
            </Text>
            <Ionicons
              name={isWithinRadius ? "checkmark-circle" : "close-circle"}
              size={13}
              color={isWithinRadius ? "#16A34A" : "#DC2626"}
            />
          </View>

          {/* 3. Kamera Status */}
          <View
            style={[
              styles.statusPill,
              !cameraPermission?.granted && isNativeCameraAvailable && styles.statusPillWarning,
            ]}
          >
            <Ionicons
              name="camera-outline"
              size={12}
              color={
                !isNativeCameraAvailable
                  ? "#16A34A"
                  : isCameraActive || cameraPermission?.granted
                  ? "#16A34A"
                  : "#D97706"
              }
            />
            <Text
              style={[
                styles.statusPillText,
                !cameraPermission?.granted && isNativeCameraAvailable && styles.statusPillTextWarning,
              ]}
              numberOfLines={1}
            >
              Kamera: {!isNativeCameraAvailable ? "Siap" : isCameraActive ? "Aktif" : cameraPermission?.granted ? "Siap" : "Perlu Izin"}
            </Text>
            <Ionicons
              name={
                !isNativeCameraAvailable
                  ? "checkmark-circle"
                  : isCameraActive || cameraPermission?.granted
                  ? "checkmark-circle"
                  : "alert-circle"
              }
              size={13}
              color={
                !isNativeCameraAvailable
                  ? "#16A34A"
                  : isCameraActive || cameraPermission?.granted
                  ? "#16A34A"
                  : "#D97706"
              }
            />
          </View>
        </View>

        {/* ================= CAMERA / SCANNER VIEWPORT CARD ================= */}
        <View style={styles.cameraViewportCard}>
          {isCameraActive && CameraViewComponent ? (
            /* Kamera Aktif Perangkat (Live Stream View) */
            <CameraViewComponent
              style={StyleSheet.absoluteFill}
              facing={cameraFacingBack ? "back" : "front"}
              enableTorch={torchOn}
              barcodeScannerSettings={{
                barcodeTypes: ["qr"],
              }}
              onBarcodeScanned={isScanning ? undefined : handleBarcodeScanned}
            />
          ) : (
            /* Lab Standby Simulation Texture saat kamera belum dibuka */
            <View style={styles.cameraViewportBg}>
              <View style={styles.acrylicStandee}>
                {/* Standee Header */}
                <View style={styles.standeeHeader}>
                  <Ionicons name="flask" size={12} color="#FFFFFF" />
                  <Text style={styles.standeeBrandText}>Labora</Text>
                </View>

                {/* QR Code Matrix Display */}
                <View style={styles.qrMatrixContainer}>
                  <View style={styles.qrRow}>
                    <View style={styles.qrEye}><View style={styles.qrEyePupil} /></View>
                    <View style={styles.qrDotGroup} />
                    <View style={styles.qrEye}><View style={styles.qrEyePupil} /></View>
                  </View>
                  <View style={styles.qrRowMiddle}>
                    <View style={styles.qrCenterPattern} />
                    <View style={styles.qrCenterDot} />
                    <View style={styles.qrCenterPattern} />
                  </View>
                  <View style={styles.qrRow}>
                    <View style={styles.qrEye}><View style={styles.qrEyePupil} /></View>
                    <View style={styles.qrDotGroupSmall} />
                    <View style={styles.qrDotSingle} />
                  </View>
                </View>

                {/* Standee Footer */}
                <Text style={styles.standeeFooterText}>Presensi Praktikum</Text>
              </View>
            </View>
          )}

          {/* Viewfinder Frame dengan 4 Corner Brackets & Laser Scanner Overlay - Tepat di Tengah Card */}
          <View style={styles.viewfinderContainer} pointerEvents="none">
            <View style={styles.viewfinderFrame}>
              <View style={[styles.cornerBracket, styles.bracketTopLeft]} />
              <View style={[styles.cornerBracket, styles.bracketTopRight]} />
              <View style={[styles.cornerBracket, styles.bracketBottomLeft]} />
              <View style={[styles.cornerBracket, styles.bracketBottomRight]} />

              {/* Animated Horizontal Laser Scanner Line */}
              <Animated.View
                style={[
                  styles.laserScannerLine,
                  {
                    transform: [{ translateY: translateYScan }],
                  },
                ]}
              >
                <View style={styles.laserBeamCenter} />
              </Animated.View>
            </View>
          </View>

          {/* Top Floating Instruction Pill */}
          <View style={styles.floatingTopPill}>
            <Ionicons name="qr-code-outline" size={14} color="#FFFFFF" />
            <Text style={styles.floatingTopText}>
              {!isNativeCameraAvailable
                ? 'Tekan "Mulai Scan" untuk simulasi presensi'
                : isCameraActive
                ? "Arahkan kamera ke QR Code sesi"
                : 'Tekan "Mulai Scan" untuk membuka kamera'}
            </Text>
          </View>

          {/* Bottom Left: Flashlight Button */}
          <TouchableOpacity
            style={[
              styles.floatingCircleBtn,
              styles.btnFlashlight,
              torchOn && styles.floatingCircleBtnActive,
            ]}
            onPress={() => setTorchOn(!torchOn)}
            activeOpacity={0.75}
          >
            <Ionicons
              name={torchOn ? "flashlight" : "flashlight-outline"}
              size={20}
              color={torchOn ? "#FACC15" : "#FFFFFF"}
            />
          </TouchableOpacity>

          {/* Bottom Right: Flip Camera Button */}
          <TouchableOpacity
            style={[styles.floatingCircleBtn, styles.btnFlipCamera]}
            onPress={() => setCameraFacingBack(!cameraFacingBack)}
            activeOpacity={0.75}
          >
            <Ionicons name="camera-reverse-outline" size={20} color="#FFFFFF" />
          </TouchableOpacity>
        </View>

        {/* ================= 1. KARTU VALIDASI LOKASI & RADAR (SESUAI REFERENSI) ================= */}
        <View
          style={[
            styles.radarCard,
            !isWithinRadius && isGpsActive && styles.radarCardOutOfRadius,
            !isGpsActive && styles.radarCardNoGps,
          ]}
        >
          <View style={styles.radarCardTopRow}>
            {/* Visual Radar Konsentris dengan Pin Lokasi */}
            <View style={styles.radarGraphicBox}>
              <View
                style={[
                  styles.radarOuterRing,
                  !isWithinRadius && isGpsActive && styles.radarOuterRingRed,
                  !isGpsActive && styles.radarOuterRingMuted,
                ]}
              >
                <View
                  style={[
                    styles.radarMiddleRing,
                    !isWithinRadius && isGpsActive && styles.radarMiddleRingRed,
                    !isGpsActive && styles.radarMiddleRingMuted,
                  ]}
                >
                  <View
                    style={[
                      styles.radarCenterCircle,
                      !isWithinRadius && isGpsActive && styles.radarCenterCircleRed,
                      !isGpsActive && styles.radarCenterCircleMuted,
                    ]}
                  >
                    <Ionicons name="location" size={17} color="#FFFFFF" />
                  </View>
                </View>
              </View>
            </View>

            {/* Header Keterangan Radius & Status Badge */}
            <View style={styles.radarContentCol}>
              <Text style={styles.radarHeaderTitle}>
                {!isGpsActive
                  ? "Menunggu sinyal lokasi GPS..."
                  : isWithinRadius
                  ? "Anda berada dalam radius"
                  : "Anda berada di luar radius"}
              </Text>

              <View
                style={[
                  styles.radiusStatusBadge,
                  !isWithinRadius && isGpsActive && styles.radiusStatusBadgeRed,
                  !isGpsActive && styles.radiusStatusBadgeMuted,
                ]}
              >
                <Ionicons
                  name={
                    !isGpsActive
                      ? "time-outline"
                      : isWithinRadius
                      ? "checkmark"
                      : "close"
                  }
                  size={14}
                  color={
                    !isGpsActive
                      ? "#D97706"
                      : isWithinRadius
                      ? "#15803D"
                      : "#DC2626"
                  }
                />
                <Text
                  style={[
                    styles.radiusStatusBadgeText,
                    !isWithinRadius && isGpsActive && styles.radiusStatusBadgeTextRed,
                    !isGpsActive && styles.radiusStatusBadgeTextMuted,
                  ]}
                >
                  {!isGpsActive
                    ? "Cek GPS"
                    : isWithinRadius
                    ? "Dalam Radius"
                    : "Di Luar Radius"}
                </Text>
              </View>
            </View>
          </View>

          {/* Garis Pemisah */}
          <View style={styles.radarCardDivider} />

          {/* 2 Metrik Kolom: Jarak dari Lab vs Radius Diizinkan */}
          <View style={styles.radarMetricsRow}>
            <View style={styles.radarMetricCol}>
              <Text style={styles.radarMetricLabel}>Jarak dari Lab</Text>
              <Text style={styles.radarMetricValue}>
                {distance !== null
                  ? `${Math.round(distance)} meter`
                  : gpsLoading
                  ? "Menghitung..."
                  : "-"}
              </Text>
            </View>

            <View style={styles.radarMetricDividerVertical} />

            <View style={styles.radarMetricCol}>
              <Text style={styles.radarMetricLabel}>Radius Diizinkan</Text>
              <Text style={styles.radarMetricValue}>≤ {maxRadius} meter</Text>
            </View>
          </View>
        </View>

        {/* ================= ACTION BUTTONS ================= */}
        <View style={styles.actionButtonsContainer}>
          {/* 1. Tombol Mulai Scan / Tutup Kamera */}
          <TouchableOpacity
            style={[
              styles.btnPrimaryScan,
              hasAttended && styles.btnPrimaryDisabled,
              isCameraActive && { backgroundColor: "#9F1239" },
            ]}
            onPress={handleStartScan}
            disabled={isScanning}
            activeOpacity={0.85}
          >
            {isScanning ? (
              <ActivityIndicator size="small" color="#FFFFFF" />
            ) : (
              <>
                <Ionicons
                  name={isCameraActive ? "close-circle-outline" : "scan-outline"}
                  size={20}
                  color="#FFFFFF"
                />
                <Text style={styles.btnPrimaryText}>
                  {hasAttended
                    ? "Sudah Presensi"
                    : isCameraActive
                    ? "Tutup Kamera"
                    : "Mulai Scan"}
                </Text>
              </>
            )}
          </TouchableOpacity>

          {/* 2. Tombol Masukkan Kode Manual */}
          <TouchableOpacity
            style={styles.btnSecondaryManual}
            onPress={() => setShowManualModal(true)}
            activeOpacity={0.8}
          >
            <Ionicons name="keypad-outline" size={19} color={COLOR_MAROON} />
            <Text style={styles.btnSecondaryText}>Masukkan Kode Manual</Text>
          </TouchableOpacity>
        </View>
      </ScrollView>

      {/* ================= MODAL MASUKKAN KODE MANUAL ================= */}
      <Modal
        visible={showManualModal}
        transparent
        animationType="fade"
        onRequestClose={() => setShowManualModal(false)}
      >
        <TouchableOpacity
          style={styles.modalOverlay}
          activeOpacity={1}
          onPress={() => setShowManualModal(false)}
        >
          <View
            style={styles.manualModalCard}
            onStartShouldSetResponder={() => true}
          >
            <View style={styles.manualModalHeader}>
              <View style={styles.manualModalIconCircle}>
                <Ionicons name="keypad" size={22} color={COLOR_MAROON} />
              </View>
              <Text style={styles.manualModalTitle}>Masukkan Kode Manual</Text>
              <Text style={styles.manualModalSub}>
                Ketikkan kode sesi 6 karakter yang diberikan oleh asisten
                praktikum.
              </Text>
            </View>

            <TextInput
              style={styles.manualInput}
              placeholder="CONTOH: PRK-01"
              placeholderTextColor="#94A3B8"
              value={manualCode}
              onChangeText={setManualCode}
              autoCapitalize="characters"
              maxLength={12}
              autoCorrect={false}
            />

            <View style={styles.manualModalActions}>
              <TouchableOpacity
                style={styles.btnModalCancel}
                onPress={() => {
                  setShowManualModal(false);
                  setManualCode("");
                }}
              >
                <Text style={styles.btnModalCancelText}>Batal</Text>
              </TouchableOpacity>

              <TouchableOpacity
                style={[
                  styles.btnModalSubmit,
                  submittingManual && styles.btnModalSubmitDisabled,
                ]}
                onPress={handleSubmitManualCode}
                disabled={submittingManual}
              >
                {submittingManual ? (
                  <ActivityIndicator size="small" color="#FFFFFF" />
                ) : (
                  <Text style={styles.btnModalSubmitText}>Verifikasi</Text>
                )}
              </TouchableOpacity>
            </View>
          </View>
        </TouchableOpacity>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: COLOR_BG,
  },
  scrollContent: {
    paddingHorizontal: 16,
    paddingTop: 14,
  },

  /* ================= 1. HEADER ================= */
  headerBackground: {
    width: "100%",
    backgroundColor: COLOR_MAROON,
    paddingHorizontal: 16,
    paddingBottom: 16,
    position: "relative",
    overflow: "hidden",
  },
  headerContent: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  backButton: {
    padding: 6,
  },
  headerCenterLogo: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  headerBrandTitle: {
    fontSize: 19,
    fontWeight: "700",
    color: "#FFFFFF",
    letterSpacing: 0.4,
  },
  headerPlaceholder: {
    width: 36,
  },

  /* ================= PAGE TITLE ================= */
  pageTitleRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    marginBottom: 12,
  },
  pageTitleText: {
    fontSize: 20,
    fontWeight: "800",
    color: COLOR_MAROON,
    letterSpacing: 0.2,
  },

  /* ================= KARTU INFO PRAKTIKUM ================= */
  courseCard: {
    backgroundColor: "#FFFFFF",
    borderRadius: 16,
    padding: 14,
    borderWidth: 1,
    borderColor: COLOR_BORDER,
    marginBottom: 10,
    shadowColor: "#0F172A",
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.04,
    shadowRadius: 6,
    elevation: 2,
  },
  courseHeaderRow: {
    flexDirection: "row",
    alignItems: "center",
  },
  courseIconBox: {
    width: 42,
    height: 42,
    borderRadius: 12,
    backgroundColor: COLOR_MAROON,
    alignItems: "center",
    justifyContent: "center",
    marginRight: 12,
  },
  courseTitleCol: {
    flex: 1,
  },
  courseTitleText: {
    fontSize: 15,
    fontWeight: "700",
    color: COLOR_TEXT_PRIMARY,
  },
  courseSessionText: {
    fontSize: 12,
    color: COLOR_TEXT_SECONDARY,
    marginTop: 2,
  },
  badgeOpen: {
    backgroundColor: "#DCFCE7",
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 12,
  },
  badgeOpenText: {
    fontSize: 11,
    fontWeight: "800",
    color: "#16A34A",
  },
  badgeClosed: {
    backgroundColor: "#F1F5F9",
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 12,
  },
  badgeClosedText: {
    fontSize: 11,
    fontWeight: "700",
    color: "#64748B",
  },
  metaGrid: {
    flexDirection: "row",
    flexWrap: "wrap",
    marginTop: 12,
    paddingTop: 10,
    borderTopWidth: 1,
    borderTopColor: "#F1F5F9",
    rowGap: 8,
  },
  metaItemRow: {
    width: "50%",
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    paddingRight: 6,
  },
  metaText: {
    fontSize: 11,
    color: "#475569",
    fontWeight: "500",
  },

  /* ================= 3 STATUS INDICATOR PILLS ================= */
  statusPillsRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: 12,
    gap: 6,
  },
  statusPill: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "#F0FDF4",
    borderWidth: 1,
    borderColor: "#BBF7D0",
    borderRadius: 20,
    paddingVertical: 7,
    paddingHorizontal: 4,
    gap: 4,
  },
  statusPillError: {
    backgroundColor: "#FEF2F2",
    borderColor: "#FECACA",
  },
  statusPillWarning: {
    backgroundColor: "#FFFBEB",
    borderColor: "#FDE68A",
  },
  statusPillText: {
    fontSize: 10,
    fontWeight: "600",
    color: "#166534",
  },
  statusPillTextError: {
    color: "#991B1B",
  },
  statusPillTextWarning: {
    color: "#92400E",
  },

  /* ================= CAMERA / SCANNER VIEWPORT CARD ================= */
  cameraViewportCard: {
    width: "100%",
    height: 310,
    borderRadius: 20,
    overflow: "hidden",
    position: "relative",
    backgroundColor: "#0F172A",
    marginBottom: 12,
  },
  cameraViewportBg: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "#1E293B",
  },

  /* Viewfinder Centered Overlay & Frame with 4 Corners */
  viewfinderContainer: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    alignItems: "center",
    justifyContent: "center",
    zIndex: 10,
  },
  viewfinderFrame: {
    width: 200,
    height: 200,
    position: "relative",
  },
  cornerBracket: {
    position: "absolute",
    width: 24,
    height: 24,
    borderColor: "#FFFFFF",
  },
  bracketTopLeft: {
    top: 0,
    left: 0,
    borderTopWidth: 3.5,
    borderLeftWidth: 3.5,
    borderTopLeftRadius: 8,
  },
  bracketTopRight: {
    top: 0,
    right: 0,
    borderTopWidth: 3.5,
    borderRightWidth: 3.5,
    borderTopRightRadius: 8,
  },
  bracketBottomLeft: {
    bottom: 0,
    left: 0,
    borderBottomWidth: 3.5,
    borderLeftWidth: 3.5,
    borderBottomLeftRadius: 8,
  },
  bracketBottomRight: {
    bottom: 0,
    right: 0,
    borderBottomWidth: 3.5,
    borderRightWidth: 3.5,
    borderBottomRightRadius: 8,
  },

  /* Standee Display */
  acrylicStandee: {
    width: 140,
    height: 165,
    backgroundColor: "#FFFFFF",
    borderRadius: 12,
    borderWidth: 1.5,
    borderColor: "#E2E8F0",
    alignItems: "center",
    overflow: "hidden",
    shadowColor: "#000000",
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.15,
    shadowRadius: 8,
    elevation: 4,
  },
  standeeHeader: {
    width: "100%",
    backgroundColor: COLOR_MAROON,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    paddingVertical: 5,
    gap: 4,
  },
  standeeBrandText: {
    fontSize: 11,
    fontWeight: "700",
    color: "#FFFFFF",
  },
  qrMatrixContainer: {
    width: 100,
    height: 100,
    marginTop: 8,
    backgroundColor: "#FFFFFF",
    padding: 6,
    justifyContent: "space-between",
  },
  qrRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
  },
  qrRowMiddle: {
    flexDirection: "row",
    justifyContent: "space-around",
    alignItems: "center",
    marginVertical: 4,
  },
  qrEye: {
    width: 24,
    height: 24,
    borderWidth: 3,
    borderColor: "#0F172A",
    borderRadius: 3,
    alignItems: "center",
    justifyContent: "center",
  },
  qrEyePupil: {
    width: 10,
    height: 10,
    backgroundColor: "#0F172A",
  },
  qrDotGroup: {
    width: 14,
    height: 14,
    backgroundColor: "#0F172A",
    borderRadius: 2,
  },
  qrDotGroupSmall: {
    width: 10,
    height: 10,
    backgroundColor: "#0F172A",
  },
  qrDotSingle: {
    width: 8,
    height: 8,
    backgroundColor: "#0F172A",
  },
  qrCenterPattern: {
    width: 16,
    height: 16,
    borderWidth: 2,
    borderColor: "#0F172A",
  },
  qrCenterDot: {
    width: 12,
    height: 12,
    backgroundColor: "#0F172A",
  },
  standeeFooterText: {
    fontSize: 9,
    fontWeight: "700",
    color: COLOR_MAROON,
    marginTop: 6,
  },

  /* Laser Scanner Line */
  laserScannerLine: {
    position: "absolute",
    left: 10,
    right: 10,
    top: 20,
    height: 2.5,
    backgroundColor: "#F43F5E",
    shadowColor: "#F43F5E",
    shadowOffset: { width: 0, height: 0 },
    shadowOpacity: 0.9,
    shadowRadius: 5,
    elevation: 3,
  },
  laserBeamCenter: {
    width: "100%",
    height: "100%",
    backgroundColor: "#FB7185",
  },

  /* Floating Controls */
  floatingTopPill: {
    position: "absolute",
    top: 14,
    alignSelf: "center",
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    backgroundColor: "rgba(15, 23, 42, 0.72)",
    paddingHorizontal: 14,
    paddingVertical: 6,
    borderRadius: 18,
    borderWidth: 0.5,
    borderColor: "rgba(255, 255, 255, 0.2)",
  },
  floatingTopText: {
    fontSize: 12,
    color: "#FFFFFF",
    fontWeight: "500",
  },
  floatingCircleBtn: {
    position: "absolute",
    bottom: 14,
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: "rgba(15, 23, 42, 0.65)",
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 0.5,
    borderColor: "rgba(255, 255, 255, 0.25)",
  },
  floatingCircleBtnActive: {
    backgroundColor: "rgba(250, 204, 21, 0.3)",
    borderColor: "#FACC15",
  },
  btnFlashlight: {
    left: 16,
  },
  btnFlipCamera: {
    right: 16,
  },

  /* ================= 1. KARTU VALIDASI LOKASI RADAR ================= */
  radarCard: {
    backgroundColor: "#F0FDF4",
    borderWidth: 1,
    borderColor: "#BBF7D0",
    borderRadius: 16,
    padding: 14,
    marginBottom: 16,
    shadowColor: "#166534",
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.05,
    shadowRadius: 6,
    elevation: 2,
  },
  radarCardOutOfRadius: {
    backgroundColor: "#FEF2F2",
    borderColor: "#FECDD3",
  },
  radarCardNoGps: {
    backgroundColor: "#FFFBEB",
    borderColor: "#FDE68A",
  },
  radarCardTopRow: {
    flexDirection: "row",
    alignItems: "center",
  },
  radarGraphicBox: {
    width: 60,
    height: 60,
    alignItems: "center",
    justifyContent: "center",
    marginRight: 12,
  },
  radarOuterRing: {
    width: 58,
    height: 58,
    borderRadius: 29,
    backgroundColor: "rgba(187, 247, 208, 0.5)",
    alignItems: "center",
    justifyContent: "center",
  },
  radarOuterRingRed: {
    backgroundColor: "rgba(254, 205, 211, 0.5)",
  },
  radarOuterRingMuted: {
    backgroundColor: "rgba(253, 230, 138, 0.5)",
  },
  radarMiddleRing: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: "#BBF7D0",
    alignItems: "center",
    justifyContent: "center",
  },
  radarMiddleRingRed: {
    backgroundColor: "#FECDD3",
  },
  radarMiddleRingMuted: {
    backgroundColor: "#FDE68A",
  },
  radarCenterCircle: {
    width: 28,
    height: 28,
    borderRadius: 14,
    backgroundColor: "#16A34A",
    alignItems: "center",
    justifyContent: "center",
  },
  radarCenterCircleRed: {
    backgroundColor: "#DC2626",
  },
  radarCenterCircleMuted: {
    backgroundColor: "#D97706",
  },
  radarContentCol: {
    flex: 1,
  },
  radarHeaderTitle: {
    fontSize: 13,
    color: "#334155",
    fontWeight: "500",
    marginBottom: 4,
  },
  radiusStatusBadge: {
    alignSelf: "flex-start",
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "#DCFCE7",
    paddingHorizontal: 10,
    paddingVertical: 3,
    borderRadius: 12,
    gap: 4,
  },
  radiusStatusBadgeRed: {
    backgroundColor: "#FEE2E2",
  },
  radiusStatusBadgeMuted: {
    backgroundColor: "#FEF3C7",
  },
  radiusStatusBadgeText: {
    fontSize: 12,
    fontWeight: "800",
    color: "#15803D",
  },
  radiusStatusBadgeTextRed: {
    color: "#DC2626",
  },
  radiusStatusBadgeTextMuted: {
    color: "#B45309",
  },
  radarCardDivider: {
    height: 1,
    backgroundColor: "rgba(187, 247, 208, 0.8)",
    marginVertical: 12,
  },
  radarMetricsRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-around",
  },
  radarMetricCol: {
    flex: 1,
    alignItems: "center",
  },
  radarMetricLabel: {
    fontSize: 12,
    color: "#64748B",
    marginBottom: 2,
  },
  radarMetricValue: {
    fontSize: 16,
    fontWeight: "800",
    color: "#0F172A",
  },
  radarMetricDividerVertical: {
    width: 1,
    height: 28,
    backgroundColor: "#CBD5E1",
  },

  /* ================= ACTION BUTTONS ================= */
  actionButtonsContainer: {
    gap: 10,
  },
  btnPrimaryScan: {
    height: 48,
    borderRadius: 14,
    backgroundColor: COLOR_MAROON,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    shadowColor: COLOR_MAROON,
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.2,
    shadowRadius: 6,
    elevation: 3,
  },
  btnPrimaryDisabled: {
    opacity: 0.7,
  },
  btnPrimaryText: {
    fontSize: 15,
    fontWeight: "700",
    color: "#FFFFFF",
  },
  btnSecondaryManual: {
    height: 48,
    borderRadius: 14,
    backgroundColor: "#FFFFFF",
    borderWidth: 1.5,
    borderColor: COLOR_MAROON,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
  },
  btnSecondaryText: {
    fontSize: 15,
    fontWeight: "700",
    color: COLOR_MAROON,
  },

  /* ================= MODAL KODE MANUAL ================= */
  modalOverlay: {
    flex: 1,
    backgroundColor: "rgba(15, 23, 42, 0.6)",
    justifyContent: "center",
    alignItems: "center",
    paddingHorizontal: 24,
  },
  manualModalCard: {
    width: "100%",
    maxWidth: 360,
    backgroundColor: "#FFFFFF",
    borderRadius: 20,
    padding: 20,
    alignItems: "center",
    shadowColor: "#000000",
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.15,
    shadowRadius: 16,
    elevation: 6,
  },
  manualModalHeader: {
    alignItems: "center",
    marginBottom: 16,
  },
  manualModalIconCircle: {
    width: 48,
    height: 48,
    borderRadius: 24,
    backgroundColor: "#FDF2F4",
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 10,
  },
  manualModalTitle: {
    fontSize: 17,
    fontWeight: "700",
    color: COLOR_TEXT_PRIMARY,
  },
  manualModalSub: {
    fontSize: 12,
    color: COLOR_TEXT_SECONDARY,
    textAlign: "center",
    marginTop: 4,
    lineHeight: 17,
  },
  manualInput: {
    width: "100%",
    height: 48,
    borderWidth: 1.5,
    borderColor: COLOR_MAROON,
    borderRadius: 12,
    fontSize: 16,
    fontWeight: "700",
    textAlign: "center",
    letterSpacing: 2,
    color: COLOR_TEXT_PRIMARY,
    backgroundColor: "#FFF9FA",
    marginBottom: 18,
  },
  manualModalActions: {
    flexDirection: "row",
    width: "100%",
    gap: 10,
  },
  btnModalCancel: {
    flex: 1,
    height: 44,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: COLOR_BORDER,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "#FFFFFF",
  },
  btnModalCancelText: {
    fontSize: 14,
    fontWeight: "600",
    color: COLOR_TEXT_SECONDARY,
  },
  btnModalSubmit: {
    flex: 1,
    height: 44,
    borderRadius: 12,
    backgroundColor: COLOR_MAROON,
    alignItems: "center",
    justifyContent: "center",
  },
  btnModalSubmitDisabled: {
    opacity: 0.6,
  },
  btnModalSubmitText: {
    fontSize: 14,
    fontWeight: "700",
    color: "#FFFFFF",
  },
});
