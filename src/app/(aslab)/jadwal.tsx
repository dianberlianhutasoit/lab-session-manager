import { Ionicons } from '@expo/vector-icons';
import { StatusBar } from 'expo-status-bar';
import React, { useMemo, useState } from 'react';
import {
  Alert,
  Dimensions,
  FlatList,
  Modal,
  Platform,
  RefreshControl,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { AslabHeader } from '@/components/aslab/aslab-header';
import { SessionDetailModal } from '@/components/asisten/session-detail-modal';
import { SessionFormModal } from '@/components/asisten/session-form-modal';
import { useSessionContext, type SessionWithDetails } from '@/context/session-context';
import { formatClassName, formatScheduleTime } from '@/features/aslab/aslab-dashboard-helpers';
import { useNow } from '@/features/aslab/use-now';
import type { SessionScheduleFormInput } from '@/types';

const { width: SCREEN_WIDTH } = Dimensions.get('window');
const SCALE = Math.min(Math.max(SCREEN_WIDTH / 402, 0.85), 1.25);
const s = (val: number) => Math.round(val * SCALE);

// Token warna identik dengan halaman Jadwal asprak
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
const WEEK_HEADERS = ['Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab', 'Min'];

const STATUS_OPTIONS: { key: StatusFilterOption; label: string }[] = [
  { key: 'all', label: 'Semua Status' },
  { key: 'OPEN', label: 'Aktif (Sedang Berlangsung)' },
  { key: 'SCHEDULED', label: 'Terjadwal' },
  { key: 'CLOSED', label: 'Selesai' },
];

/** YYYY-MM-DD berdasarkan zona waktu lokal (bukan UTC). */
function toLocalDateStr(d: Date): string {
  const pad = (n: number) => n.toString().padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

function formatDateIndo(dateStr?: string): string {
  if (!dateStr) return '-';
  const d = new Date(`${dateStr}T00:00:00`);
  if (Number.isNaN(d.getTime())) return dateStr;
  return `${DAY_NAMES_INDO[d.getDay()]}, ${d.getDate()} ${MONTH_NAMES_INDO[d.getMonth()].slice(0, 3)} ${d.getFullYear()}`;
}

function getWeekDates(refDate: Date) {
  const dayOfWeek = refDate.getDay() === 0 ? 7 : refDate.getDay();
  const monday = new Date(refDate.getFullYear(), refDate.getMonth(), refDate.getDate() - (dayOfWeek - 1));
  return WEEK_HEADERS.map((dayLabel, i) => {
    const d = new Date(monday.getFullYear(), monday.getMonth(), monday.getDate() + i);
    return { dateStr: toLocalDateStr(d), dayLabel, dateNumber: d.getDate() };
  });
}

function getMonthCalendarDays(year: number, month: number) {
  let startDayOfWeek = new Date(year, month, 1).getDay() - 1;
  if (startDayOfWeek === -1) startDayOfWeek = 6;
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const days: { day: number; dateStr: string; isCurrentMonth: boolean }[] = [];

  for (let i = startDayOfWeek; i > 0; i--) {
    const d = new Date(year, month, 1 - i);
    days.push({ day: d.getDate(), dateStr: toLocalDateStr(d), isCurrentMonth: false });
  }
  for (let i = 1; i <= daysInMonth; i++) {
    days.push({ day: i, dateStr: toLocalDateStr(new Date(year, month, i)), isCurrentMonth: true });
  }
  const remaining = (7 - (days.length % 7)) % 7;
  for (let i = 1; i <= remaining; i++) {
    const d = new Date(year, month + 1, i);
    days.push({ day: i, dateStr: toLocalDateStr(d), isCurrentMonth: false });
  }
  return days;
}

function getSessionStatusInfo(session: SessionWithDetails) {
  if (session.status === 'OPEN') {
    return { key: 'OPEN' as const, label: 'Aktif', color: '#15803D', bgColor: '#DCFCE7' };
  }
  if (session.closedAt) {
    return { key: 'CLOSED' as const, label: 'Selesai', color: '#64748B', bgColor: '#F1F5F9' };
  }
  return { key: 'SCHEDULED' as const, label: 'Terjadwal', color: '#475569', bgColor: '#F1F5F9' };
}

function confirmAction(title: string, message: string, onConfirm: () => void) {
  if (Platform.OS === 'web') {
    if (typeof window !== 'undefined' && window.confirm(`${title}\n\n${message}`)) onConfirm();
    return;
  }
  Alert.alert(title, message, [
    { text: 'Batal', style: 'cancel' },
    { text: 'Hapus', style: 'destructive', onPress: onConfirm },
  ]);
}

export default function AslabJadwalScreen() {
  const insets = useSafeAreaInsets();
  const {
    schedules,
    classes,
    users,
    loading,
    getSessionsWithDetails,
    getSessionStatusLogs,
    createSessionSchedule,
    updateSessionSchedule,
    deleteSessionSchedule,
  } = useSessionContext();
  const now = useNow();
  const todayStr = useMemo(() => toLocalDateStr(new Date(now)), [now]);

  const [refreshing, setRefreshing] = useState(false);
  const [currentWeekRef, setCurrentWeekRef] = useState<Date>(() => new Date());
  const [selectedDateStr, setSelectedDateStr] = useState<string | null>(() =>
    toLocalDateStr(new Date())
  );
  const [showDatePickerModal, setShowDatePickerModal] = useState(false);
  const [modalMonthRef, setModalMonthRef] = useState<Date>(() => new Date());
  const [classFilter, setClassFilter] = useState<string>('all');
  const [statusFilter, setStatusFilter] = useState<StatusFilterOption>('all');
  const [activeFilterModal, setActiveFilterModal] = useState<FilterModalType>(null);

  // Detail (read-only) & form CRUD
  const [detailSession, setDetailSession] = useState<SessionWithDetails | null>(null);
  const [formVisible, setFormVisible] = useState(false);
  const [editingSession, setEditingSession] = useState<SessionWithDetails | null>(null);

  const weekDays = useMemo(() => getWeekDates(currentWeekRef), [currentWeekRef]);
  const monthYearLabel = `${MONTH_NAMES_INDO[currentWeekRef.getMonth()]} ${currentWeekRef.getFullYear()}`;

  const allSessions = useMemo(() => getSessionsWithDetails(), [getSessionsWithDetails]);

  const datesWithSessions = useMemo(() => {
    const set = new Set<string>();
    allSessions.forEach((item) => {
      if (item.schedule?.date) set.add(item.schedule.date);
    });
    return set;
  }, [allSessions]);

  const availableClassOptions = useMemo(() => {
    const names = new Set<string>();
    schedules.forEach((sch) => {
      if (sch.className) names.add(sch.className);
    });
    return Array.from(names).sort();
  }, [schedules]);

  const assistants = useMemo(
    () => users.filter((u) => u.role === 'asprak' || u.role === 'asisten'),
    [users]
  );

  const defaultTotalPractitioners = useMemo(() => {
    const praktikan = users.filter((u) => u.role === 'praktikan');
    return praktikan.length > 0 ? praktikan.length : 32;
  }, [users]);

  const filteredSessions = useMemo(
    () =>
      allSessions
        .filter((item) => {
          const sched = item.schedule;
          if (selectedDateStr && sched?.date !== selectedDateStr) return false;
          if (classFilter !== 'all' && sched?.className !== classFilter) return false;
          if (statusFilter !== 'all' && getSessionStatusInfo(item).key !== statusFilter) return false;
          return true;
        })
        .sort((a, b) => {
          const aKey = `${a.schedule?.date ?? ''} ${a.schedule?.startTime ?? ''}`;
          const bKey = `${b.schedule?.date ?? ''} ${b.schedule?.startTime ?? ''}`;
          return aKey.localeCompare(bKey);
        }),
    [allSessions, selectedDateStr, classFilter, statusFilter]
  );

  const isAllActive = selectedDateStr === null && classFilter === 'all' && statusFilter === 'all';
  const classFilterLabel = classFilter !== 'all' ? classFilter : 'Kelas';
  const statusFilterLabel =
    statusFilter === 'OPEN'
      ? 'Aktif'
      : statusFilter === 'SCHEDULED'
        ? 'Terjadwal'
        : statusFilter === 'CLOSED'
          ? 'Selesai'
          : 'Status';

  const onRefresh = () => {
    setRefreshing(true);
    setTimeout(() => setRefreshing(false), 600);
  };

  const shiftWeek = (days: number) => {
    const next = new Date(currentWeekRef);
    next.setDate(next.getDate() + days);
    setCurrentWeekRef(next);
  };

  // ================= CRUD SESI =================
  const openCreateForm = () => {
    setEditingSession(null);
    setFormVisible(true);
  };

  const openEditForm = (session: SessionWithDetails) => {
    setEditingSession(session);
    setFormVisible(true);
  };

  const handleSubmitForm = async (input: SessionScheduleFormInput) => {
    // Error dilempar agar ditampilkan oleh SessionFormModal.
    if (editingSession) {
      const ok = await updateSessionSchedule(editingSession.id, input);
      if (!ok) throw new Error('Sesi tidak ditemukan atau gagal diperbarui.');
    } else {
      await createSessionSchedule(input);
    }
  };

  const handleDelete = (session: SessionWithDetails) => {
    const label = `${session.schedule?.title ?? 'Sesi'} (${formatDateIndo(session.schedule?.date)})`;
    confirmAction('Hapus Sesi', `Yakin ingin menghapus ${label}? Tindakan ini tidak dapat dibatalkan.`, () => {
      deleteSessionSchedule(session.id)
        .then((ok) => {
          if (!ok) Alert.alert('Gagal', 'Sesi tidak ditemukan atau gagal dihapus.');
        })
        .catch((err: unknown) => {
          Alert.alert('Gagal menghapus sesi', err instanceof Error ? err.message : String(err));
        });
    });
  };

  return (
    <View style={styles.screen}>
      <StatusBar style="light" />

      {/* ================= BAGIAN ATAS TETAP (HEADER + KALENDER + FILTER) ================= */}
      <View style={styles.fixedTopSection}>
        <AslabHeader
          variant="page"
          title="Jadwal Praktikum"
          rightIcon="add-circle-outline"
          onRightPress={openCreateForm}
        />

        <View style={styles.calendarCard}>
          <View style={styles.monthNavRow}>
            <View style={styles.monthNavCenterCluster}>
              <TouchableOpacity
                onPress={() => shiftWeek(-7)}
                style={styles.navArrowBtn}
                activeOpacity={0.7}
                hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
              >
                <Ionicons name="chevron-back" size={20} color={COLOR_MAROON} />
              </TouchableOpacity>
              <Text style={styles.monthNavTitle}>{monthYearLabel}</Text>
              <TouchableOpacity
                onPress={() => shiftWeek(7)}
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
                  selectedDateStr ? new Date(`${selectedDateStr}T00:00:00`) : new Date(currentWeekRef)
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
              const hasDot = datesWithSessions.has(item.dateStr) || item.dateStr === todayStr;
              return (
                <TouchableOpacity
                  key={item.dateStr}
                  style={[styles.dayPill, isSelected && styles.dayPillSelected]}
                  onPress={() => setSelectedDateStr(isSelected ? null : item.dateStr)}
                  activeOpacity={0.75}
                >
                  <Text style={[styles.dayLabelText, isSelected && styles.dayTextSelected]}>
                    {item.dayLabel}
                  </Text>
                  <Text style={[styles.dayNumberText, isSelected && styles.dayTextSelected]}>
                    {item.dateNumber}
                  </Text>
                  <View
                    style={[
                      styles.indicatorDot,
                      isSelected
                        ? styles.indicatorDotWhite
                        : hasDot
                          ? styles.indicatorDotActive
                          : styles.indicatorDotHidden,
                    ]}
                  />
                </TouchableOpacity>
              );
            })}
          </View>
        </View>

        <View style={styles.filterBarContainer}>
          <TouchableOpacity
            style={[styles.allFilterPill, isAllActive && styles.allFilterPillActive]}
            onPress={() => {
              setSelectedDateStr(null);
              setClassFilter('all');
              setStatusFilter('all');
            }}
            activeOpacity={0.75}
          >
            <Text style={[styles.allFilterPillText, isAllActive && styles.allFilterPillTextActive]}>
              Semua
            </Text>
          </TouchableOpacity>

          <TouchableOpacity
            style={[styles.filterPill, classFilter !== 'all' && styles.filterPillActive]}
            onPress={() => setActiveFilterModal('class')}
            activeOpacity={0.75}
          >
            <Ionicons
              name="layers-outline"
              size={15}
              color={classFilter !== 'all' ? COLOR_MAROON : COLOR_TEXT_DARK}
            />
            <Text
              style={[styles.filterPillText, classFilter !== 'all' && styles.filterPillTextActive]}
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

          <TouchableOpacity
            style={[styles.filterPill, statusFilter !== 'all' && styles.filterPillActive]}
            onPress={() => setActiveFilterModal('status')}
            activeOpacity={0.75}
          >
            <Ionicons
              name="checkmark-circle-outline"
              size={15}
              color={statusFilter !== 'all' ? COLOR_MAROON : COLOR_TEXT_DARK}
            />
            <Text
              style={[styles.filterPillText, statusFilter !== 'all' && styles.filterPillTextActive]}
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

      {/* ================= LIST DAFTAR SESI ================= */}
      <FlatList
        data={filteredSessions}
        keyExtractor={(item) => `aslab-session-${item.id}`}
        contentContainerStyle={[
          styles.listContainer,
          { paddingBottom: Math.max(insets.bottom, s(20)) + s(24) },
        ]}
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl refreshing={refreshing || loading} onRefresh={onRefresh} tintColor={COLOR_MAROON} />
        }
        ListEmptyComponent={
          <View style={styles.emptyContainer}>
            <Ionicons name="calendar-outline" size={48} color="#CBD5E1" />
            <Text style={styles.emptyTitle}>Tidak ada sesi praktikum</Text>
            <Text style={styles.emptySubtitle}>
              {selectedDateStr
                ? `Tidak ada sesi praktikum pada ${formatDateIndo(selectedDateStr)}`
                : 'Tidak ada sesi yang cocok dengan kriteria filter saat ini'}
            </Text>
            <TouchableOpacity style={styles.emptyAddBtn} onPress={openCreateForm} activeOpacity={0.85}>
              <Ionicons name="add" size={16} color="#FFFFFF" />
              <Text style={styles.emptyAddText}>Tambah Sesi</Text>
            </TouchableOpacity>
          </View>
        }
        renderItem={({ item }) => {
          const sched = item.schedule;
          const statusInfo = getSessionStatusInfo(item);
          const matchingClass = classes.find((c) => c.id === sched?.classId);
          const studentCount = matchingClass?.capacity || defaultTotalPractitioners;

          return (
            <TouchableOpacity
              style={styles.sessionCard}
              onPress={() => setDetailSession(item)}
              activeOpacity={0.78}
            >
              <View style={styles.cardHeaderRow}>
                <View style={styles.flaskAvatar}>
                  <Ionicons name="flask-outline" size={22} color={COLOR_BUTTON} />
                </View>

                <View style={styles.titleColumn}>
                  <Text style={styles.courseTitle} numberOfLines={1}>
                    {sched?.title || 'Praktikum'}
                  </Text>
                  <Text style={styles.classSubtitle}>{formatClassName(sched?.className)}</Text>
                </View>

                <View style={[styles.statusBadge, { backgroundColor: statusInfo.bgColor }]}>
                  <Text style={[styles.statusBadgeText, { color: statusInfo.color }]}>
                    {statusInfo.label}
                  </Text>
                </View>
              </View>

              <View style={styles.cardGridInfo}>
                <View style={styles.gridRow}>
                  <View style={styles.gridItem}>
                    <Ionicons name="calendar-outline" size={15} color={COLOR_TEXT_MUTED} />
                    <Text style={styles.gridText} numberOfLines={1}>
                      {formatDateIndo(sched?.date)}
                    </Text>
                  </View>
                  <View style={styles.gridItem}>
                    <Ionicons name="time-outline" size={15} color={COLOR_TEXT_MUTED} />
                    <Text style={styles.gridText} numberOfLines={1}>
                      {formatScheduleTime(sched?.startTime) || '--.--'} –{' '}
                      {formatScheduleTime(sched?.endTime) || '--.--'}
                    </Text>
                  </View>
                </View>
                <View style={[styles.gridRow, { marginTop: s(8) }]}>
                  <View style={styles.gridItem}>
                    <Ionicons name="flask-outline" size={15} color={COLOR_TEXT_MUTED} />
                    <Text style={styles.gridText} numberOfLines={1}>
                      {sched?.room || '-'}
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

              {/* Aksi kelola sesi (Aslab): edit & hapus */}
              <View style={styles.cardActionsRow}>
                <TouchableOpacity
                  style={styles.cardActionBtn}
                  onPress={() => openEditForm(item)}
                  activeOpacity={0.75}
                  accessibilityLabel="Edit sesi"
                >
                  <Ionicons name="create-outline" size={16} color={COLOR_MAROON} />
                  <Text style={styles.cardActionText}>Edit</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={[styles.cardActionBtn, styles.cardActionDanger]}
                  onPress={() => handleDelete(item)}
                  activeOpacity={0.75}
                  accessibilityLabel="Hapus sesi"
                >
                  <Ionicons name="trash-outline" size={16} color="#DC2626" />
                  <Text style={[styles.cardActionText, { color: '#DC2626' }]}>Hapus</Text>
                </TouchableOpacity>
              </View>
            </TouchableOpacity>
          );
        }}
      />

      {/* ================= MODAL FILTER (KELAS & STATUS) ================= */}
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

            <View style={styles.optionsList}>
              {(activeFilterModal === 'class'
                ? [
                    { key: 'all', label: 'Semua Kelas' },
                    ...availableClassOptions.map((name) => ({ key: name, label: name })),
                  ]
                : STATUS_OPTIONS
              ).map((opt) => {
                const isActive =
                  activeFilterModal === 'class' ? classFilter === opt.key : statusFilter === opt.key;
                return (
                  <TouchableOpacity
                    key={opt.key}
                    style={[styles.optionItem, isActive && styles.optionItemActive]}
                    onPress={() => {
                      if (activeFilterModal === 'class') setClassFilter(opt.key);
                      else setStatusFilter(opt.key as StatusFilterOption);
                      setActiveFilterModal(null);
                    }}
                  >
                    <Text style={[styles.optionText, isActive && styles.optionTextActive]}>
                      {opt.label}
                    </Text>
                    {isActive ? <Ionicons name="checkmark" size={18} color={COLOR_MAROON} /> : null}
                  </TouchableOpacity>
                );
              })}
            </View>
          </View>
        </TouchableOpacity>
      </Modal>

      {/* ================= MODAL DATE PICKER ================= */}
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

            <View style={styles.modalMonthNavRow}>
              <TouchableOpacity
                onPress={() =>
                  setModalMonthRef(new Date(modalMonthRef.getFullYear(), modalMonthRef.getMonth() - 1, 1))
                }
                style={styles.modalNavBtn}
                activeOpacity={0.7}
              >
                <Ionicons name="chevron-back" size={18} color={COLOR_MAROON} />
              </TouchableOpacity>
              <Text style={styles.modalMonthNavTitle}>
                {`${MONTH_NAMES_INDO[modalMonthRef.getMonth()]} ${modalMonthRef.getFullYear()}`}
              </Text>
              <TouchableOpacity
                onPress={() =>
                  setModalMonthRef(new Date(modalMonthRef.getFullYear(), modalMonthRef.getMonth() + 1, 1))
                }
                style={styles.modalNavBtn}
                activeOpacity={0.7}
              >
                <Ionicons name="chevron-forward" size={18} color={COLOR_MAROON} />
              </TouchableOpacity>
            </View>

            <View style={styles.modalWeekHeaderRow}>
              {WEEK_HEADERS.map((day) => (
                <Text key={day} style={styles.modalWeekHeaderDay}>
                  {day}
                </Text>
              ))}
            </View>

            <View style={styles.modalDaysGrid}>
              {getMonthCalendarDays(modalMonthRef.getFullYear(), modalMonthRef.getMonth()).map((cell) => {
                const isSelected = selectedDateStr === cell.dateStr;
                return (
                  <TouchableOpacity
                    key={`m-day-${cell.dateStr}`}
                    style={[
                      styles.modalDayCell,
                      isSelected && styles.modalDayCellSelected,
                      !cell.isCurrentMonth && styles.modalDayCellOutside,
                    ]}
                    onPress={() => {
                      setCurrentWeekRef(new Date(`${cell.dateStr}T00:00:00`));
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
                    {datesWithSessions.has(cell.dateStr) ? (
                      <View style={[styles.modalCellDot, isSelected && styles.modalCellDotSelected]} />
                    ) : null}
                  </TouchableOpacity>
                );
              })}
            </View>

            <View style={styles.modalFooterRow}>
              <TouchableOpacity
                style={styles.modalTodayBtn}
                onPress={() => {
                  setCurrentWeekRef(new Date());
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

      {/* ================= MODAL DETAIL SESI (READ-ONLY) ================= */}
      {detailSession ? (
        <SessionDetailModal
          session={detailSession}
          visible={Boolean(detailSession)}
          onClose={() => setDetailSession(null)}
          onToggleStatus={() => {
            /* Aslab tidak dapat membuka/menutup sesi (aturan Firestore). */
          }}
          statusLogs={getSessionStatusLogs(detailSession.id)}
        />
      ) : null}

      {/* ================= MODAL FORM TAMBAH / EDIT SESI ================= */}
      <SessionFormModal
        visible={formVisible}
        initialSession={editingSession}
        classes={classes}
        assistants={assistants}
        onClose={() => {
          setFormVisible(false);
          setEditingSession(null);
        }}
        onSubmit={handleSubmitForm}
      />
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

  /* ================= CALENDAR STRIP ================= */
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
  dayNumberText: {
    fontSize: s(14),
    fontWeight: '700',
    color: COLOR_TEXT_DARK,
    includeFontPadding: false,
  },
  dayTextSelected: {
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

  /* ================= FILTER BAR ================= */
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

  /* ================= LIST & CARDS ================= */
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
  },
  statusBadgeText: {
    fontSize: s(11),
    fontWeight: '700',
  },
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
  cardActionsRow: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    gap: s(8),
    marginTop: s(12),
    paddingTop: s(10),
    borderTopWidth: 1,
    borderTopColor: '#F8FAFC',
  },
  cardActionBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: s(5),
    paddingVertical: s(6),
    paddingHorizontal: s(12),
    borderRadius: s(10),
    backgroundColor: '#FDF2F4',
  },
  cardActionDanger: {
    backgroundColor: '#FEF2F2',
  },
  cardActionText: {
    fontSize: s(12),
    fontWeight: '700',
    color: COLOR_MAROON,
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
  emptyAddBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: s(6),
    marginTop: s(16),
    backgroundColor: COLOR_MAROON,
    paddingHorizontal: s(18),
    paddingVertical: s(10),
    borderRadius: s(20),
  },
  emptyAddText: {
    color: '#FFFFFF',
    fontSize: s(13),
    fontWeight: '600',
  },

  /* ================= MODAL FILTER ================= */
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

  /* ================= MODAL DATE PICKER ================= */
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
    marginBottom: s(12),
  },
  modalNavBtn: {
    padding: s(6),
    borderRadius: s(10),
    backgroundColor: '#FDF2F4',
  },
  modalMonthNavTitle: {
    fontSize: s(15),
    fontWeight: '700',
    color: COLOR_TEXT_DARK,
  },
  modalWeekHeaderRow: {
    flexDirection: 'row',
    marginBottom: s(6),
  },
  modalWeekHeaderDay: {
    flex: 1,
    textAlign: 'center',
    fontSize: s(11.5),
    fontWeight: '600',
    color: COLOR_TEXT_MUTED,
  },
  modalDaysGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
  },
  modalDayCell: {
    width: `${100 / 7}%`,
    aspectRatio: 1,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: s(10),
  },
  modalDayCellSelected: {
    backgroundColor: COLOR_MAROON,
  },
  modalDayCellOutside: {
    opacity: 0.4,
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
    gap: s(10),
    marginTop: s(14),
  },
  modalTodayBtn: {
    flex: 1,
    paddingVertical: s(11),
    borderRadius: s(12),
    borderWidth: 1,
    borderColor: COLOR_MAROON,
    alignItems: 'center',
  },
  modalTodayBtnText: {
    fontSize: s(13),
    fontWeight: '700',
    color: COLOR_MAROON,
  },
  modalCloseBtn: {
    flex: 1,
    paddingVertical: s(11),
    borderRadius: s(12),
    backgroundColor: COLOR_MAROON,
    alignItems: 'center',
  },
  modalCloseBtnText: {
    fontSize: s(13),
    fontWeight: '700',
    color: '#FFFFFF',
  },
});
