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

type FilterModalType = 'date' | 'class' | 'status' | null;
type DateFilterOption = 'all' | 'today' | 'thisWeek';
type StatusFilterOption = 'all' | 'OPEN' | 'SCHEDULED' | 'CLOSED';

const MONTH_NAMES_INDO = [
  'Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun',
  'Jul', 'Agt', 'Sep', 'Okt', 'Nov', 'Des',
];

const DAY_NAMES_INDO = ['Min', 'Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab'];

function formatDateIndo(dateStr?: string) {
  if (!dateStr) return '';
  try {
    const d = new Date(dateStr);
    if (!isNaN(d.getTime())) {
      const day = DAY_NAMES_INDO[d.getDay()];
      const dateNum = d.getDate();
      const month = MONTH_NAMES_INDO[d.getMonth()];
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

  // Filter States
  const [dateFilter, setDateFilter] = useState<DateFilterOption>('all');
  const [classFilter, setClassFilter] = useState<string>('all');
  const [statusFilter, setStatusFilter] = useState<StatusFilterOption>('all');

  // Modal Dropdown State
  const [activeFilterModal, setActiveFilterModal] = useState<FilterModalType>(null);

  // Detail Modal State
  const [activeModalSession, setActiveModalSession] = useState<SessionWithDetails | null>(null);

  // Gabungkan sessions dengan schedules
  const allSessionsWithDetails: SessionWithDetails[] = useMemo(() => {
    return getSessionsWithDetails();
  }, [getSessionsWithDetails]);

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

  // Total praktikan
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

    // Jika CLOSED, periksa apakah sudah pernah dibuka atau tanggalnya sudah lampau
    const isPastOrClosed = Boolean(session.closedAt);
    if (isPastOrClosed) {
      return {
        key: 'CLOSED',
        label: 'Selesai',
        color: '#64748B',
        bgColor: '#F1F5F9',
      };
    }

    // Default jika belum dibuka
    return {
      key: 'SCHEDULED',
      label: 'Terjadwal',
      color: '#475569',
      bgColor: '#F1F5F9',
    };
  };

  // Filter Data
  const filteredSessions = useMemo(() => {
    const todayStr = new Date().toISOString().slice(0, 10);
    const today = new Date();
    const dayOfWeek = today.getDay() === 0 ? 7 : today.getDay();
    const monday = new Date(today);
    monday.setDate(today.getDate() - (dayOfWeek - 1));
    const sunday = new Date(monday);
    sunday.setDate(monday.getDate() + 6);
    const mondayStr = monday.toISOString().slice(0, 10);
    const sundayStr = sunday.toISOString().slice(0, 10);

    return allSessionsWithDetails.filter((item) => {
      const sched = item.schedule;

      // 1. Filter Tanggal
      if (dateFilter === 'today') {
        if (!sched?.date || sched.date !== todayStr) return false;
      } else if (dateFilter === 'thisWeek') {
        if (!sched?.date || sched.date < mondayStr || sched.date > sundayStr) return false;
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
  }, [allSessionsWithDetails, dateFilter, classFilter, statusFilter]);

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

  // Label Dinamis untuk Pill Filter
  const dateFilterLabel = useMemo(() => {
    if (dateFilter === 'today') return 'Hari Ini';
    if (dateFilter === 'thisWeek') return 'Minggu Ini';
    return 'Tanggal';
  }, [dateFilter]);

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

      {/* ================= 1. HEADER DAFTAR SESI (BATIK SEAMLESS) ================= */}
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

      {/* ================= 2. FILTER BAR (TANGGAL, KELAS, STATUS) ================= */}
      <View style={styles.filterBarContainer}>
        {/* Filter Tanggal */}
        <TouchableOpacity
          style={[
            styles.filterPill,
            dateFilter !== 'all' && styles.filterPillActive,
          ]}
          onPress={() => setActiveFilterModal('date')}
          activeOpacity={0.75}
        >
          <Ionicons
            name="calendar-outline"
            size={16}
            color={dateFilter !== 'all' ? COLOR_MAROON : COLOR_TEXT_DARK}
          />
          <Text
            style={[
              styles.filterPillText,
              dateFilter !== 'all' && styles.filterPillTextActive,
            ]}
            numberOfLines={1}
          >
            {dateFilterLabel}
          </Text>
          <Ionicons
            name="chevron-down"
            size={14}
            color={dateFilter !== 'all' ? COLOR_MAROON : COLOR_TEXT_MUTED}
          />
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
            size={16}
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
            size={16}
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

      {/* ================= 3. LIST DAFTAR SESI ================= */}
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
              Tidak ada sesi yang cocok dengan kriteria filter saat ini.
            </Text>
            {(dateFilter !== 'all' || classFilter !== 'all' || statusFilter !== 'all') && (
              <TouchableOpacity
                style={styles.emptyResetButton}
                onPress={() => {
                  setDateFilter('all');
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

          // Ambil kapasitas kelas jika tersedia
          const matchingClass = classes.find((c) => c.id === sched?.classId);
          const studentCount = matchingClass?.capacity || defaultTotalPractitioners;

          return (
            <TouchableOpacity
              style={styles.sessionCard}
              onPress={() => setActiveModalSession(item)}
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

      {/* ================= 4. MODAL FILTER DROPDOWN ================= */}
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
            {/* Header Modal Filter */}
            <View style={styles.modalHeaderRow}>
              <Text style={styles.modalTitle}>
                {activeFilterModal === 'date'
                  ? 'Filter Tanggal'
                  : activeFilterModal === 'class'
                  ? 'Filter Kelas'
                  : 'Filter Status Sesi'}
              </Text>
              <TouchableOpacity
                onPress={() => setActiveFilterModal(null)}
                hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
              >
                <Ionicons name="close" size={20} color={COLOR_TEXT_MUTED} />
              </TouchableOpacity>
            </View>

            {/* Opsi Filter Tanggal */}
            {activeFilterModal === 'date' && (
              <View style={styles.optionsList}>
                <TouchableOpacity
                  style={[
                    styles.optionItem,
                    dateFilter === 'all' && styles.optionItemActive,
                  ]}
                  onPress={() => {
                    setDateFilter('all');
                    setActiveFilterModal(null);
                  }}
                >
                  <Text
                    style={[
                      styles.optionText,
                      dateFilter === 'all' && styles.optionTextActive,
                    ]}
                  >
                    Semua Tanggal
                  </Text>
                  {dateFilter === 'all' && (
                    <Ionicons name="checkmark" size={18} color={COLOR_MAROON} />
                  )}
                </TouchableOpacity>

                <TouchableOpacity
                  style={[
                    styles.optionItem,
                    dateFilter === 'today' && styles.optionItemActive,
                  ]}
                  onPress={() => {
                    setDateFilter('today');
                    setActiveFilterModal(null);
                  }}
                >
                  <Text
                    style={[
                      styles.optionText,
                      dateFilter === 'today' && styles.optionTextActive,
                    ]}
                  >
                    Hari Ini
                  </Text>
                  {dateFilter === 'today' && (
                    <Ionicons name="checkmark" size={18} color={COLOR_MAROON} />
                  )}
                </TouchableOpacity>

                <TouchableOpacity
                  style={[
                    styles.optionItem,
                    dateFilter === 'thisWeek' && styles.optionItemActive,
                  ]}
                  onPress={() => {
                    setDateFilter('thisWeek');
                    setActiveFilterModal(null);
                  }}
                >
                  <Text
                    style={[
                      styles.optionText,
                      dateFilter === 'thisWeek' && styles.optionTextActive,
                    ]}
                  >
                    Minggu Ini
                  </Text>
                  {dateFilter === 'thisWeek' && (
                    <Ionicons name="checkmark" size={18} color={COLOR_MAROON} />
                  )}
                </TouchableOpacity>
              </View>
            )}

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

      {/* ================= 5. MODAL KELOLA SESI PRAKTIKUM ================= */}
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

  /* ================= 2. FILTER BAR ================= */
  filterBarContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: s(16),
    paddingTop: s(14),
    paddingBottom: s(12),
    backgroundColor: COLOR_BG,
    gap: s(8),
  },
  filterPill: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: COLOR_WHITE,
    borderWidth: 1,
    borderColor: COLOR_BORDER,
    borderRadius: s(18),
    paddingVertical: s(8),
    paddingHorizontal: s(8),
    gap: s(5),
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
    maxWidth: s(68),
  },
  filterPillTextActive: {
    color: COLOR_MAROON,
    fontWeight: '700',
  },

  /* ================= 3. LIST CONTAINER & CARDS ================= */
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

  /* ================= 4. MODAL FILTER ================= */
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
});
