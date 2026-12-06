import React, { useMemo, useState } from 'react';
import { Stack, useRouter, type Href } from 'expo-router';
import {
  Dimensions,
  FlatList,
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
import type { Schedule, Session, SessionStatus } from '@/types';
import { useSessionContext } from '@/context/session-context';
import { BatikBackground } from '@/components/common/batik-background';
import {
  findSessionRoom,
  getClassTitle,
  getMeetingLabel,
  getPlaceLabel,
  getSessionStatusLabel,
  getTopicLabel,
  toLocalDateKey,
} from '@/features/praktikan/session-display';
import { pickCourseIcon } from '@/utils/course-icon';

const { width: SCREEN_WIDTH } = Dimensions.get('window');
const SCALE = Math.min(Math.max(SCREEN_WIDTH / 402, 0.85), 1.25);
// Skala ukuran layar
const s = (val: number) => Math.round(val * SCALE);

const COLOR_BG = '#FFFFFF';
const COLOR_MAROON = '#64102A';
const COLOR_BUTTON = '#791636';
const COLOR_TEXT_DARK = '#1E293B';
const COLOR_TEXT_MUTED = '#64748B';

type ScheduledSession = { session: Session; schedule: Schedule };
type FilterType = 'all' | 'today' | 'thisWeek';

const MONTH_NAMES_INDO = [
  'Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni',
  'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'
];

const DAY_NAMES_INDO = ['Min', 'Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab'];

const STATUS_BADGE_COLORS: Record<SessionStatus, { bg: string; text: string }> = {
  SCHEDULED: { bg: '#EFF6FF', text: '#1D4ED8' },
  OPEN: { bg: '#F0FDF4', text: '#16A34A' },
  CLOSED: { bg: '#F1F5F9', text: '#64748B' },
};

// Ubah ke kunci tanggal
function toCalendarKey(d: Date) {
  // Tambah nol depan
  const pad = (n: number) => n.toString().padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

// Ubah kunci tanggal
function parseCalendarKey(dateStr: string) {
  return new Date(`${dateStr}T00:00:00`);
}

// Format tanggal Indonesia
function formatDateIndo(dateStr?: string) {
  if (!dateStr) return '';
  try {
    const d = parseCalendarKey(dateStr);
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

// Ambil tanggal sepekan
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
      dateStr: toCalendarKey(d),
      dayLabel: dayHeaders[i],
      dateNumber: d.getDate(),
    });
  }
  return week;
}

// Susun kalender bulanan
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
      dateStr: toCalendarKey(dateObj),
      isCurrentMonth: false,
    });
  }

  for (let i = 1; i <= daysInMonth; i++) {
    const dateObj = new Date(year, month, i);
    days.push({
      day: i,
      dateStr: toCalendarKey(dateObj),
      isCurrentMonth: true,
    });
  }

  const remaining = (7 - (days.length % 7)) % 7;
  for (let i = 1; i <= remaining; i++) {
    const dateObj = new Date(year, month + 1, i);
    days.push({
      day: i,
      dateStr: toCalendarKey(dateObj),
      isCurrentMonth: false,
    });
  }

  return days;
}

