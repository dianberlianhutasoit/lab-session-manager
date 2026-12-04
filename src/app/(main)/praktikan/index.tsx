import React, { useEffect, useMemo, useState } from 'react';
import { Redirect, Stack, useRouter, type Href } from 'expo-router';
import {
  Dimensions,
  NativeScrollEvent,
  NativeSyntheticEvent,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { StatusBar } from 'expo-status-bar';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import Svg, { Circle } from 'react-native-svg';
import type { Schedule, Session } from '@/types';
import { useSessionContext } from '@/context/session-context';
import { useAuth } from '@/context/auth-context';
import { BatikBackground } from '@/components/common/batik-background';
import {
  addDaysToDateKey,
  findMyAttendance,
  findSessionRoom,
  getClassTitle,
  getMeetingLabel,
  getMyAttendanceStatus,
  getOnTimeDeadline,
  getPlaceLabel,
  isFineOpen,
  toLocalDateKey,
  type MyAttendanceKind,
} from '@/features/praktikan/session-display';
import { pickCourseIcon } from '@/utils/course-icon';
import { usePraktikanNotifications } from '@/features/praktikan/use-praktikan-notifications';

const { width: SCREEN_WIDTH } = Dimensions.get("window");
const SCALE = Math.min(Math.max(SCREEN_WIDTH / 402, 0.85), 1.25);
const s = (val: number) => Math.round(val * SCALE);

// Modern color tokens
const COLOR_BG = "#FFFFFF";
const COLOR_MAROON = "#64102A";
const COLOR_TEXT_DARK = "#1E293B";
const COLOR_TEXT_MUTED = "#64748B";
const COLOR_DIVIDER = "#F1F5F9";
const COLOR_HADIR = "#16A34A";
const COLOR_TERLAMBAT = "#D97706";
const COLOR_IZIN = "#7C3AED";
const COLOR_TIDAK_HADIR = "#DC2626";

const RING_SIZE = s(112);
const RING_STROKE = s(12);

/** Diagram cincin komposisi presensi: tepat waktu, terlambat, izin, tidak hadir. */
function PresenceRing({
  hadir,
  terlambat,
  izin,
  tidakHadir,
  percent,
}: {
  hadir: number;
  terlambat: number;
  izin: number;
  tidakHadir: number;
  percent: number;
}) {
  const radius = (RING_SIZE - RING_STROKE) / 2;
  const circumference = 2 * Math.PI * radius;
  const total = hadir + terlambat + izin + tidakHadir;
  const segments = [
    { value: hadir, color: COLOR_HADIR },
    { value: terlambat, color: COLOR_TERLAMBAT },
    { value: izin, color: COLOR_IZIN },
    { value: tidakHadir, color: COLOR_TIDAK_HADIR },
  ].filter((seg) => seg.value > 0);
  // Celah kecil antar segmen agar batas warna terlihat jelas
  const gap = segments.length > 1 ? s(3) : 0;

  let offset = 0;
  return (
    <View style={{ width: RING_SIZE, height: RING_SIZE }}>
      <Svg
        width={RING_SIZE}
        height={RING_SIZE}
        style={{ transform: [{ rotate: "-90deg" }] }}
      >
        <Circle
          cx={RING_SIZE / 2}
          cy={RING_SIZE / 2}
          r={radius}
          stroke="#F1F5F9"
          strokeWidth={RING_STROKE}
          fill="none"
        />
        {total > 0 &&
          segments.map((seg) => {
            const length = (seg.value / total) * circumference;
            const dash = Math.max(length - gap, 0);
            const el = (
              <Circle
                key={seg.color}
                cx={RING_SIZE / 2}
                cy={RING_SIZE / 2}
                r={radius}
                stroke={seg.color}
                strokeWidth={RING_STROKE}
                fill="none"
                strokeDasharray={`${dash} ${circumference - dash}`}
                strokeDashoffset={-offset}
              />
            );
            offset += length;
            return el;
          })}
      </Svg>
      <View style={styles.ringCenter} pointerEvents="none">
        <Text style={styles.ringPercent}>{total > 0 ? `${percent}%` : "–"}</Text>
        <Text style={styles.ringCaption}>Kehadiran</Text>
      </View>
    </View>
  );
}

// Kartu sesi aktif (gaya beranda asprak), bisa digeser bila lebih dari satu
const CARD_GAP = s(12);
const CARD_WIDTH = SCREEN_WIDTH - s(32);

type ScheduledSession = { session: Session; schedule: Schedule };

type MyPresence = {
  kind: MyAttendanceKind;
  /** Label lengkap dari attendances, mis. "Terlambat 12 menit" */
  label: string;
  timeLabel: string;
  deadlineLabel: string;
};

/** Label singkat status presensi untuk kolom kecil di kartu sesi berlangsung. */
const PRESENCE_SHORT_LABEL: Record<MyAttendanceKind, string> = {
  PRESENT: "Tepat waktu",
  LATE: "Terlambat",
  EXCUSED: "Izin",
  ABSENT: "Tidak hadir",
  NONE: "Belum presensi",
};

const PRESENCE_ICON: Record<MyAttendanceKind, keyof typeof Ionicons.glyphMap> = {
  PRESENT: "checkmark-circle-outline",
  LATE: "time-outline",
  EXCUSED: "document-text-outline",
  ABSENT: "close-circle-outline",
  NONE: "person-outline",
};

function formatClassName(raw?: string) {
  const name = raw?.trim();
  if (!name) return "Kelas -";
  return /^kelas\b/i.test(name) ? name : `Kelas ${name}`;
}

function formatClockTime(iso?: string) {
  if (!iso) return "--:--";
  const date = new Date(iso);
  return Number.isNaN(date.getTime())
    ? "--:--"
    : date.toLocaleTimeString("id-ID", { hour: "2-digit", minute: "2-digit", hour12: false }).replace(".", ":");
}

function getDayName(dateStr?: string) {
  if (!dateStr) return "";
  const days = ["Minggu", "Senin", "Selasa", "Rabu", "Kamis", "Jumat", "Sabtu"];
  // Tanggal kalender "YYYY-MM-DD" dibaca sebagai tanggal lokal (bukan UTC)
  const d = new Date(`${dateStr}T00:00:00`);
  return Number.isNaN(d.getTime()) ? "" : days[d.getDay()];
}

function formatSessionTiming(
  dateStr?: string,
  startTime?: string,
  endTime?: string,
  isToday = false,
) {
  const time = startTime && endTime ? `${startTime} – ${endTime}` : "";
  if (isToday) {
    return time ? `Hari ini, ${time}` : "Hari ini";
  }
  if (!dateStr) return time;

  // "Hari ini"/"Besok" menurut tanggal WIB, sama dengan schedule.date (bukan UTC)
  const todayDateStr = toLocalDateKey();
  const tomorrowDateStr = addDaysToDateKey(todayDateStr, 1);

  if (dateStr === todayDateStr) {
    return time ? `Hari ini, ${time}` : "Hari ini";
  }
  if (dateStr === tomorrowDateStr) {
    return time ? `Besok, ${time}` : "Besok";
  }

  const dayName = getDayName(dateStr);
  return `${dayName || "Mendatang"}, ${time}`.trim();
}

function formatRupiah(amount: number) {
  return `Rp${amount.toLocaleString("id-ID")}`;
}

export default function PraktikanHomeScreen() {
  const router = useRouter();
  const safeAreaInsets = useSafeAreaInsets();
  const { schedules, sessions, attendances, rooms, leaveRequests, fines, loading } =
    useSessionContext();
  const { profile } = useAuth();
  const [refreshing, setRefreshing] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);
  // Waktu sekarang (diperbarui tiap menit) untuk menyaring sesi yang sudah lewat
  const [nowMs, setNowMs] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNowMs(Date.now()), 60_000);
    return () => clearInterval(timer);
  }, []);

  const scheduledSessions: ScheduledSession[] = useMemo(() => {
    return sessions.flatMap((session) => {
      const schedule = schedules.find((item) => item.id === session.scheduleId);
      return schedule ? [{ session, schedule }] : [];
    });
  }, [sessions, schedules]);

  // Sesi Aktif: sesi yang sedang dibuka asprak (status OPEN), sama seperti beranda asprak
  const activeSessions = useMemo(
    () => scheduledSessions.filter((s) => s.session.status === "OPEN"),
    [scheduledSessions],
  );

  // Sesi Berikutnya: belum dibuka & belum ditutup, dan jam selesainya belum lewat
  const upcomingSessions = useMemo(() => {
    const todayStr = toLocalDateKey(nowMs);
    return scheduledSessions
      .filter((s) => {
        if (s.session.status === "OPEN" || s.session.status === "CLOSED" || s.session.closedAt) {
          return false;
        }
        const endMs = s.session.endAt ? Date.parse(s.session.endAt) : Number.NaN;
        // Sesi tanpa endAt (data lama) tetap memakai pembanding tanggal WIB
        return Number.isFinite(endMs) ? endMs > nowMs : s.schedule.date >= todayStr;
      })
      .sort((a, b) =>
        `${a.schedule.date} ${a.schedule.startTime}`.localeCompare(
          `${b.schedule.date} ${b.schedule.startTime}`,
        ),
      );
  }, [scheduledSessions, nowMs]);

  // Seluruh dokumen attendances milik praktikan, termasuk ABSENT & EXCUSED tanpa check-in
  const myAttendanceDocs = useMemo(() => {
    if (!profile) return [];
    return attendances.filter((a) => a.studentId === profile.id);
  }, [attendances, profile]);

  // Status presensi milik praktikan sendiri untuk tiap sesi aktif.
  // (Aturan Firestore hanya mengizinkan praktikan membaca presensinya sendiri,
  //  jadi statistik satu kelas seperti di kartu asprak tidak tersedia di sini.)
  const myPresenceBySession = useMemo(() => {
    const map = new Map<string, MyPresence>();
    for (const item of activeSessions) {
      const status = getMyAttendanceStatus(
        findMyAttendance(myAttendanceDocs, item.session.id, profile?.id),
      );
      // Batas tepat waktu = jam mulai + toleransi yang disalin server ke snapshot saat sesi dibuka
      const grace = item.session.snapshot?.gracePeriodMinutes;
      const deadline =
        typeof grace === "number" ? getOnTimeDeadline(item.schedule.startTime, grace) : "--:--";
      map.set(item.session.id, {
        kind: status.kind,
        label: status.label,
        timeLabel: formatClockTime(status.checkedInAt),
        deadlineLabel: deadline === "-" ? "--:--" : deadline,
      });
    }
    return map;
  }, [activeSessions, myAttendanceDocs, profile?.id]);

  const attendanceSummary = useMemo(() => {
    let hadir = 0;
    let terlambat = 0;
    let izin = 0;
    let tidakHadir = 0;
    let last: { title: string; recordedAt: Date; isLate: boolean } | null = null;
    const recordedSessionIds = new Set<string>();

    myAttendanceDocs.forEach((record) => {
      recordedSessionIds.add(record.sessionId);
      const status = getMyAttendanceStatus(record);
      if (status.kind === "PRESENT") hadir += 1;
      else if (status.kind === "LATE") terlambat += 1;
      // Hadir lalu izinnya disetujui (EXCUSED) dihitung sebagai izin, bukan hadir
      else if (status.kind === "EXCUSED") izin += 1;
      else if (status.kind === "ABSENT") tidakHadir += 1;

      // Presensi terakhir: hanya check-in yang benar-benar hadir
      if (status.kind !== "PRESENT" && status.kind !== "LATE") return;
      const recDate = new Date(record.checkedInAt ?? "");
      if (Number.isNaN(recDate.getTime()) || (last && recDate <= last.recordedAt)) return;
      const session = sessions.find((s) => s.id === record.sessionId);
      const schedule = session
        ? schedules.find((sch) => sch.id === session.scheduleId)
        : undefined;
      last = { title: getClassTitle(schedule, "Praktikum"), recordedAt: recDate, isLate: status.kind === "LATE" };
    });

    // Cadangan data lama: izin disetujui yang belum punya dokumen attendance
    izin += leaveRequests.filter(
      (l) => l.userId === profile?.id && l.status === "APPROVED" && !recordedSessionIds.has(l.sessionId),
    ).length;

    return { hadir, terlambat, izin, tidakHadir, last };
  }, [myAttendanceDocs, sessions, schedules, leaveRequests, profile?.id]);

  const hadirCount = attendanceSummary.hadir;
  const terlambatCount = attendanceSummary.terlambat;
  const izinCount = attendanceSummary.izin;
  const tidakHadirCount = attendanceSummary.tidakHadir;
  const lastPresence = attendanceSummary.last as {
    title: string;
    recordedAt: Date;
    isLate: boolean;
  } | null;
  const totalTercatat = hadirCount + terlambatCount + izinCount + tidakHadirCount;
  // Persentase kehadiran = datang (tepat waktu + terlambat) dari seluruh pertemuan tercatat
  const kehadiranPercent =
    totalTercatat > 0 ? Math.round(((hadirCount + terlambatCount) / totalTercatat) * 100) : 0;

  // Denda yang masih harus diurus (unpaid/pending, huruf kecil sesuai skema); 0 → banner tidak muncul
  const myUnpaidFines = useMemo(() => {
    if (!profile) return [];
    return fines.filter((f) => f.studentId === profile.id && isFineOpen(f.status));
  }, [fines, profile]);

  const unpaidFineCount = myUnpaidFines.length;
  const totalUnpaidFineAmount = useMemo(() => {
    return myUnpaidFines.reduce((sum, f) => sum + f.amount, 0);
  }, [myUnpaidFines]);
  const hasUnpaidFines = unpaidFineCount > 0;

  const onRefresh = () => {
    setRefreshing(true);
    setTimeout(() => {
      setRefreshing(false);
    }, 800);
  };

  const handleRiwayatPress = () => {
    router.push("/praktikan/riwayat" as Href);
  };

  const handleTagihanPress = () => {
    router.push("/praktikan/tagihan" as Href);
  };

  const { unreadCount: unreadNotificationCount } = usePraktikanNotifications();

  const handleNotificationPress = () => {
    router.push("/praktikan/notifikasi" as Href);
  };

  const handleSessionPress = (sessionId: string) => {
    router.push(`/praktikan/${sessionId}` as Href);
  };

  const onActiveScroll = (e: NativeSyntheticEvent<NativeScrollEvent>) => {
    const index = Math.round(e.nativeEvent.contentOffset.x / (CARD_WIDTH + CARD_GAP));
    if (index !== activeIndex) setActiveIndex(index);
  };

  const displayName = profile?.name ? profile.name.split(" ")[0] : "Nama";

  if (profile?.role === 'asprak') {
    return <Redirect href={'/' as Href} />;
  }

  return (
    <View style={styles.screen}>
      <StatusBar style="light" />
      <Stack.Screen options={{ headerShown: false }} />

      <ScrollView
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl
            refreshing={refreshing || loading}
            onRefresh={onRefresh}
            tintColor={COLOR_MAROON}
          />
        }
      >
        {/* ================= 1. HEADER DENGAN BG BATIK FULL ================= */}
        <View
          style={[
            styles.headerBackground,
            { paddingTop: Math.max(safeAreaInsets.top, s(20)) + s(10) },
          ]}
        >
          <BatikBackground />
          <View style={styles.headerContentRow}>
            <View style={styles.headerTextGroup}>
              <Text style={styles.greetingTitle}>Halo, {displayName}!</Text>
              <Text style={styles.greetingSubtitle}>
                Praktikan - Informatika
              </Text>
            </View>

            <TouchableOpacity
              style={styles.notificationButton}
              onPress={handleNotificationPress}
              activeOpacity={0.7}
              hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
            >
              <Ionicons name="notifications" size={24} color="#FFFFFF" />
              {unreadNotificationCount > 0 && (
                <View style={styles.notificationBadge}>
                  <Text style={styles.notificationBadgeText}>
                    {unreadNotificationCount > 99 ? "99+" : unreadNotificationCount}
                  </Text>
                </View>
              )}
            </TouchableOpacity>
          </View>
        </View>

        {/* ================= 2. BANNER PERINGATAN TAGIHAN DENDA (PALING ATAS, HANYA MUNCUL JIKA ADA) ================= */}
        {hasUnpaidFines && (
          <TouchableOpacity
            style={styles.penaltyBannerCard}
            onPress={handleTagihanPress}
            activeOpacity={0.85}
          >
            <View style={styles.penaltyIconContainer}>
              <Ionicons
                name="alert-circle-outline"
                size={26}
                color={COLOR_MAROON}
              />
            </View>

            <View style={styles.penaltyTextCol}>
              <Text style={styles.penaltyTitle}>
                Ada tagihan denda belum dibayar
              </Text>
              <Text style={styles.penaltySubtitle}>
                <Text style={styles.penaltyAmount}>
                  {formatRupiah(totalUnpaidFineAmount)}
                </Text>{" "}
                ({unpaidFineCount} denda)
              </Text>
            </View>

            <Ionicons name="chevron-forward" size={18} color={COLOR_MAROON} />
          </TouchableOpacity>
        )}

        {/* ================= 3. TOMBOL AKSI CEPAT: RIWAYAT & TAGIHAN ================= */}
        <View style={styles.quickActionsRow}>
          <TouchableOpacity
            style={styles.actionCard}
            onPress={handleRiwayatPress}
            activeOpacity={0.8}
          >
            <Ionicons name="time-outline" size={22} color={COLOR_MAROON} />
            <Text style={styles.actionCardText}>Riwayat</Text>
          </TouchableOpacity>

          <TouchableOpacity
            style={styles.actionCard}
            onPress={handleTagihanPress}
            activeOpacity={0.8}
          >
            <Ionicons name="card-outline" size={22} color={COLOR_MAROON} />
            <Text style={styles.actionCardText}>Tagihan</Text>
          </TouchableOpacity>
        </View>

        {/* ================= 3. SESI AKTIF (DESAIN SAMA DENGAN BERANDA ASPRAK) ================= */}
        {activeSessions.length === 0 ? (
          <View style={styles.emptyActiveCard}>
            <View style={styles.emptyActiveIcon}>
              <Ionicons name="pulse-outline" size={22} color={COLOR_MAROON} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.emptyActiveTitle}>Tidak ada sesi berlangsung</Text>
              <Text style={styles.emptyActiveSub}>
                Sesi praktikum yang sedang dibuka asprak akan muncul di sini.
              </Text>
            </View>
          </View>
        ) : (
          <>
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              snapToInterval={CARD_WIDTH + CARD_GAP}
              decelerationRate="fast"
              contentContainerStyle={styles.activeTrack}
              onMomentumScrollEnd={onActiveScroll}
              scrollEnabled={activeSessions.length > 1}
            >
              {activeSessions.map((item) => {
                const presence = myPresenceBySession.get(item.session.id);
                const presenceKind: MyAttendanceKind = presence?.kind ?? "NONE";
                const hasPresenceRecord = presenceKind !== "NONE";
                // Lokasi dari rooms[session.roomId] (cadangan roomName/building), bukan nama kelas
                const placeLabel = getPlaceLabel(
                  findSessionRoom(item.session, rooms),
                  item.schedule,
                );
                return (
                  <View
                    key={item.session.id}
                    style={[styles.activeSessionCard, { width: CARD_WIDTH }]}
                  >
                    <View style={styles.activeCardHeaderRow}>
                      <Text style={styles.meetingNumberText}>
                        PERTEMUAN {item.schedule.sessionNumber ?? "-"}
                      </Text>
                      <View style={styles.statusBadgePill}>
                        <View style={styles.statusDot} />
                        <Text style={styles.statusBadgeText}>Berlangsung</Text>
                      </View>
                    </View>

                    {/* Nama praktikum (courses.name) seperti kartu asprak; kelas di baris kedua */}
                    <Text style={styles.courseTitleText} numberOfLines={2}>
                      {item.schedule.courseName || "Praktikum"}
                    </Text>
                    <Text style={styles.classNameText}>
                      {formatClassName(item.schedule.className)}
                    </Text>

                    <View style={styles.locationTimeCol}>
                      <View style={styles.metaRow}>
                        <Ionicons name="location-outline" size={15} color="#FFFFFF" />
                        <Text style={styles.metaText}>{placeLabel}</Text>
                      </View>
                      <View style={styles.metaRow}>
                        <Ionicons name="time-outline" size={15} color="#FFFFFF" />
                        <Text style={styles.metaText}>
                          {item.schedule.startTime || "--:--"} –{" "}
                          {item.schedule.endTime || "--:--"} WIB
                        </Text>
                      </View>
                    </View>

                    <View style={styles.activeCardDivider} />

                    {/* Presensi milik praktikan sendiri */}
                    <View style={styles.attendanceHeaderRow}>
                      <Text style={styles.attendanceTitleText}>Presensi Kamu</Text>
                      <Text style={styles.attendanceFractionText}>
                        {presence?.label ?? "Belum presensi"}
                      </Text>
                    </View>

                    <View style={styles.progressBarTrack}>
                      {hasPresenceRecord ? (
                        <View style={[styles.progressBarFill, { width: "100%" }]} />
                      ) : null}
                    </View>

                    <View style={styles.breakdownRow}>
                      <View style={styles.breakdownCol}>
                        <View style={styles.breakdownLabelRow}>
                          <Ionicons name="finger-print-outline" size={15} color="#FFFFFF" />
                          <Text style={styles.breakdownNumber}>
                            {presence?.timeLabel ?? "--:--"}
                          </Text>
                        </View>
                        <Text style={styles.breakdownSub}>Jam presensi</Text>
                      </View>
                      <View style={styles.breakdownSeparator} />
                      <View style={styles.breakdownCol}>
                        <View style={styles.breakdownLabelRow}>
                          <Ionicons name="alarm-outline" size={15} color="#FFFFFF" />
                          <Text style={styles.breakdownNumber}>
                            {presence?.deadlineLabel ?? "--:--"}
                          </Text>
                        </View>
                        <Text style={styles.breakdownSub}>Batas tepat waktu</Text>
                      </View>
                      <View style={styles.breakdownSeparator} />
                      <View style={styles.breakdownCol}>
                        <View style={styles.breakdownLabelRow}>
                          <Ionicons
                            name={PRESENCE_ICON[presenceKind]}
                            size={15}
                            color="#FFFFFF"
                          />
                        </View>
                        <Text style={styles.breakdownSub}>{PRESENCE_SHORT_LABEL[presenceKind]}</Text>
                      </View>
                    </View>

                    {/* Membuka halaman Detail Sesi Praktikum yang sudah ada */}
                    <TouchableOpacity
                      style={styles.detailBtn}
                      onPress={() => handleSessionPress(item.session.id)}
                      activeOpacity={0.85}
                    >
                      <Text style={styles.detailBtnText}>Lihat Detail</Text>
                    </TouchableOpacity>
                  </View>
                );
              })}
            </ScrollView>

            {activeSessions.length > 1 ? (
              <View style={styles.dotsRow}>
                {activeSessions.map((item, idx) => (
                  <View
                    key={item.session.id}
                    style={[styles.dot, idx === activeIndex && styles.dotActive]}
                  />
                ))}
              </View>
            ) : null}
          </>
        )}

        {/* ================= 4. CARD: SESI BERIKUTNYA ================= */}
        <View style={styles.contentCard}>
          <View style={styles.cardHeaderRow}>
            <Ionicons name="calendar-outline" size={18} color={COLOR_MAROON} />
            <Text style={styles.cardSectionTitle}>Sesi Berikutnya</Text>
          </View>

          {upcomingSessions.length === 0 ? (
            <Text style={styles.emptyText}>
              Belum ada jadwal sesi praktikum mendatang.
            </Text>
          ) : (
            upcomingSessions.map((item, index) => {
              const isLast = index === upcomingSessions.length - 1;
              // "Pertemuan N • Lab B": nomor dari sesi (tanpa angka contoh), ruangan dari rooms
              const roomName =
                findSessionRoom(item.session, rooms)?.name || item.schedule.roomName;
              const metaLine = [getMeetingLabel(item.schedule.sessionNumber, ""), roomName]
                .filter(Boolean)
                .join(" • ");
              return (
                <View key={`upcoming-${item.session.id}`}>
                  <TouchableOpacity
                    style={styles.sessionItemRow}
                    onPress={() => handleSessionPress(item.session.id)}
                    activeOpacity={0.7}
                  >
                    {/* Modern Lab Flask Avatar */}
                    <View style={styles.flaskAvatar}>
                      <Ionicons
                        name={pickCourseIcon(item.schedule.courseName)}
                        size={22}
                        color={COLOR_MAROON}
                      />
                    </View>

                    <View style={styles.sessionInfoCol}>
                      <Text style={styles.sessionCourseTitle} numberOfLines={1}>
                        {getClassTitle(item.schedule, "Praktikum")}
                      </Text>
                      <Text style={styles.sessionMetaLine1} numberOfLines={1}>
                        {metaLine || "-"}
                      </Text>
                      <Text style={styles.sessionMetaLine2} numberOfLines={1}>
                        {formatSessionTiming(
                          item.schedule.date,
                          item.schedule.startTime,
                          item.schedule.endTime,
                          false,
                        )}
                      </Text>
                    </View>

                    <Ionicons
                      name="chevron-forward"
                      size={18}
                      color="#94A3B8"
                    />
                  </TouchableOpacity>

                  {!isLast && <View style={styles.itemDivider} />}
                </View>
              );
            })
          )}
        </View>

        {/* ================= 5. CARD: RINGKASAN PRESENSI ================= */}
        <View style={styles.contentCard}>
          <View style={styles.cardHeaderRow}>
            <Ionicons name="stats-chart-outline" size={18} color={COLOR_MAROON} />
            <Text style={[styles.cardSectionTitle, { flex: 1 }]}>Ringkasan Presensi</Text>
            <TouchableOpacity
              onPress={handleRiwayatPress}
              activeOpacity={0.7}
              hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
            >
              <Text style={styles.cardLinkText}>Riwayat ›</Text>
            </TouchableOpacity>
          </View>

          {/* Diagram cincin + legenda */}
          <TouchableOpacity
            style={styles.presenceHeroRow}
            onPress={handleRiwayatPress}
            activeOpacity={0.85}
          >
            <PresenceRing
              hadir={hadirCount}
              terlambat={terlambatCount}
              izin={izinCount}
              tidakHadir={tidakHadirCount}
              percent={kehadiranPercent}
            />

            <View style={styles.legendCol}>
              {[
                { label: "Tepat waktu", value: hadirCount, color: COLOR_HADIR },
                { label: "Terlambat", value: terlambatCount, color: COLOR_TERLAMBAT },
                { label: "Izin disetujui", value: izinCount, color: COLOR_IZIN },
                { label: "Tidak hadir", value: tidakHadirCount, color: COLOR_TIDAK_HADIR },
              ].map((row) => (
                <View key={row.label} style={styles.legendRow}>
                  <View style={[styles.legendDot, { backgroundColor: row.color }]} />
                  <Text style={styles.legendLabel}>{row.label}</Text>
                  <Text style={styles.legendValue}>{row.value}</Text>
                </View>
              ))}
              <View style={styles.legendDivider} />
              <View style={styles.legendRow}>
                <Text style={styles.legendTotalLabel}>Total tercatat</Text>
                <Text style={styles.legendTotalValue}>{totalTercatat} pertemuan</Text>
              </View>
            </View>
          </TouchableOpacity>

          {/* Presensi terakhir */}
          {lastPresence ? (
            <View style={styles.lastPresenceRow}>
              <View style={styles.lastPresenceIcon}>
                <Ionicons name="finger-print" size={18} color={COLOR_MAROON} />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.lastPresenceCaption}>Presensi terakhir</Text>
                <Text style={styles.lastPresenceTitle} numberOfLines={1}>
                  {lastPresence.title}
                </Text>
                <Text style={styles.lastPresenceMeta}>
                  {lastPresence.recordedAt.toLocaleDateString("id-ID", {
                    weekday: "short",
                    day: "numeric",
                    month: "short",
                  })}
                  {" · "}
                  {lastPresence.recordedAt
                    .toLocaleTimeString("id-ID", { hour: "2-digit", minute: "2-digit", hour12: false })
                    .replace(".", ":")}{" "}
                  WIB
                </Text>
              </View>
              <View
                style={[
                  styles.lastPresenceChip,
                  lastPresence.isLate ? styles.chipTerlambat : styles.chipHadir,
                ]}
              >
                <Text
                  style={[
                    styles.lastPresenceChipText,
                    { color: lastPresence.isLate ? COLOR_TERLAMBAT : COLOR_HADIR },
                  ]}
                >
                  {lastPresence.isLate ? "Terlambat" : "Tepat waktu"}
                </Text>
              </View>
            </View>
          ) : null}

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
    width: "100%",
    backgroundColor: "#64102A",
    paddingHorizontal: s(20),
    paddingBottom: s(22),
    position: "relative",
    overflow: "hidden",
  },
  headerContentRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  headerTextGroup: {
    flex: 1,
  },
  greetingTitle: {
    fontSize: s(22),
    fontWeight: "700",
    color: "#FFFFFF",
    letterSpacing: 0.3,
  },
  greetingSubtitle: {
    fontSize: s(13.5),
    fontWeight: "400",
    color: "rgba(255, 255, 255, 0.9)",
    marginTop: s(3),
  },
  notificationButton: {
    padding: s(6),
    marginLeft: s(12),
    position: "relative",
  },
  notificationBadge: {
    position: "absolute",
    top: s(1),
    right: s(1),
    minWidth: s(17),
    height: s(17),
    paddingHorizontal: s(4),
    borderRadius: s(9),
    backgroundColor: "#DC2626",
    borderWidth: 1.5,
    borderColor: COLOR_MAROON,
    alignItems: "center",
    justifyContent: "center",
  },
  notificationBadgeText: {
    color: "#FFFFFF",
    fontSize: s(9.5),
    fontWeight: "700",
    includeFontPadding: false,
  },

  /* ================= 2. TOMBOL AKSI CEPAT ================= */
  quickActionsRow: {
    flexDirection: "row",
    paddingHorizontal: s(16),
    gap: s(12),
    marginTop: s(12),
  },
  actionCard: {
    flex: 1,
    height: s(60),
    backgroundColor: "#FDF2F4",
    borderWidth: 1,
    borderColor: "#F8D2DB",
    borderRadius: s(14),
    alignItems: "center",
    justifyContent: "center",
    gap: s(3),
    shadowColor: COLOR_MAROON,
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.03,
    shadowRadius: 4,
    elevation: 1,
  },
  actionCardText: {
    fontSize: s(13.5),
    fontWeight: "600",
    color: COLOR_MAROON,
  },

  /* ================= 3. SESI AKTIF (identik activeSessionCard asprak) ================= */
  activeTrack: {
    paddingHorizontal: s(16),
    paddingTop: s(14),
    gap: CARD_GAP,
  },
  activeSessionCard: {
    backgroundColor: COLOR_MAROON,
    borderRadius: s(18),
    padding: s(16),
    shadowColor: COLOR_MAROON,
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.2,
    shadowRadius: 10,
    elevation: 5,
  },
  activeCardHeaderRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    marginBottom: s(6),
  },
  meetingNumberText: {
    fontSize: s(11.5),
    fontWeight: "700",
    color: "rgba(255, 255, 255, 0.75)",
    letterSpacing: 0.5,
  },
  statusBadgePill: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: s(9),
    paddingVertical: s(3.5),
    borderRadius: s(12),
    gap: s(5),
    backgroundColor: "#EAF8EC",
  },
  statusDot: {
    width: s(6),
    height: s(6),
    borderRadius: s(3),
    backgroundColor: "#16A34A",
  },
  statusBadgeText: {
    fontSize: s(11),
    fontWeight: "700",
    color: "#16A34A",
  },
  courseTitleText: {
    fontSize: s(19),
    fontWeight: "700",
    color: "#FFFFFF",
    letterSpacing: 0.1,
    marginBottom: s(2),
  },
  classNameText: {
    fontSize: s(13.5),
    fontWeight: "500",
    color: "rgba(255, 255, 255, 0.85)",
    marginBottom: s(8),
  },
  locationTimeCol: {
    gap: s(4),
    marginBottom: s(12),
  },
  metaRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: s(6),
  },
  metaText: {
    flexShrink: 1,
    fontSize: s(12.5),
    fontWeight: "500",
    color: "rgba(255, 255, 255, 0.9)",
  },
  activeCardDivider: {
    height: 1,
    backgroundColor: "rgba(255, 255, 255, 0.15)",
    marginVertical: s(8),
  },
  attendanceHeaderRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    marginBottom: s(6),
  },
  attendanceTitleText: {
    fontSize: s(12.5),
    fontWeight: "500",
    color: "rgba(255, 255, 255, 0.9)",
  },
  attendanceFractionText: {
    fontSize: s(14),
    fontWeight: "700",
    color: "#FFFFFF",
  },
  progressBarTrack: {
    height: s(6),
    backgroundColor: "rgba(255, 255, 255, 0.25)",
    borderRadius: s(3),
    overflow: "hidden",
    marginBottom: s(14),
  },
  progressBarFill: {
    height: "100%",
    backgroundColor: "#FFFFFF",
    borderRadius: s(3),
  },
  breakdownRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: s(16),
  },
  breakdownCol: {
    flex: 1,
    alignItems: "center",
  },
  breakdownLabelRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: s(4),
    minHeight: s(20),
  },
  breakdownNumber: {
    fontSize: s(15),
    fontWeight: "700",
    color: "#FFFFFF",
  },
  breakdownSub: {
    fontSize: s(10.5),
    color: "rgba(255, 255, 255, 0.75)",
    marginTop: s(2),
  },
  breakdownSeparator: {
    width: 1,
    height: s(22),
    backgroundColor: "rgba(255, 255, 255, 0.2)",
  },
  detailBtn: {
    backgroundColor: "#FFFFFF",
    borderRadius: s(12),
    paddingVertical: s(12),
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: s(6),
  },
  detailBtnText: {
    fontSize: s(14),
    fontWeight: "700",
    color: COLOR_MAROON,
  },
  dotsRow: {
    flexDirection: "row",
    justifyContent: "center",
    gap: s(6),
    marginTop: s(10),
  },
  dot: {
    width: s(6),
    height: s(6),
    borderRadius: s(3),
    backgroundColor: "#E2E8F0",
  },
  dotActive: {
    width: s(16),
    backgroundColor: COLOR_MAROON,
  },
  emptyActiveCard: {
    flexDirection: "row",
    alignItems: "center",
    gap: s(12),
    marginHorizontal: s(16),
    marginTop: s(14),
    padding: s(14),
    borderRadius: s(16),
    backgroundColor: "#FDF2F4",
    borderWidth: 1,
    borderColor: "#F3D8DF",
  },
  emptyActiveIcon: {
    width: s(40),
    height: s(40),
    borderRadius: s(20),
    backgroundColor: "#FFFFFF",
    alignItems: "center",
    justifyContent: "center",
  },
  emptyActiveTitle: {
    fontSize: s(14),
    fontWeight: "700",
    color: COLOR_TEXT_DARK,
  },
  emptyActiveSub: {
    fontSize: s(12),
    color: COLOR_TEXT_MUTED,
    marginTop: s(2),
    lineHeight: s(17),
  },

  /* ================= 3, 4, 5. CARD CONTENT UMUM ================= */
  contentCard: {
    backgroundColor: "#FFFFFF",
    borderRadius: s(16),
    marginHorizontal: s(16),
    marginTop: s(14),
    paddingHorizontal: s(16),
    paddingTop: s(16),
    paddingBottom: s(16),
    borderWidth: 1,
    borderColor: "#F1F5F9",
    shadowColor: "#64748B",
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.05,
    shadowRadius: 8,
    elevation: 2,
  },
  cardHeaderRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: s(8),
    marginBottom: s(14),
  },
  cardSectionTitle: {
    fontSize: s(16),
    fontWeight: "700",
    color: COLOR_MAROON,
    letterSpacing: 0.2,
    includeFontPadding: false,
  },
  sessionItemRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingVertical: s(6),
  },
  flaskAvatar: {
    width: s(44),
    height: s(44),
    borderRadius: s(22),
    backgroundColor: "#FDE8EC",
    alignItems: "center",
    justifyContent: "center",
    marginRight: s(12),
  },
  sessionInfoCol: {
    flex: 1,
    paddingRight: s(8),
  },
  sessionCourseTitle: {
    fontSize: s(14.5),
    fontWeight: "700",
    color: COLOR_TEXT_DARK,
    marginBottom: s(3),
    letterSpacing: 0.1,
    includeFontPadding: false,
  },
  sessionMetaLine1: {
    fontSize: s(12.5),
    fontWeight: "500",
    color: "#475569",
    marginBottom: s(2),
    includeFontPadding: false,
  },
  sessionMetaLine2: {
    fontSize: s(12),
    fontWeight: "400",
    color: COLOR_TEXT_MUTED,
    includeFontPadding: false,
  },
  itemDivider: {
    height: 1,
    backgroundColor: COLOR_DIVIDER,
    marginVertical: s(8),
  },
  emptyText: {
    fontSize: s(13),
    color: COLOR_TEXT_MUTED,
    fontStyle: "italic",
    paddingVertical: s(6),
  },

  /* ================= 5. CARD RINGKASAN PRESENSI ================= */
  cardLinkText: {
    fontSize: s(12.5),
    fontWeight: "700",
    color: COLOR_MAROON,
  },
  presenceHeroRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: s(16),
  },
  ringCenter: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    alignItems: "center",
    justifyContent: "center",
  },
  ringPercent: {
    fontSize: s(22),
    fontWeight: "800",
    color: COLOR_TEXT_DARK,
    includeFontPadding: false,
  },
  ringCaption: {
    fontSize: s(11),
    fontWeight: "600",
    color: COLOR_TEXT_MUTED,
    marginTop: s(1),
  },
  legendCol: {
    flex: 1,
    gap: s(7),
  },
  legendRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: s(8),
  },
  legendDot: {
    width: s(10),
    height: s(10),
    borderRadius: s(5),
  },
  legendLabel: {
    flex: 1,
    fontSize: s(12.5),
    fontWeight: "500",
    color: "#475569",
  },
  legendValue: {
    fontSize: s(15),
    fontWeight: "800",
    color: COLOR_TEXT_DARK,
    fontVariant: ["tabular-nums"],
  },
  legendDivider: {
    height: 1,
    backgroundColor: COLOR_DIVIDER,
  },
  legendTotalLabel: {
    flex: 1,
    fontSize: s(12),
    fontWeight: "600",
    color: COLOR_TEXT_MUTED,
  },
  legendTotalValue: {
    fontSize: s(12.5),
    fontWeight: "700",
    color: COLOR_MAROON,
  },
  lastPresenceRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: s(10),
    marginTop: s(16),
    padding: s(12),
    borderRadius: s(14),
    backgroundColor: "#FDF2F4",
    borderWidth: 1,
    borderColor: "#F8D2DB",
  },
  lastPresenceIcon: {
    width: s(36),
    height: s(36),
    borderRadius: s(18),
    backgroundColor: "#FFFFFF",
    alignItems: "center",
    justifyContent: "center",
  },
  lastPresenceCaption: {
    fontSize: s(10.5),
    fontWeight: "700",
    color: COLOR_TEXT_MUTED,
    letterSpacing: 0.4,
    textTransform: "uppercase",
  },
  lastPresenceTitle: {
    fontSize: s(13.5),
    fontWeight: "700",
    color: COLOR_TEXT_DARK,
    marginTop: s(1),
  },
  lastPresenceMeta: {
    fontSize: s(11.5),
    color: COLOR_TEXT_MUTED,
    marginTop: s(1),
  },
  lastPresenceChip: {
    paddingHorizontal: s(9),
    paddingVertical: s(4),
    borderRadius: s(12),
  },
  chipHadir: {
    backgroundColor: "#EAF8EC",
  },
  chipTerlambat: {
    backgroundColor: "#FEF5E7",
  },
  lastPresenceChipText: {
    fontSize: s(11),
    fontWeight: "700",
  },

  /* ================= BANNER TAGIHAN DENDA ================= */
  penaltyBannerCard: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "#FDF2F4",
    borderWidth: 1,
    borderColor: "#F8D2DB",
    borderRadius: s(14),
    marginHorizontal: s(16),
    marginTop: s(14),
    marginBottom: s(2),
    paddingVertical: s(12),
    paddingHorizontal: s(14),
    shadowColor: COLOR_MAROON,
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.04,
    shadowRadius: 6,
    elevation: 1.5,
  },
  penaltyIconContainer: {
    marginRight: s(10),
  },
  penaltyTextCol: {
    flex: 1,
  },
  penaltyTitle: {
    fontSize: s(13),
    fontWeight: "700",
    color: COLOR_MAROON,
    marginBottom: s(2),
  },
  penaltySubtitle: {
    fontSize: s(12),
    color: COLOR_TEXT_MUTED,
  },
  penaltyAmount: {
    fontWeight: "700",
    color: COLOR_MAROON,
  },
});
