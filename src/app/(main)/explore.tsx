import React, { useMemo, useState } from 'react';
import { Stack, useRouter, type Href } from 'expo-router';
import {
  Dimensions,
  FlatList,
  Image,
  Modal,
  RefreshControl,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { StatusBar } from 'expo-status-bar';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useSessionContext, type SessionWithDetails } from '@/context/session-context';
import { SessionDetailModal } from '@/components/asisten/session-detail-modal';
import { confirmSessionStatusChange } from '@/components/asisten/session-card';

const { width: SCREEN_WIDTH } = Dimensions.get('window');
const SCALE = Math.min(Math.max(SCREEN_WIDTH / 402, 0.85), 1.25);
const s = (val: number) => Math.round(val * SCALE);

// Brand Color Tokens
const COLOR_BG = '#FBF9F9';
const COLOR_WHITE = '#FFFFFF';
const COLOR_MAROON = '#64102A';
const COLOR_BUTTON = '#791636';
const COLOR_TEXT_DARK = '#1E293B';
const COLOR_TEXT_MUTED = '#64748B';
const COLOR_BORDER = '#E2E8F0';
const COLOR_CARD_BORDER = '#F1E9E9';

type FilterModalType = 'class' | 'status' | null;
type StatusFilterOption = 'all' | 'OPEN' | 'SCHEDULED' | 'CLOSED';

const MONTH_NAMES_INDO = [
  'Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni',
  'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember',
];

const DAY_NAMES_INDO = ['Min', 'Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab'];

function formatDateIndo(dateStr?: string) {
  if (!dateStr) return '';
  try {
    const d = new Date(dateStr);
    if (!isNaN(d.getTime())) {
      const day = DAY_NAMES_INDO[d.getDay()];
      const dateNum = d.getDate();
      const month = MONTH_NAMES_INDO[d.getMonth()].slice(0, 3);
      const year = d.getFullYear();
      return `${day}, ${dateNum} ${month} ${year}`;
    }
  } catch {}
  return dateStr;
}

function formatTime(timeStr?: string) {
  if (!timeStr) return '';
  return timeStr.replace(':', '.');
}

function getWeekDates(refDate: Date) {
  const current = new Date(refDate);
  const dayOfWeek = current.getDay() === 0 ? 7 : current.getDay();
  const monday = new Date(current);
  monday.setDate(current.getDate() - (dayOfWeek - 1));

  const week = [];
  const dayHeaders = ['Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab', 'Min'];
  for (let i = 0; i < 7; i++) {
    const d = new Date(monday);
    d.setDate(monday.getDate() + i);
    week.push({
      date: d,
      dateStr: d.toISOString().slice(0, 10),
      dayLabel: dayHeaders[i],
      dateNumber: d.getDate(),
    });
  }
  return week;
}

function getMonthCalendarDays(year: number, month: number) {
  const firstDay = new Date(year, month, 1);
  let startDayOfWeek = firstDay.getDay() - 1;
  if (startDayOfWeek === -1) startDayOfWeek = 6;

  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const days: { day: number; dateStr: string; isCurrentMonth: boolean }[] = [];

  const prevMonthLastDate = new Date(year, month, 0).getDate();
  for (let i = startDayOfWeek - 1; i >= 0; i--) {
    const d = prevMonthLastDate - i;
    const dateObj = new Date(year, month - 1, d);
    days.push({
      day: d,
      dateStr: dateObj.toISOString().slice(0, 10),
      isCurrentMonth: false,
    });
  }

  for (let i = 1; i <= daysInMonth; i++) {
    const dateObj = new Date(year, month, i);
    days.push({
      day: i,
      dateStr: dateObj.toISOString().slice(0, 10),
      isCurrentMonth: true,
    });
  }

  const remaining = (7 - (days.length % 7)) % 7;
  for (let i = 1; i <= remaining; i++) {
    const dateObj = new Date(year, month + 1, i);
    days.push({
      day: i,
      dateStr: dateObj.toISOString().slice(0, 10),
      isCurrentMonth: false,
    });
  }

  return days;
}