// Halaman jadwal praktikan
export default function PraktikanJadwalScreen() {
  const router = useRouter();
  const safeAreaInsets = useSafeAreaInsets();
  const { schedules, sessions, rooms, loading } = useSessionContext();
  const [refreshing, setRefreshing] = useState(false);

  const todayStr = useMemo(() => toLocalDateKey(), []);

  const [currentWeekRef, setCurrentWeekRef] = useState<Date>(() => new Date());
  const [selectedDateStr, setSelectedDateStr] = useState<string | null>(todayStr);
  const [activeFilter, setActiveFilter] = useState<FilterType | null>(null);

  const [showDatePickerModal, setShowDatePickerModal] = useState(false);
  const [modalMonthRef, setModalMonthRef] = useState<Date>(() => new Date());

  const weekDays = useMemo(() => getWeekDates(currentWeekRef), [currentWeekRef]);
  const monthYearLabel = useMemo(() => {
    return `${MONTH_NAMES_INDO[currentWeekRef.getMonth()]} ${currentWeekRef.getFullYear()}`;
  }, [currentWeekRef]);

  const scheduledSessions: ScheduledSession[] = useMemo(() => {
    // Kunci urutan sesi
    const sortKey = (item: ScheduledSession) =>
      item.session.startAt || `${item.schedule.date}T${item.schedule.startTime || '00:00'}`;
    return sessions
      .flatMap((session) => {
        const schedule = schedules.find((item) => item.id === session.scheduleId);
        return schedule ? [{ session, schedule }] : [];
      })
      .sort((a, b) => {
        const aMs = Date.parse(sortKey(a));
        const bMs = Date.parse(sortKey(b));
        if (Number.isFinite(aMs) && Number.isFinite(bMs)) return aMs - bMs;
        return sortKey(a).localeCompare(sortKey(b));
      });
  }, [sessions, schedules]);

  const datesWithSessions = useMemo(() => {
    const set = new Set<string>();
    scheduledSessions.forEach((item) => {
      if (item.schedule.date) {
        set.add(item.schedule.date);
      }
    });
    return set;
  }, [scheduledSessions]);

  const filteredSessions = useMemo(() => {
    if (selectedDateStr) {
      return scheduledSessions.filter((s) => s.schedule.date === selectedDateStr);
    }

    if (activeFilter === 'today') {
      return scheduledSessions.filter((s) => s.schedule.date === todayStr);
    }

    if (activeFilter === 'thisWeek') {
      const weekDateStrs = new Set(weekDays.map((w) => w.dateStr));
      return scheduledSessions.filter((s) => weekDateStrs.has(s.schedule.date));
    }

    return scheduledSessions;
  }, [scheduledSessions, selectedDateStr, activeFilter, todayStr, weekDays]);

  // Muat ulang data
  const onRefresh = () => {
    setRefreshing(true);
    setTimeout(() => {
      setRefreshing(false);
    }, 800);
  };

  // Pindah pekan sebelumnya
  const handlePrevWeek = () => {
    const prev = new Date(currentWeekRef);
    prev.setDate(prev.getDate() - 7);
    setCurrentWeekRef(prev);
  };

  // Pindah pekan berikutnya
  const handleNextWeek = () => {
    const next = new Date(currentWeekRef);
    next.setDate(next.getDate() + 7);
    setCurrentWeekRef(next);
  };

  // Pilih tanggal kalender
  const handleDaySelect = (dateStr: string) => {
    if (selectedDateStr === dateStr) {
      setSelectedDateStr(null);
      setActiveFilter('all');
    } else {
      setSelectedDateStr(dateStr);
      setActiveFilter(null);
    }
  };

  // Ganti filter jadwal
  const handleFilterPress = (filter: FilterType) => {
    setActiveFilter(filter);
    if (filter === 'all') {
      setSelectedDateStr(null);
    } else if (filter === 'today') {
      setSelectedDateStr(todayStr);
    } else {
      setSelectedDateStr(null);
    }
  };

  // Buka detail sesi
  const handleSessionPress = (sessionId: string) => {
    router.push(`/praktikan/${sessionId}` as Href);
  };

  return (
    <View style={styles.screen}>
      <StatusBar style="light" />
      <Stack.Screen options={{ headerShown: false }} />

      <View style={styles.fixedTopSection}>
        <View
          style={[
            styles.headerBackground,
            { paddingTop: Math.max(safeAreaInsets.top, s(20)) + s(14) },
          ]}
        >
          <BatikBackground />
          <View style={styles.headerTitleContainer}>
            <Text style={styles.headerTitle}>Jadwal Praktikum</Text>
          </View>
        </View>

        <View style={styles.calendarCard}>
          <View style={styles.monthNavRow}>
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

            <TouchableOpacity
              onPress={() => {
                setModalMonthRef(
                  selectedDateStr ? parseCalendarKey(selectedDateStr) : new Date(currentWeekRef),
                );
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

          <View style={styles.daysStripRow}>
            {weekDays.map((item) => {
              const isSelected = selectedDateStr === item.dateStr;
              const isToday = item.dateStr === todayStr;
              const hasDot = datesWithSessions.has(item.dateStr);

              return (
                <TouchableOpacity
                  key={item.dateStr}
                  style={[
                    styles.dayPill,
                    isSelected && styles.dayPillSelected,
                  ]}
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

        <View style={styles.filterPillsRow}>
          <TouchableOpacity
            style={[
              styles.filterPill,
              activeFilter === 'all' && styles.filterPillActive,
            ]}
            onPress={() => handleFilterPress('all')}
            activeOpacity={0.8}
          >
            <Text
              style={[
                styles.filterPillText,
                activeFilter === 'all' && styles.filterPillTextActive,
              ]}
            >
              Semua
            </Text>
          </TouchableOpacity>

          <TouchableOpacity
            style={[
              styles.filterPill,
              (activeFilter === 'today' || (selectedDateStr === todayStr && !activeFilter)) &&
                styles.filterPillActive,
            ]}
            onPress={() => handleFilterPress('today')}
            activeOpacity={0.8}
          >
            <Text
              style={[
                styles.filterPillText,
                (activeFilter === 'today' || (selectedDateStr === todayStr && !activeFilter)) &&
                  styles.filterPillTextActive,
              ]}
            >
              Hari ini
            </Text>
          </TouchableOpacity>

          <TouchableOpacity
            style={[
              styles.filterPill,
              activeFilter === 'thisWeek' && styles.filterPillActive,
            ]}
            onPress={() => handleFilterPress('thisWeek')}
            activeOpacity={0.8}
          >
            <Text
              style={[
                styles.filterPillText,
                activeFilter === 'thisWeek' && styles.filterPillTextActive,
              ]}
            >
              Minggu Ini
            </Text>
          </TouchableOpacity>
        </View>
      </View>

      <FlatList
        data={filteredSessions}
        keyExtractor={(item) => `sched-card-${item.session.id}`}
        contentContainerStyle={styles.listContentContainer}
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
            <Text style={styles.emptyTitle}>Tidak ada praktikum</Text>
            <Text style={styles.emptySubtitle}>
              {selectedDateStr
                ? `Tidak ada jadwal praktikum pada ${formatDateIndo(selectedDateStr)}.`
                : 'Tidak ada jadwal praktikum pada periode ini'}
            </Text>
            {selectedDateStr && (
              <TouchableOpacity
                style={styles.emptyResetBtn}
                onPress={() => handleFilterPress('all')}
                activeOpacity={0.8}
              >
                <Text style={styles.emptyResetText}>Lihat Semua Jadwal</Text>
              </TouchableOpacity>
            )}
          </View>
        }
        renderItem={({ item }) => {
          const formattedDate = formatDateIndo(item.schedule.date) || '-';
          const timeLabel =
            item.schedule.startTime && item.schedule.endTime
              ? `${item.schedule.startTime} – ${item.schedule.endTime}`
              : '-';
          const subtitle = [
            getMeetingLabel(item.schedule.sessionNumber, ''),
            getTopicLabel(item.schedule),
          ]
            .filter(Boolean)
            .join(' · ');
          const placeLabel = getPlaceLabel(findSessionRoom(item.session, rooms), item.schedule);
          const statusColors = STATUS_BADGE_COLORS[item.session.status] ?? STATUS_BADGE_COLORS.SCHEDULED;

          return (
            <TouchableOpacity
              style={styles.scheduleCard}
              onPress={() => handleSessionPress(item.session.id)}
              activeOpacity={0.75}
            >
              <View style={styles.flaskAvatar}>
                <Ionicons name={pickCourseIcon(item.schedule.courseName)} size={24} color={COLOR_BUTTON} />
              </View>

              <View style={styles.cardInfoCol}>
                <View style={styles.titleRow}>
                  <Text style={[styles.courseTitle, styles.titleFlex]} numberOfLines={1}>
                    {getClassTitle(item.schedule, 'Praktikum')}
                  </Text>
                  <View style={[styles.statusBadge, { backgroundColor: statusColors.bg }]}>
                    <Text style={[styles.statusBadgeText, { color: statusColors.text }]}>
                      {getSessionStatusLabel(item.session.status)}
                    </Text>
                  </View>
                </View>
                {subtitle ? (
                  <Text style={styles.sessionSubtitle} numberOfLines={1}>
                    {subtitle}
                  </Text>
                ) : null}

                <View style={styles.metaRow}>
                  <Ionicons
                    name="calendar-outline"
                    size={13}
                    color={COLOR_TEXT_MUTED}
                  />
                  <Text style={styles.metaText}>{formattedDate}</Text>
                </View>

                <View style={styles.metaRow}>
                  <Ionicons
                    name="time-outline"
                    size={13}
                    color={COLOR_TEXT_MUTED}
                  />
                  <Text style={styles.metaText}>{timeLabel}</Text>
                </View>

                <View style={styles.metaRow}>
                  <Ionicons
                    name="location-outline"
                    size={13}
                    color={COLOR_TEXT_MUTED}
                  />
                  <Text style={styles.metaText} numberOfLines={1}>
                    {placeLabel}
                  </Text>
                </View>
              </View>

              <Ionicons name="chevron-forward" size={18} color="#94A3B8" />
            </TouchableOpacity>
          );
        }}
      />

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
          <View style={styles.modalCard} onStartShouldSetResponder={() => true}>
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

            <View style={styles.modalWeekHeaderRow}>
              {['Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab', 'Min'].map((day) => (
                <Text key={day} style={styles.modalWeekHeaderDay}>
                  {day}
                </Text>
              ))}
            </View>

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
                      const pickedDate = parseCalendarKey(cell.dateStr);
                      setCurrentWeekRef(pickedDate);
                      setSelectedDateStr(cell.dateStr);
                      setActiveFilter(null);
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

            <View style={styles.modalFooterRow}>
              <TouchableOpacity
                style={styles.modalTodayBtn}
                onPress={() => {
                  const now = new Date();
                  setCurrentWeekRef(now);
                  setSelectedDateStr(todayStr);
                  setActiveFilter('today');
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

  headerBackground: {
    width: '100%',
    backgroundColor: '#64102A',
    paddingHorizontal: s(20),
    paddingBottom: s(22),
    position: 'relative',
    overflow: 'hidden',
  },
  headerTitleContainer: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerTitle: {
    fontSize: s(20),
    fontWeight: '700',
    color: '#FFFFFF',
    letterSpacing: 0.3,
  },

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

  filterPillsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: s(16),
    marginTop: s(10),
    marginBottom: s(2),
    gap: s(6),
  },
  filterPill: {
    flex: 1,
    paddingVertical: s(8),
    paddingHorizontal: s(4),
    borderRadius: s(20),
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    alignItems: 'center',
    justifyContent: 'center',
  },
  filterPillActive: {
    backgroundColor: COLOR_MAROON,
    borderColor: COLOR_MAROON,
  },
  filterPillText: {
    fontSize: s(11.5),
    fontWeight: '600',
    color: COLOR_TEXT_MUTED,
    includeFontPadding: false,
  },
  filterPillTextActive: {
    color: '#FFFFFF',
  },

  listContentContainer: {
    paddingHorizontal: s(16),
    paddingTop: s(2),
    paddingBottom: s(36),
    gap: s(10),
  },
  scheduleCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: s(16),
    padding: s(14),
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1,
    borderColor: '#F1F5F9',
    shadowColor: '#64748B',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.05,
    shadowRadius: 8,
    elevation: 2,
  },
  flaskAvatar: {
    width: s(44),
    height: s(44),
    borderRadius: s(22),
    backgroundColor: '#FDE8EC',
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: s(12),
  },
  cardInfoCol: {
    flex: 1,
    paddingRight: s(8),
  },
  courseTitle: {
    fontSize: s(14.5),
    fontWeight: '700',
    color: COLOR_TEXT_DARK,
    marginBottom: s(2),
    includeFontPadding: false,
  },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: s(6),
  },
  titleFlex: {
    flex: 1,
  },
  statusBadge: {
    paddingHorizontal: s(8),
    paddingVertical: s(2),
    borderRadius: s(10),
    marginBottom: s(2),
  },
  statusBadgeText: {
    fontSize: s(10.5),
    fontWeight: '700',
  },
  sessionSubtitle: {
    fontSize: s(12),
    fontWeight: '500',
    color: COLOR_TEXT_MUTED,
    marginBottom: s(4),
    includeFontPadding: false,
  },
  metaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: s(2),
    gap: s(6),
  },
  metaText: {
    fontSize: s(12),
    fontWeight: '400',
    color: COLOR_TEXT_MUTED,
    includeFontPadding: false,
  },

  emptyContainer: {
    backgroundColor: '#FFFFFF',
    borderRadius: s(16),
    padding: s(24),
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: s(4),
    marginBottom: s(14),
    borderWidth: 1,
    borderColor: '#F1F5F9',
    shadowColor: '#64748B',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.05,
    shadowRadius: 8,
    elevation: 2,
  },
  emptyTitle: {
    fontSize: s(16),
    fontWeight: '700',
    color: COLOR_TEXT_DARK,
    marginTop: s(10),
    marginBottom: s(4),
  },
  emptySubtitle: {
    fontSize: s(12.5),
    color: COLOR_TEXT_MUTED,
    textAlign: 'center',
    lineHeight: s(18),
    marginBottom: s(14),
  },
  emptyResetBtn: {
    backgroundColor: '#FDE8EC',
    paddingVertical: s(8),
    paddingHorizontal: s(16),
    borderRadius: s(20),
  },
  emptyResetText: {
    fontSize: s(12.5),
    fontWeight: '600',
    color: COLOR_MAROON,
  },

  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.45)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: s(20),
  },
  modalCard: {
    width: '100%',
    maxWidth: s(360),
    backgroundColor: '#FFFFFF',
    borderRadius: s(20),
    padding: s(18),
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.15,
    shadowRadius: 12,
    elevation: 6,
  },
  modalHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: s(14),
  },
  modalTitleWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: s(8),
  },
  modalTitle: {
    fontSize: s(16),
    fontWeight: '700',
    color: COLOR_TEXT_DARK,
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