export default function DaftarSesiScreen() {
  const router = useRouter();
  const safeAreaInsets = useSafeAreaInsets();
  const {
    schedules,
    classes,
    users,
    loading,
    getSessionsWithDetails,
    toggleSessionStatus,
    updatingSessionIds,
    getSessionStatusLogs,
  } = useSessionContext();

  const [refreshing, setRefreshing] = useState(false);

  // Today string YYYY-MM-DD
  const todayStr = useMemo(() => new Date().toISOString().slice(0, 10), []);

  // Calendar strip state
  const [currentWeekRef, setCurrentWeekRef] = useState<Date>(() => new Date());
  const [selectedDateStr, setSelectedDateStr] = useState<string | null>(todayStr);

  // Modal Date Picker State
  const [showDatePickerModal, setShowDatePickerModal] = useState(false);
  const [modalMonthRef, setModalMonthRef] = useState<Date>(() => new Date());

  // Filter States: HANYA KELAS DAN STATUS
  const [classFilter, setClassFilter] = useState<string>('all');
  const [statusFilter, setStatusFilter] = useState<StatusFilterOption>('all');

  // Modal Dropdown State (Class / Status)
  const [activeFilterModal, setActiveFilterModal] = useState<FilterModalType>(null);

  // Detail Modal State
  const [activeModalSession, setActiveModalSession] = useState<SessionWithDetails | null>(null);

  const weekDays = useMemo(() => getWeekDates(currentWeekRef), [currentWeekRef]);
  const monthYearLabel = useMemo(() => {
    return `${MONTH_NAMES_INDO[currentWeekRef.getMonth()]} ${currentWeekRef.getFullYear()}`;
  }, [currentWeekRef]);

  // Semua sesi dengan detail
  const allSessionsWithDetails: SessionWithDetails[] = useMemo(() => {
    return getSessionsWithDetails();
  }, [getSessionsWithDetails]);

  // Set tanggal yang memiliki sesi (untuk dot kalender)
  const datesWithSessions = useMemo(() => {
    const set = new Set<string>();
    allSessionsWithDetails.forEach((item) => {
      if (item.schedule?.date) {
        set.add(item.schedule.date);
      }
    });
    return set;
  }, [allSessionsWithDetails]);

  // Daftar opsi kelas unik
  const availableClassOptions = useMemo(() => {
    const classNames = new Set<string>();
    schedules.forEach((sch) => {
      if (sch.className) {
        classNames.add(sch.className);
      }
    });
    return Array.from(classNames).sort();
  }, [schedules]);

  // Total praktikan default
  const defaultTotalPractitioners = useMemo(() => {
    const praktikanUsers = users.filter((u) => u.role === 'praktikan');
    return praktikanUsers.length > 0 ? praktikanUsers.length : 32;
  }, [users]);

  // Evaluasi status tampilan sesi (Aktif, Terjadwal, Selesai)
  const getSessionStatusInfo = (session: SessionWithDetails) => {
    if (session.status === 'OPEN') {
      return {
        key: 'OPEN',
        label: 'Aktif',
        color: '#15803D',
        bgColor: '#DCFCE7',
      };
    }

    const isPastOrClosed = Boolean(session.closedAt);
    if (isPastOrClosed) {
      return {
        key: 'CLOSED',
        label: 'Selesai',
        color: '#64748B',
        bgColor: '#F1F5F9',
      };
    }

    return {
      key: 'SCHEDULED',
      label: 'Terjadwal',
      color: '#475569',
      bgColor: '#F1F5F9',
    };
  };

  // Navigasi minggu kalender
  const handlePrevWeek = () => {
    const prev = new Date(currentWeekRef);
    prev.setDate(prev.getDate() - 7);
    setCurrentWeekRef(prev);
  };

  const handleNextWeek = () => {
    const next = new Date(currentWeekRef);
    next.setDate(next.getDate() + 7);
    setCurrentWeekRef(next);
  };

  const handleDaySelect = (dateStr: string) => {
    if (selectedDateStr === dateStr) {
      // Jika diklik lagi, unselect untuk melihat semua tanggal
      setSelectedDateStr(null);
    } else {
      setSelectedDateStr(dateStr);
    }
  };

  // Filter Data (Tanggal Kalender + Filter Kelas + Filter Status)
  const filteredSessions = useMemo(() => {
    return allSessionsWithDetails.filter((item) => {
      const sched = item.schedule;

      // 1. Filter Tanggal Kalender
      if (selectedDateStr) {
        if (!sched?.date || sched.date !== selectedDateStr) return false;
      }

      // 2. Filter Kelas
      if (classFilter !== 'all') {
        if (sched?.className !== classFilter) return false;
      }

      // 3. Filter Status
      if (statusFilter !== 'all') {
        const statusInfo = getSessionStatusInfo(item);
        if (statusInfo.key !== statusFilter) return false;
      }

      return true;
    });
  }, [allSessionsWithDetails, selectedDateStr, classFilter, statusFilter]);

  const onRefresh = () => {
    setRefreshing(true);
    setTimeout(() => {
      setRefreshing(false);
    }, 600);
  };

  const handleToggleSession = (sessionId: string) => {
    const sItem = allSessionsWithDetails.find((item) => item.id === sessionId);
    if (!sItem) return;
    confirmSessionStatusChange({
      session: sItem,
      onConfirm: () => {
        void toggleSessionStatus(sessionId);
      },
    });
  };

  const isAllActive = selectedDateStr === null && classFilter === 'all' && statusFilter === 'all';

  const handleResetAll = () => {
    setSelectedDateStr(null);
    setClassFilter('all');
    setStatusFilter('all');
  };

  const classFilterLabel = useMemo(() => {
    if (classFilter !== 'all') return classFilter;
    return 'Kelas';
  }, [classFilter]);

  const statusFilterLabel = useMemo(() => {
    if (statusFilter === 'OPEN') return 'Aktif';
    if (statusFilter === 'SCHEDULED') return 'Terjadwal';
    if (statusFilter === 'CLOSED') return 'Selesai';
    return 'Status';
  }, [statusFilter]);

  return (
    <View style={styles.screen}>
      <StatusBar style="light" />
      <Stack.Screen options={{ headerShown: false }} />

      {/* ================= BAGIAN ATAS TETAP (HEADER + KALENDER + FILTER) ================= */}
      <View style={styles.fixedTopSection}>
        {/* 1. Header Batik */}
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
              onPress={() => {
                if (router.canGoBack()) {
                  router.back();
                } else {
                  router.replace('/' as Href);
                }
              }}
              activeOpacity={0.7}
              hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}
            >
              <Ionicons name="arrow-back" size={24} color="#FFFFFF" />
            </TouchableOpacity>

            <Text style={styles.headerTitle}>Daftar Sesi</Text>

            <View style={styles.headerRightPlaceholder} />
          </View>
        </View>

        {/* 2. Calendar Strip Card (Persis seperti pada Jadwal Praktikan) */}
        <View style={styles.calendarCard}>
          {/* Month / Year Navigator */}
          <View style={styles.monthNavRow}>
            {/* Center cluster: Left arrow, Month Year title, Right arrow */}
            <View style={styles.monthNavCenterCluster}>
              <TouchableOpacity
                onPress={handlePrevWeek}
                style={styles.navArrowBtn}
                activeOpacity={0.7}
                hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
              >
                <Ionicons name="chevron-back" size={20} color={COLOR_MAROON} />
              </TouchableOpacity>

              <Text style={styles.monthNavTitle}>{monthYearLabel}</Text>

              <TouchableOpacity
                onPress={handleNextWeek}
                style={styles.navArrowBtn}
                activeOpacity={0.7}
                hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
              >
                <Ionicons name="chevron-forward" size={20} color={COLOR_MAROON} />
              </TouchableOpacity>
            </View>

            {/* Tombol Garis Tiga (Pilih Tanggal Kalender) di sisi kanan */}
            <TouchableOpacity
              onPress={() => {
                setModalMonthRef(new Date(selectedDateStr || currentWeekRef));
                setShowDatePickerModal(true);
              }}
              style={styles.datePickerTriggerBtn}
              activeOpacity={0.7}
              hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
            >
              <View style={styles.filterBarsIcon}>
                <View style={[styles.filterBarLine, { width: s(15) }]} />
                <View style={[styles.filterBarLine, { width: s(10) }]} />
                <View style={[styles.filterBarLine, { width: s(5) }]} />
              </View>
            </TouchableOpacity>
          </View>

          {/* 7 Days Strip */}
          <View style={styles.daysStripRow}>
            {weekDays.map((item) => {
              const isSelected = selectedDateStr === item.dateStr;
              const isToday = item.dateStr === todayStr;
              const hasDot = datesWithSessions.has(item.dateStr);

              return (
                <TouchableOpacity
                  key={item.dateStr}
                  style={[styles.dayPill, isSelected && styles.dayPillSelected]}
                  onPress={() => handleDaySelect(item.dateStr)}
                  activeOpacity={0.75}
                >
                  <Text
                    style={[
                      styles.dayLabelText,
                      isSelected && styles.dayLabelTextSelected,
                    ]}
                  >
                    {item.dayLabel}
                  </Text>
                  <Text
                    style={[
                      styles.dayNumberText,
                      isSelected && styles.dayNumberTextSelected,
                    ]}
                  >
                    {item.dateNumber}
                  </Text>

                  {/* Indicator Dot */}
                  <View
                    style={[
                      styles.indicatorDot,
                      isSelected
                        ? styles.indicatorDotWhite
                        : hasDot || isToday
                        ? styles.indicatorDotActive
                        : styles.indicatorDotHidden,
                    ]}
                  />
                </TouchableOpacity>
              );
            })}
          </View>
        </View>

        {/* 3. FILTER BAR: SEMUA, KELAS, STATUS */}
        <View style={styles.filterBarContainer}>
          {/* Filter Semua */}
          <TouchableOpacity
            style={[
              styles.allFilterPill,
              isAllActive && styles.allFilterPillActive,
            ]}
            onPress={handleResetAll}
            activeOpacity={0.75}
          >
            <Text
              style={[
                styles.allFilterPillText,
                isAllActive && styles.allFilterPillTextActive,
              ]}
            >
              Semua
            </Text>
          </TouchableOpacity>

          {/* Filter Kelas */}
          <TouchableOpacity
            style={[
              styles.filterPill,
              classFilter !== 'all' && styles.filterPillActive,
            ]}
            onPress={() => setActiveFilterModal('class')}
            activeOpacity={0.75}
          >
            <Ionicons
              name="layers-outline"
              size={15}
              color={classFilter !== 'all' ? COLOR_MAROON : COLOR_TEXT_DARK}
            />
            <Text
              style={[
                styles.filterPillText,
                classFilter !== 'all' && styles.filterPillTextActive,
              ]}
              numberOfLines={1}
            >
              {classFilterLabel}
            </Text>
            <Ionicons
              name="chevron-down"
              size={14}
              color={classFilter !== 'all' ? COLOR_MAROON : COLOR_TEXT_MUTED}
            />
          </TouchableOpacity>

          {/* Filter Status */}
          <TouchableOpacity
            style={[
              styles.filterPill,
              statusFilter !== 'all' && styles.filterPillActive,
            ]}
            onPress={() => setActiveFilterModal('status')}
            activeOpacity={0.75}
          >
            <Ionicons
              name="checkmark-circle-outline"
              size={15}
              color={statusFilter !== 'all' ? COLOR_MAROON : COLOR_TEXT_DARK}
            />
            <Text
              style={[
                styles.filterPillText,
                statusFilter !== 'all' && styles.filterPillTextActive,
              ]}
              numberOfLines={1}
            >
              {statusFilterLabel}
            </Text>
            <Ionicons
              name="chevron-down"
              size={14}
              color={statusFilter !== 'all' ? COLOR_MAROON : COLOR_TEXT_MUTED}
            />
          </TouchableOpacity>
        </View>
      </View>

      {/* ================= 4. LIST DAFTAR SESI ================= */}
      <FlatList
        data={filteredSessions}
        keyExtractor={(item) => `session-card-${item.id}`}
        contentContainerStyle={[
          styles.listContainer,
          { paddingBottom: Math.max(safeAreaInsets.bottom, s(20)) + s(80) },
        ]}
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl
            refreshing={refreshing || loading}
            onRefresh={onRefresh}
            tintColor={COLOR_MAROON}
          />
        }
        ListEmptyComponent={
          <View style={styles.emptyContainer}>
            <Ionicons name="calendar-outline" size={48} color="#CBD5E1" />
            <Text style={styles.emptyTitle}>Tidak ada sesi praktikum</Text>
            <Text style={styles.emptySubtitle}>
              {selectedDateStr
                ? `Tidak ada sesi praktikum pada ${formatDateIndo(selectedDateStr)}.`
                : 'Tidak ada sesi yang cocok dengan kriteria filter saat ini.'}
            </Text>
            {(selectedDateStr !== null || classFilter !== 'all' || statusFilter !== 'all') && (
              <TouchableOpacity
                style={styles.emptyResetButton}
                onPress={() => {
                  setSelectedDateStr(null);
                  setClassFilter('all');
                  setStatusFilter('all');
                }}
                activeOpacity={0.8}
              >
                <Text style={styles.emptyResetText}>Reset Semua Filter</Text>
              </TouchableOpacity>
            )}
          </View>
        }
        renderItem={({ item }) => {
          const sched = item.schedule;
          const statusInfo = getSessionStatusInfo(item);
          const formattedDate = formatDateIndo(sched?.date) || 'Sen, 28 Apr 2025';
          const startTime = formatTime(sched?.startTime) || '08.00';
          const endTime = formatTime(sched?.endTime) || '10.00';
          const roomName = sched?.room || 'Lab Komputer 01';

          const matchingClass = classes.find((c) => c.id === sched?.classId);
          const studentCount = matchingClass?.capacity || defaultTotalPractitioners;

          return (
            <TouchableOpacity
              style={styles.sessionCard}
              onPress={() => router.push(`/praktikan/${item.id}` as Href)}
              activeOpacity={0.78}
            >
              {/* Baris Atas: Icon Flask, Judul, Subjudul Kelas, Status Pill */}
              <View style={styles.cardHeaderRow}>
                {/* Lab Flask Avatar */}
                <View style={styles.flaskAvatar}>
                  <Ionicons name="flask-outline" size={22} color={COLOR_BUTTON} />
                </View>

                {/* Judul & Kelas */}
                <View style={styles.titleColumn}>
                  <Text style={styles.courseTitle} numberOfLines={1}>
                    {sched?.title || 'Praktikum'}
                  </Text>
                  <Text style={styles.classSubtitle}>
                    {sched?.className || 'Kelas A'}
                  </Text>
                </View>

                {/* Status Badge Pill */}
                <View style={[styles.statusBadge, { backgroundColor: statusInfo.bgColor }]}>
                  <Text style={[styles.statusBadgeText, { color: statusInfo.color }]}>
                    {statusInfo.label}
                  </Text>
                </View>

                {/* Panah Chevron Right */}
                <Ionicons
                  name="chevron-forward"
                  size={18}
                  color="#94A3B8"
                  style={styles.cardChevron}
                />
              </View>

              {/* Baris Bawah: Grid Info 2 Kolom x 2 Baris */}
              <View style={styles.cardGridInfo}>
                {/* Baris 1: Tanggal & Waktu */}
                <View style={styles.gridRow}>
                  <View style={styles.gridItem}>
                    <Ionicons name="calendar-outline" size={15} color={COLOR_TEXT_MUTED} />
                    <Text style={styles.gridText} numberOfLines={1}>
                      {formattedDate}
                    </Text>
                  </View>
                  <View style={styles.gridItem}>
                    <Ionicons name="time-outline" size={15} color={COLOR_TEXT_MUTED} />
                    <Text style={styles.gridText} numberOfLines={1}>
                      {startTime} – {endTime}
                    </Text>
                  </View>
                </View>

                {/* Baris 2: Ruang Lab & Jumlah Praktikan */}
                <View style={[styles.gridRow, { marginTop: s(8) }]}>
                  <View style={styles.gridItem}>
                    <Ionicons name="flask-outline" size={15} color={COLOR_TEXT_MUTED} />
                    <Text style={styles.gridText} numberOfLines={1}>
                      {roomName}
                    </Text>
                  </View>
                  <View style={styles.gridItem}>
                    <Ionicons name="people-outline" size={15} color={COLOR_TEXT_MUTED} />
                    <Text style={styles.gridText} numberOfLines={1}>
                      {studentCount} Praktikan
                    </Text>
                  </View>
                </View>
              </View>
            </TouchableOpacity>
          );
        }}
      />

      {/* ================= 5. MODAL FILTER (KELAS & STATUS) ================= */}
      <Modal
        visible={Boolean(activeFilterModal)}
        transparent
        animationType="fade"
        onRequestClose={() => setActiveFilterModal(null)}
      >
        <TouchableOpacity
          style={styles.modalOverlay}
          activeOpacity={1}
          onPress={() => setActiveFilterModal(null)}
        >
          <View style={styles.modalContentCard} onStartShouldSetResponder={() => true}>
            <View style={styles.modalHeaderRow}>
              <Text style={styles.modalTitle}>
                {activeFilterModal === 'class' ? 'Filter Kelas' : 'Filter Status Sesi'}
              </Text>
              <TouchableOpacity
                onPress={() => setActiveFilterModal(null)}
                hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
              >
                <Ionicons name="close" size={20} color={COLOR_TEXT_MUTED} />
              </TouchableOpacity>
            </View>

            {/* Opsi Filter Kelas */}
            {activeFilterModal === 'class' && (
              <View style={styles.optionsList}>
                <TouchableOpacity
                  style={[
                    styles.optionItem,
                    classFilter === 'all' && styles.optionItemActive,
                  ]}
                  onPress={() => {
                    setClassFilter('all');
                    setActiveFilterModal(null);
                  }}
                >
                  <Text
                    style={[
                      styles.optionText,
                      classFilter === 'all' && styles.optionTextActive,
                    ]}
                  >
                    Semua Kelas
                  </Text>
                  {classFilter === 'all' && (
                    <Ionicons name="checkmark" size={18} color={COLOR_MAROON} />
                  )}
                </TouchableOpacity>

                {availableClassOptions.map((className) => (
                  <TouchableOpacity
                    key={className}
                    style={[
                      styles.optionItem,
                      classFilter === className && styles.optionItemActive,
                    ]}
                    onPress={() => {
                      setClassFilter(className);
                      setActiveFilterModal(null);
                    }}
                  >
                    <Text
                      style={[
                        styles.optionText,
                        classFilter === className && styles.optionTextActive,
                      ]}
                    >
                      {className}
                    </Text>
                    {classFilter === className && (
                      <Ionicons name="checkmark" size={18} color={COLOR_MAROON} />
                    )}
                  </TouchableOpacity>
                ))}
              </View>
            )}

            {/* Opsi Filter Status */}
            {activeFilterModal === 'status' && (
              <View style={styles.optionsList}>
                <TouchableOpacity
                  style={[
                    styles.optionItem,
                    statusFilter === 'all' && styles.optionItemActive,
                  ]}
                  onPress={() => {
                    setStatusFilter('all');
                    setActiveFilterModal(null);
                  }}
                >
                  <Text
                    style={[
                      styles.optionText,
                      statusFilter === 'all' && styles.optionTextActive,
                    ]}
                  >
                    Semua Status
                  </Text>
                  {statusFilter === 'all' && (
                    <Ionicons name="checkmark" size={18} color={COLOR_MAROON} />
                  )}
                </TouchableOpacity>

                <TouchableOpacity
                  style={[
                    styles.optionItem,
                    statusFilter === 'OPEN' && styles.optionItemActive,
                  ]}
                  onPress={() => {
                    setStatusFilter('OPEN');
                    setActiveFilterModal(null);
                  }}
                >
                  <Text
                    style={[
                      styles.optionText,
                      statusFilter === 'OPEN' && styles.optionTextActive,
                    ]}
                  >
                    Aktif (Sedang Berlangsung)
                  </Text>
                  {statusFilter === 'OPEN' && (
                    <Ionicons name="checkmark" size={18} color={COLOR_MAROON} />
                  )}
                </TouchableOpacity>

                <TouchableOpacity
                  style={[
                    styles.optionItem,
                    statusFilter === 'SCHEDULED' && styles.optionItemActive,
                  ]}
                  onPress={() => {
                    setStatusFilter('SCHEDULED');
                    setActiveFilterModal(null);
                  }}
                >
                  <Text
                    style={[
                      styles.optionText,
                      statusFilter === 'SCHEDULED' && styles.optionTextActive,
                    ]}
                  >
                    Terjadwal
                  </Text>
                  {statusFilter === 'SCHEDULED' && (
                    <Ionicons name="checkmark" size={18} color={COLOR_MAROON} />
                  )}
                </TouchableOpacity>

                <TouchableOpacity
                  style={[
                    styles.optionItem,
                    statusFilter === 'CLOSED' && styles.optionItemActive,
                  ]}
                  onPress={() => {
                    setStatusFilter('CLOSED');
                    setActiveFilterModal(null);
                  }}
                >
                  <Text
                    style={[
                      styles.optionText,
                      statusFilter === 'CLOSED' && styles.optionTextActive,
                    ]}
                  >
                    Selesai
                  </Text>
                  {statusFilter === 'CLOSED' && (
                    <Ionicons name="checkmark" size={18} color={COLOR_MAROON} />
                  )}
                </TouchableOpacity>
              </View>
            )}
          </View>
        </TouchableOpacity>
      </Modal>

      {/* ================= 6. MODAL DATE PICKER ================= */}
      <Modal
        visible={showDatePickerModal}
        transparent
        animationType="fade"
        onRequestClose={() => setShowDatePickerModal(false)}
      >
        <TouchableOpacity
          style={styles.modalOverlay}
          activeOpacity={1}
          onPress={() => setShowDatePickerModal(false)}
        >
          <View style={styles.datePickerModalCard} onStartShouldSetResponder={() => true}>
            <View style={styles.modalHeaderRow}>
              <View style={styles.modalTitleWrap}>
                <Ionicons name="calendar-outline" size={20} color={COLOR_MAROON} />
                <Text style={styles.modalTitle}>Pilih Tanggal</Text>
              </View>

              <TouchableOpacity
                onPress={() => setShowDatePickerModal(false)}
                hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
              >
                <Ionicons name="close" size={22} color={COLOR_TEXT_MUTED} />
              </TouchableOpacity>
            </View>

            {/* Modal Month Nav */}
            <View style={styles.modalMonthNavRow}>
              <TouchableOpacity
                onPress={() => {
                  const prev = new Date(modalMonthRef);
                  prev.setMonth(prev.getMonth() - 1);
                  setModalMonthRef(prev);
                }}
                style={styles.modalNavBtn}
                activeOpacity={0.7}
              >
                <Ionicons name="chevron-back" size={18} color={COLOR_MAROON} />
              </TouchableOpacity>

              <Text style={styles.modalMonthNavTitle}>
                {`${MONTH_NAMES_INDO[modalMonthRef.getMonth()]} ${modalMonthRef.getFullYear()}`}
              </Text>

              <TouchableOpacity
                onPress={() => {
                  const next = new Date(modalMonthRef);
                  next.setMonth(next.getMonth() + 1);
                  setModalMonthRef(next);
                }}
                style={styles.modalNavBtn}
                activeOpacity={0.7}
              >
                <Ionicons name="chevron-forward" size={18} color={COLOR_MAROON} />
              </TouchableOpacity>
            </View>

            {/* Weekday Labels */}
            <View style={styles.modalWeekHeaderRow}>
              {['Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab', 'Min'].map((day) => (
                <Text key={day} style={styles.modalWeekHeaderDay}>
                  {day}
                </Text>
              ))}
            </View>

            {/* Calendar Days Grid */}
            <View style={styles.modalDaysGrid}>
              {getMonthCalendarDays(
                modalMonthRef.getFullYear(),
                modalMonthRef.getMonth()
              ).map((cell, idx) => {
                const isSelected = selectedDateStr === cell.dateStr;
                const hasDot = datesWithSessions.has(cell.dateStr);

                return (
                  <TouchableOpacity
                    key={`m-day-${idx}-${cell.dateStr}`}
                    style={[
                      styles.modalDayCell,
                      isSelected && styles.modalDayCellSelected,
                      !cell.isCurrentMonth && styles.modalDayCellOutside,
                    ]}
                    onPress={() => {
                      const pickedDate = new Date(cell.dateStr);
                      setCurrentWeekRef(pickedDate);
                      setSelectedDateStr(cell.dateStr);
                      setShowDatePickerModal(false);
                    }}
                    activeOpacity={0.7}
                  >
                    <Text
                      style={[
                        styles.modalDayCellText,
                        isSelected && styles.modalDayCellTextSelected,
                        !cell.isCurrentMonth && styles.modalDayCellTextOutside,
                      ]}
                    >
                      {cell.day}
                    </Text>

                    {hasDot && (
                      <View
                        style={[
                          styles.modalCellDot,
                          isSelected && styles.modalCellDotSelected,
                        ]}
                      />
                    )}
                  </TouchableOpacity>
                );
              })}
            </View>

            {/* Footer Buttons */}
            <View style={styles.modalFooterRow}>
              <TouchableOpacity
                style={styles.modalTodayBtn}
                onPress={() => {
                  const now = new Date();
                  setCurrentWeekRef(now);
                  setSelectedDateStr(todayStr);
                  setShowDatePickerModal(false);
                }}
                activeOpacity={0.7}
              >
                <Text style={styles.modalTodayBtnText}>Hari Ini</Text>
              </TouchableOpacity>

              <TouchableOpacity
                style={styles.modalCloseBtn}
                onPress={() => setShowDatePickerModal(false)}
                activeOpacity={0.7}
              >
                <Text style={styles.modalCloseBtnText}>Tutup</Text>
              </TouchableOpacity>
            </View>
          </View>
        </TouchableOpacity>
      </Modal>

      {/* ================= 7. MODAL KELOLA SESI PRAKTIKUM ================= */}
      {activeModalSession && (
        <SessionDetailModal
          session={activeModalSession}
          visible={Boolean(activeModalSession)}
          onClose={() => setActiveModalSession(null)}
          onToggleStatus={handleToggleSession}
          isUpdating={updatingSessionIds.includes(activeModalSession.id)}
          statusLogs={getSessionStatusLogs(activeModalSession.id)}
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: COLOR_BG,
  },
  fixedTopSection: {
    backgroundColor: COLOR_BG,
    zIndex: 10,
  },

  /* ================= 1. HEADER DAFTAR SESI ================= */
  headerBackground: {
    width: '100%',
    backgroundColor: COLOR_MAROON,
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
    width: s(40),
    height: s(40),
    alignItems: 'flex-start',
    justifyContent: 'center',
  },
  headerTitle: {
    fontSize: s(18),
    fontWeight: '700',
    color: '#FFFFFF',
    textAlign: 'center',
  },
  headerRightPlaceholder: {
    width: s(40),
  },

  /* ================= 2. CALENDAR STRIP (PERSIS JADWAL PRAKTIKAN) ================= */
  calendarCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: s(16),
    marginHorizontal: s(16),
    marginTop: s(14),
    paddingVertical: s(14),
    paddingHorizontal: s(12),
    borderWidth: 1,
    borderColor: '#F1F5F9',
    shadowColor: '#64748B',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.05,
    shadowRadius: 8,
    elevation: 2,
  },
  monthNavRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
    paddingHorizontal: s(6),
    marginBottom: s(14),
  },
  monthNavCenterCluster: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: s(12),
  },
  navArrowBtn: {
    padding: s(4),
  },
  datePickerTriggerBtn: {
    position: 'absolute',
    right: s(4),
    padding: s(6),
    justifyContent: 'center',
    alignItems: 'center',
  },
  filterBarsIcon: {
    alignItems: 'center',
    justifyContent: 'center',
    gap: s(3),
  },
  filterBarLine: {
    height: s(2),
    backgroundColor: COLOR_MAROON,
    borderRadius: s(1),
  },
  monthNavTitle: {
    fontSize: s(16),
    fontWeight: '700',
    color: COLOR_MAROON,
    letterSpacing: 0.2,
    includeFontPadding: false,
  },
  daysStripRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  dayPill: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: s(6),
    paddingHorizontal: s(6),
    borderRadius: s(12),
    minWidth: s(40),
  },
  dayPillSelected: {
    backgroundColor: COLOR_MAROON,
  },
  dayLabelText: {
    fontSize: s(12),
    fontWeight: '500',
    color: COLOR_TEXT_MUTED,
    marginBottom: s(4),
    includeFontPadding: false,
  },
  dayLabelTextSelected: {
    color: '#FFFFFF',
  },
  dayNumberText: {
    fontSize: s(14),
    fontWeight: '700',
    color: COLOR_TEXT_DARK,
    includeFontPadding: false,
  },
  dayNumberTextSelected: {
    color: '#FFFFFF',
  },
  indicatorDot: {
    width: s(4),
    height: s(4),
    borderRadius: s(2),
    marginTop: s(4),
  },
  indicatorDotWhite: {
    backgroundColor: '#FFFFFF',
  },
  indicatorDotActive: {
    backgroundColor: COLOR_MAROON,
  },
  indicatorDotHidden: {
    backgroundColor: 'transparent',
  },

  /* ================= 3. FILTER BAR (SEMUA, KELAS & STATUS) ================= */
  filterBarContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: s(16),
    paddingTop: s(10),
    paddingBottom: s(10),
    backgroundColor: COLOR_BG,
    gap: s(8),
  },
  allFilterPill: {
    paddingVertical: s(9),
    paddingHorizontal: s(16),
    borderRadius: s(20),
    backgroundColor: COLOR_WHITE,
    borderWidth: 1,
    borderColor: COLOR_BORDER,
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.05,
    shadowRadius: 3,
    elevation: 2,
  },
  allFilterPillActive: {
    backgroundColor: COLOR_MAROON,
    borderColor: COLOR_MAROON,
  },
  allFilterPillText: {
    fontSize: s(12),
    fontWeight: '600',
    color: COLOR_TEXT_MUTED,
  },
  allFilterPillTextActive: {
    color: '#FFFFFF',
    fontWeight: '700',
  },
  filterPill: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: COLOR_WHITE,
    borderWidth: 1,
    borderColor: COLOR_BORDER,
    borderRadius: s(20),
    paddingVertical: s(9),
    paddingHorizontal: s(12),
    gap: s(6),
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.05,
    shadowRadius: 3,
    elevation: 2,
  },
  filterPillActive: {
    borderColor: COLOR_MAROON,
    backgroundColor: '#FFF5F6',
  },
  filterPillText: {
    fontSize: s(12),
    fontWeight: '600',
    color: COLOR_TEXT_DARK,
    flexShrink: 1,
  },
  filterPillTextActive: {
    color: COLOR_MAROON,
    fontWeight: '700',
  },

  /* ================= 4. LIST CONTAINER & CARDS ================= */
  listContainer: {
    paddingHorizontal: s(16),
    paddingTop: s(4),
  },
  sessionCard: {
    backgroundColor: COLOR_WHITE,
    borderRadius: s(18),
    borderWidth: 1,
    borderColor: COLOR_CARD_BORDER,
    padding: s(16),
    marginBottom: s(12),
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.05,
    shadowRadius: 6,
    elevation: 2,
    position: 'relative',
  },
  cardHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  flaskAvatar: {
    width: s(44),
    height: s(44),
    borderRadius: s(12),
    backgroundColor: '#FDF2F4',
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: s(12),
  },
  titleColumn: {
    flex: 1,
    paddingRight: s(6),
  },
  courseTitle: {
    fontSize: s(15),
    fontWeight: '700',
    color: COLOR_TEXT_DARK,
    lineHeight: s(20),
  },
  classSubtitle: {
    fontSize: s(13),
    fontWeight: '500',
    color: COLOR_TEXT_MUTED,
    marginTop: s(2),
  },
  statusBadge: {
    paddingHorizontal: s(10),
    paddingVertical: s(4),
    borderRadius: s(12),
    marginRight: s(4),
  },
  statusBadgeText: {
    fontSize: s(11),
    fontWeight: '700',
  },
  cardChevron: {
    marginLeft: s(2),
  },

  /* Card Grid Info 2 Kolom x 2 Baris */
  cardGridInfo: {
    marginTop: s(14),
    paddingTop: s(12),
    borderTopWidth: 1,
    borderTopColor: '#F8FAFC',
  },
  gridRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  gridItem: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: s(6),
  },
  gridText: {
    fontSize: s(12),
    color: COLOR_TEXT_DARK,
    fontWeight: '500',
    flexShrink: 1,
  },

  /* Empty State */
  emptyContainer: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: s(50),
    paddingHorizontal: s(24),
  },
  emptyTitle: {
    fontSize: s(16),
    fontWeight: '700',
    color: COLOR_TEXT_DARK,
    marginTop: s(12),
  },
  emptySubtitle: {
    fontSize: s(13),
    color: COLOR_TEXT_MUTED,
    textAlign: 'center',
    marginTop: s(4),
    lineHeight: s(18),
  },
  emptyResetButton: {
    marginTop: s(16),
    backgroundColor: COLOR_MAROON,
    paddingHorizontal: s(18),
    paddingVertical: s(10),
    borderRadius: s(20),
  },
  emptyResetText: {
    color: '#FFFFFF',
    fontSize: s(13),
    fontWeight: '600',
  },

  /* ================= 5. MODAL FILTER ================= */
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.45)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: s(24),
  },
  modalContentCard: {
    width: '100%',
    maxWidth: s(340),
    backgroundColor: COLOR_WHITE,
    borderRadius: s(20),
    padding: s(20),
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.15,
    shadowRadius: 16,
    elevation: 8,
  },
  modalHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingBottom: s(14),
    borderBottomWidth: 1,
    borderBottomColor: '#F1F5F9',
    marginBottom: s(10),
  },
  modalTitle: {
    fontSize: s(15),
    fontWeight: '700',
    color: COLOR_TEXT_DARK,
  },
  optionsList: {
    gap: s(6),
  },
  optionItem: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: s(12),
    paddingHorizontal: s(12),
    borderRadius: s(12),
    backgroundColor: '#F8FAFC',
  },
  optionItemActive: {
    backgroundColor: '#FFF5F6',
  },
  optionText: {
    fontSize: s(13),
    color: COLOR_TEXT_DARK,
    fontWeight: '500',
  },
  optionTextActive: {
    color: COLOR_MAROON,
    fontWeight: '700',
  },

  /* ================= 6. MODAL DATE PICKER ================= */
  datePickerModalCard: {
    width: '100%',
    maxWidth: s(350),
    backgroundColor: '#FFFFFF',
    borderRadius: s(20),
    padding: s(18),
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.18,
    shadowRadius: 16,
    elevation: 10,
  },
  modalTitleWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: s(8),
  },
  modalMonthNavRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: s(8),
    marginBottom: s(12),
  },
  modalNavBtn: {
    padding: s(6),
  },
  modalMonthNavTitle: {
    fontSize: s(15),
    fontWeight: '700',
    color: COLOR_MAROON,
  },
  modalWeekHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-around',
    marginBottom: s(8),
  },
  modalWeekHeaderDay: {
    width: `${100 / 7}%`,
    textAlign: 'center',
    fontSize: s(12),
    fontWeight: '600',
    color: COLOR_TEXT_MUTED,
  },
  modalDaysGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    marginBottom: s(14),
  },
  modalDayCell: {
    width: `${100 / 7}%`,
    height: s(38),
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: s(10),
    marginVertical: s(2),
  },
  modalDayCellSelected: {
    backgroundColor: COLOR_MAROON,
  },
  modalDayCellOutside: {
    opacity: 0.35,
  },
  modalDayCellText: {
    fontSize: s(13),
    fontWeight: '600',
    color: COLOR_TEXT_DARK,
  },
  modalDayCellTextSelected: {
    color: '#FFFFFF',
  },
  modalDayCellTextOutside: {
    color: COLOR_TEXT_MUTED,
  },
  modalCellDot: {
    width: s(4),
    height: s(4),
    borderRadius: s(2),
    backgroundColor: COLOR_MAROON,
    marginTop: s(2),
  },
  modalCellDotSelected: {
    backgroundColor: '#FFFFFF',
  },
  modalFooterRow: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    gap: s(10),
    paddingTop: s(10),
    borderTopWidth: 1,
    borderTopColor: '#F1F5F9',
  },
  modalTodayBtn: {
    paddingVertical: s(8),
    paddingHorizontal: s(14),
    borderRadius: s(12),
    backgroundColor: '#FDE8EC',
  },
  modalTodayBtnText: {
    fontSize: s(13),
    fontWeight: '600',
    color: COLOR_MAROON,
  },
  modalCloseBtn: {
    paddingVertical: s(8),
    paddingHorizontal: s(14),
    borderRadius: s(12),
    backgroundColor: '#F1F5F9',
  },
  modalCloseBtnText: {
    fontSize: s(13),
    fontWeight: '600',
    color: COLOR_TEXT_MUTED,
  },
});
