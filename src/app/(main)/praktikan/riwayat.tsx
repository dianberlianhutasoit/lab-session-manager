import React, { useMemo, useState } from 'react';
import { Stack, useRouter, type Href } from 'expo-router';
import {
  Alert,
  Dimensions,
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
import { useSessionContext } from '@/context/session-context';
import { useAuth } from '@/context/auth-context';
import { BatikBackground } from '@/components/common/batik-background';
import type { LeaveCategory } from '@/types';
import {
  EMPTY_VALUE,
  findSessionRoom,
  getClassTitle,
  getMeetingLabel,
  getMyAttendanceStatus,
  getPlaceLabel,
} from '@/features/praktikan/session-display';
import { pickCourseIcon } from '@/utils/course-icon';

const { width: SCREEN_WIDTH } = Dimensions.get('window');
const SCALE = Math.min(Math.max(SCREEN_WIDTH / 402, 0.85), 1.25);
// Skala ukuran layar
const s = (val: number) => Math.round(val * SCALE);

const COLOR_BG = '#FFFFFF';
const COLOR_MAROON = '#64102A';
const COLOR_TEXT_DARK = '#1E293B';
const COLOR_TEXT_MUTED = '#64748B';

type TabType = 'kehadiran' | 'izin';
type AttendanceFilter = 'ALL' | 'HADIR' | 'IZIN' | 'TERLAMBAT' | 'TIDAK_HADIR';
type AttendanceStatusType = 'hadir' | 'izin' | 'terlambat' | 'tidak_hadir';

const FILTER_OPTIONS: { key: AttendanceFilter; label: string }[] = [
  { key: 'ALL', label: 'Semua' },
  { key: 'HADIR', label: 'Hadir' },
  { key: 'IZIN', label: 'Izin' },
  { key: 'TERLAMBAT', label: 'Terlambat' },
  { key: 'TIDAK_HADIR', label: 'Tidak hadir' },
];

const FILTER_TO_STATUS: Record<Exclude<AttendanceFilter, 'ALL'>, AttendanceStatusType> = {
  HADIR: 'hadir',
  IZIN: 'izin',
  TERLAMBAT: 'terlambat',
  TIDAK_HADIR: 'tidak_hadir',
};

const LEAVE_CATEGORY_LABEL: Record<LeaveCategory, string> = {
  SAKIT: 'Sakit',
  DISPENSASI: 'Dispensasi',
  IZIN_AKADEMIK: 'Izin Akademik',
  LAINNYA: 'Lainnya',
};

const WIB_OFFSET_MS = 7 * 60 * 60 * 1000;

// Format jam WIB
function formatTimeWib(value?: string) {
  if (!value) return '';
  const ms = new Date(value).getTime();
  if (!Number.isFinite(ms)) return '';
  return new Date(ms + WIB_OFFSET_MS).toISOString().slice(11, 16);
}

const MONTH_NAMES_INDO = [
  'Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni',
  'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'
];

const DAY_NAMES_INDO = ['Min', 'Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab'];

// Format tanggal Indonesia
function formatDateIndo(dateStr?: string) {
  if (!dateStr) return '';
  try {
    const d = /^\d{4}-\d{2}-\d{2}$/.test(dateStr) ? new Date(`${dateStr}T00:00:00`) : new Date(dateStr);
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

// Halaman riwayat praktikan
export default function PraktikanRiwayatScreen() {
  const router = useRouter();
  const safeAreaInsets = useSafeAreaInsets();
  const [activeTab, setActiveTab] = useState<TabType>('kehadiran');
  const [statusFilter, setStatusFilter] = useState<AttendanceFilter>('ALL');
  const [dropdownOpen, setDropdownOpen] = useState(false);
  const [refreshing, setRefreshing] = useState(false);

  const { attendances, sessions, schedules, rooms, leaveRequests, loading } = useSessionContext();
  const { profile } = useAuth();
  const practitionerId = profile?.id;

  const attendanceList = useMemo(() => {
    // Cari data sesi
    const resolve = (sessionId: string) => {
      const session = sessions.find((item) => item.id === sessionId);
      const schedule = session ? schedules.find((item) => item.id === session.scheduleId) : undefined;
      return { session, schedule };
    };

    const userRecords = attendances
      .filter((record) => !practitionerId || record.studentId === practitionerId)
      .flatMap((record) => {
        const { session, schedule } = resolve(record.sessionId);
        if (!session || !schedule) return [];
        const presence = getMyAttendanceStatus(record);
        if (presence.kind === 'NONE') return [];
        const statusType: AttendanceStatusType =
          presence.kind === 'LATE' ? 'terlambat'
            : presence.kind === 'EXCUSED' ? 'izin'
            : presence.kind === 'ABSENT' ? 'tidak_hadir'
            : 'hadir';
        const status =
          statusType === 'terlambat' ? 'Terlambat'
            : statusType === 'izin' ? 'Izin'
            : statusType === 'tidak_hadir' ? 'Tidak hadir'
            : 'Hadir';
        return [{
          key: record.id,
          session,
          schedule,
          status,
          statusType,
          checkedInAt: presence.checkedInAt,
          lateMinutes: presence.lateMinutes,
        }];
      });

    const recordedSessionIds = new Set(userRecords.map((item) => item.session.id));
    const approvedLeaves = leaveRequests
      .filter(
        (req) =>
          (!practitionerId || req.userId === practitionerId) &&
          req.status === 'APPROVED' &&
          !recordedSessionIds.has(req.sessionId)
      )
      .flatMap((req) => {
        const { session, schedule } = resolve(req.sessionId);
        if (!session || !schedule) return [];
        recordedSessionIds.add(session.id);
        return [{
          key: `leave-att-${req.id}`,
          session,
          schedule,
          status: 'Izin',
          statusType: 'izin' as AttendanceStatusType,
          checkedInAt: undefined as string | undefined,
          lateMinutes: 0,
        }];
      });

    // Ambil waktu sesi
    const sessionTime = (item: (typeof userRecords)[number]) =>
      item.session.startAt || `${item.schedule.date}T${item.schedule.startTime || '00:00'}`;
    return [...userRecords, ...approvedLeaves].sort((a, b) => sessionTime(b).localeCompare(sessionTime(a)));
  }, [attendances, sessions, schedules, leaveRequests, practitionerId]);

  const filteredAttendanceList = useMemo(() => {
    if (statusFilter === 'ALL') return attendanceList;
    const target = FILTER_TO_STATUS[statusFilter];
    return attendanceList.filter((item) => item.statusType === target);
  }, [attendanceList, statusFilter]);

  const statusFilterLabel = FILTER_OPTIONS.find((opt) => opt.key === statusFilter)?.label ?? 'Semua';

  const leaveList = useMemo(() => {
    const userLeaves = leaveRequests
      .filter((req) => !practitionerId || req.userId === practitionerId)
      .map((req) => {
        const session = sessions.find((s) => s.id === req.sessionId);
        const schedule = session
          ? schedules.find((s) => s.id === session.scheduleId)
          : undefined;
        return {
          req,
          schedule,
          session,
        };
      })
      .sort((a, b) => b.req.submittedAt.localeCompare(a.req.submittedAt));

    return userLeaves.map((item) => {
      let statusText = 'Menunggu';
      let statusType: 'pending' | 'approved' | 'rejected' = 'pending';
      if (item.req.status === 'APPROVED') {
        statusText = 'Disetujui';
        statusType = 'approved';
      } else if (item.req.status === 'REJECTED') {
        statusText = 'Ditolak';
        statusType = 'rejected';
      }
      return {
        ...item,
        statusText,
        statusType,
      };
    });
  }, [leaveRequests, sessions, schedules, practitionerId]);

  // Muat ulang data
  const onRefresh = () => {
    setRefreshing(true);
    setTimeout(() => {
      setRefreshing(false);
    }, 800);
  };

  // Buka detail sesi
  const handleSessionPress = (sessionId?: string) => {
    if (sessionId) {
      router.push(`/praktikan/${sessionId}` as Href);
    }
  };

  // Buka pengajuan izin
  const handleAjukanIzinPress = () => {
    router.push('/praktikan/izin' as Href);
  };

  return (
    <View style={styles.screen}>
      <StatusBar style="light" />
      <Stack.Screen options={{ headerShown: false }} />

      <View
        style={[
          styles.headerBackground,
          { paddingTop: Math.max(safeAreaInsets.top, s(20)) + s(10) },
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

          <Text style={styles.headerTitle}>Riwayat</Text>

          <View style={styles.headerRightPlaceholder} />
        </View>
      </View>

      <View style={styles.tabSwitcherContainer}>
        <TouchableOpacity
          style={[
            styles.tabButton,
            activeTab === 'kehadiran' && styles.tabButtonActive,
          ]}
          onPress={() => setActiveTab('kehadiran')}
          activeOpacity={0.8}
        >
          <Text
            style={[
              styles.tabButtonText,
              activeTab === 'kehadiran' && styles.tabButtonTextActive,
            ]}
          >
            Riwayat Kehadiran
          </Text>
        </TouchableOpacity>

        <TouchableOpacity
          style={[
            styles.tabButton,
            activeTab === 'izin' && styles.tabButtonActive,
          ]}
          onPress={() => setActiveTab('izin')}
          activeOpacity={0.8}
        >
          <Text
            style={[
              styles.tabButtonText,
              activeTab === 'izin' && styles.tabButtonTextActive,
            ]}
          >
            Riwayat Izin
          </Text>
        </TouchableOpacity>
      </View>

      <ScrollView
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
        onScrollBeginDrag={() => setDropdownOpen(false)}
        refreshControl={
          <RefreshControl
            refreshing={refreshing || loading}
            onRefresh={onRefresh}
            tintColor={COLOR_MAROON}
          />
        }
      >
        <View style={styles.sectionContainer}>
          {activeTab === 'kehadiran' && dropdownOpen && (
            <TouchableOpacity
              style={styles.dropdownBackdrop}
              activeOpacity={1}
              onPress={() => setDropdownOpen(false)}
            />
          )}

          <View style={styles.sectionHeaderRow}>
            <View style={styles.sectionTitleLeft}>
              <Ionicons
                name={activeTab === 'kehadiran' ? 'calendar-outline' : 'paper-plane-outline'}
                size={18}
                color={COLOR_MAROON}
              />
              <Text style={styles.sectionTitle}>
                {activeTab === 'kehadiran' ? 'Riwayat Kehadiran' : 'Riwayat Izin'}
              </Text>
            </View>

            {activeTab === 'kehadiran' ? (
              <View style={styles.dropdownAnchorContainer}>
                <TouchableOpacity
                  style={[
                    styles.statusFilterDropdownBtn,
                    dropdownOpen && styles.statusFilterDropdownBtnOpen,
                  ]}
                  onPress={() => setDropdownOpen((prev) => !prev)}
                  activeOpacity={0.7}
                >
                  <Text style={styles.statusFilterDropdownText}>{statusFilterLabel}</Text>
                  <Ionicons
                    name={dropdownOpen ? 'chevron-up' : 'chevron-down'}
                    size={14}
                    color={COLOR_MAROON}
                  />
                </TouchableOpacity>

                {dropdownOpen && (
                  <View style={styles.dropdownMenu}>
                    {FILTER_OPTIONS.map((opt) => {
                      const isSelected = statusFilter === opt.key;
                      return (
                        <TouchableOpacity
                          key={opt.key}
                          style={[
                            styles.dropdownMenuItem,
                            isSelected && styles.dropdownMenuItemSelected,
                          ]}
                          onPress={() => {
                            setStatusFilter(opt.key);
                            setDropdownOpen(false);
                          }}
                          activeOpacity={0.7}
                        >
                          <Text
                            style={[
                              styles.dropdownMenuText,
                              isSelected && styles.dropdownMenuTextSelected,
                            ]}
                          >
                            {opt.label}
                          </Text>
                        </TouchableOpacity>
                      );
                    })}
                  </View>
                )}
              </View>
            ) : (
              <TouchableOpacity
                style={styles.actionHeaderBtn}
                onPress={handleAjukanIzinPress}
                activeOpacity={0.7}
              >
                <Text style={styles.actionHeaderText}>Ajukan Izin +</Text>
              </TouchableOpacity>
            )}
          </View>

          {activeTab === 'kehadiran' &&
            (attendanceList.length === 0 ? (
              <View style={styles.emptyContainer}>
                <Ionicons name="calendar-outline" size={44} color="#CBD5E1" />
                <Text style={styles.emptyTitle}>Belum Ada Riwayat Kehadiran</Text>
                <Text style={styles.emptySubtitle}>
                  Data kehadiran Anda pada praktikum semester ini akan muncul di sini
                </Text>
              </View>
            ) : filteredAttendanceList.length === 0 ? (
              <View style={styles.emptyContainer}>
                <Ionicons name="funnel-outline" size={44} color="#CBD5E1" />
                <Text style={styles.emptyTitle}>Tidak Ada Data</Text>
                <Text style={styles.emptySubtitle}>
                  {`Tidak ditemukan riwayat kehadiran dengan status "${statusFilterLabel}".`}
                </Text>
                <TouchableOpacity
                  style={styles.emptyFilterResetBtn}
                  onPress={() => setStatusFilter('ALL')}
                  activeOpacity={0.8}
                >
                  <Text style={styles.emptyFilterResetText}>Tampilkan Semua</Text>
                </TouchableOpacity>
              </View>
            ) : (
              filteredAttendanceList.map((item, index) => {
                const title = getClassTitle(item.schedule);
                const meetingText = getMeetingLabel(item.schedule.sessionNumber ?? item.session.sessionNumber);
                const dateText = formatDateIndo(item.schedule.date) || EMPTY_VALUE;
                const checkInTime = formatTimeWib(item.checkedInAt);
                const roomText = getPlaceLabel(findSessionRoom(item.session, rooms), item.schedule);

                return (
                  <TouchableOpacity
                    key={`attendance-item-${item.key || index}`}
                    style={styles.historyCard}
                    onPress={() => handleSessionPress(item.session?.id)}
                    activeOpacity={0.75}
                  >
                    <View style={styles.flaskAvatar}>
                      <Ionicons name={pickCourseIcon(item.schedule?.courseName)} size={22} color={COLOR_MAROON} />
                    </View>

                    <View style={styles.cardInfoCol}>
                      <View style={styles.cardHeaderRow}>
                        <Text style={styles.courseTitle} numberOfLines={1}>
                          {title}
                        </Text>
                        <View
                          style={[
                            styles.statusPill,
                            item.statusType === 'hadir'
                              ? styles.statusPillHadir
                              : item.statusType === 'terlambat'
                              ? styles.statusPillTerlambat
                              : item.statusType === 'tidak_hadir'
                              ? styles.statusPillTidakHadir
                              : styles.statusPillIzin,
                          ]}
                        >
                          <Text
                            style={[
                              styles.statusPillText,
                              item.statusType === 'hadir'
                                ? styles.statusPillTextHadir
                                : item.statusType === 'terlambat'
                                ? styles.statusPillTextTerlambat
                                : item.statusType === 'tidak_hadir'
                                ? styles.statusPillTextTidakHadir
                                : styles.statusPillTextIzin,
                            ]}
                          >
                            {item.status}
                          </Text>
                        </View>
                      </View>

                      <Text style={styles.sessionSubtitle} numberOfLines={1}>
                        {meetingText}
                        {checkInTime
                          ? `  •  Check-in ${checkInTime}${item.lateMinutes > 0 ? ` (terlambat ${item.lateMinutes} menit)` : ''}`
                          : ''}
                      </Text>
                      <Text style={styles.sessionMetaText} numberOfLines={1}>
                        {dateText}  |  {roomText}
                      </Text>
                    </View>
                  </TouchableOpacity>
                );
              })
            ))}

          {activeTab === 'izin' &&
            (leaveList.length === 0 ? (
              <View style={styles.emptyContainer}>
                <Ionicons name="mail-outline" size={44} color="#CBD5E1" />
                <Text style={styles.emptyTitle}>Belum Ada Pengajuan Izin</Text>
                <Text style={styles.emptySubtitle}>
                  Jika berhalangan hadir pada sesi praktikum, Anda dapat mengajukan izin di sini
                </Text>
              </View>
            ) : (
              leaveList.map((item, index) => {
                const title = getClassTitle(item.schedule);
                const meetingText = getMeetingLabel(item.schedule?.sessionNumber ?? item.session?.sessionNumber);
                const dateText = item.req?.submittedAt
                  ? formatDateIndo(item.req.submittedAt)
                  : item.schedule?.date
                  ? formatDateIndo(item.schedule.date)
                  : EMPTY_VALUE;
                const sessionDateText = item.schedule?.date ? formatDateIndo(item.schedule.date) : EMPTY_VALUE;
                const categoryText = LEAVE_CATEGORY_LABEL[item.req?.category] ?? EMPTY_VALUE;
                const reviewerNote = (item.req?.reviewNote || item.req?.reviewerNote || '').trim();

                return (
                  <TouchableOpacity
                    key={`leave-item-${item.req?.id || index}`}
                    style={styles.historyCard}
                    onPress={() => {
                      const lines = [
                        `Kelas: ${title}`,
                        `Pertemuan: ${meetingText}`,
                        `Tanggal sesi: ${sessionDateText}`,
                        `Kategori: ${categoryText}`,
                        `Status: ${item.statusText}`,
                        `Alasan: ${item.req?.reason || 'Tidak ada keterangan tambahan.'}`,
                        ...(reviewerNote ? [`Catatan asisten: ${reviewerNote}`] : []),
                      ];
                      Alert.alert('Detail Izin Praktikum', lines.join('\n'));
                    }}
                    activeOpacity={0.75}
                  >
                    <View style={styles.flaskAvatar}>
                      <Ionicons name={pickCourseIcon(item.schedule?.courseName)} size={22} color={COLOR_MAROON} />
                    </View>

                    <View style={styles.cardInfoCol}>
                      <View style={styles.cardHeaderRow}>
                        <Text style={styles.courseTitle} numberOfLines={1}>
                          {title}
                        </Text>
                        <View
                          style={[
                            styles.statusPill,
                            item.statusType === 'approved'
                              ? styles.statusPillApproved
                              : item.statusType === 'pending'
                              ? styles.statusPillPending
                              : styles.statusPillRejected,
                          ]}
                        >
                          <Text
                            style={[
                              styles.statusPillText,
                              item.statusType === 'approved'
                                ? styles.statusPillTextApproved
                                : item.statusType === 'pending'
                                ? styles.statusPillTextPending
                                : styles.statusPillTextRejected,
                            ]}
                          >
                            {item.statusText}
                          </Text>
                        </View>
                      </View>

                      <Text style={styles.sessionSubtitle} numberOfLines={1}>
                        {meetingText} – {dateText}
                      </Text>
                      <Text style={styles.sessionMetaText} numberOfLines={1}>
                        Kategori: {categoryText}
                      </Text>
                    </View>
                  </TouchableOpacity>
                );
              })
            ))}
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

  headerBackground: {
    width: '100%',
    backgroundColor: '#64102A',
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
    padding: s(6),
  },
  headerTitle: {
    fontSize: s(18),
    fontWeight: '700',
    color: '#FFFFFF',
    letterSpacing: 0.3,
  },
  headerRightPlaceholder: {
    width: s(36),
  },

  tabSwitcherContainer: {
    flexDirection: 'row',
    backgroundColor: '#F8FAFC',
    borderRadius: s(24),
    padding: s(4),
    marginHorizontal: s(16),
    marginTop: s(14),
    marginBottom: s(4),
    borderWidth: 1,
    borderColor: '#E2E8F0',
  },
  tabButton: {
    flex: 1,
    paddingVertical: s(10),
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: s(20),
  },
  tabButtonActive: {
    backgroundColor: COLOR_MAROON,
    shadowColor: COLOR_MAROON,
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.2,
    shadowRadius: 4,
    elevation: 3,
  },
  tabButtonText: {
    fontSize: s(13),
    fontWeight: '600',
    color: COLOR_MAROON,
    includeFontPadding: false,
  },
  tabButtonTextActive: {
    color: '#FFFFFF',
    fontWeight: '700',
  },

  sectionContainer: {
    marginTop: s(12),
    paddingHorizontal: s(16),
    position: 'relative',
    zIndex: 10,
  },
  sectionHeaderRow: {
    height: s(36),
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: s(12),
    paddingHorizontal: s(2),
    position: 'relative',
    zIndex: 50,
  },
  sectionTitleLeft: {
    height: s(36),
    flexDirection: 'row',
    alignItems: 'center',
    gap: s(6),
  },
  sectionTitle: {
    fontSize: s(15.5),
    lineHeight: s(22),
    fontWeight: '700',
    color: COLOR_MAROON,
    includeFontPadding: false,
  },
  statusFilterDropdownBtn: {
    height: s(32),
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: s(4),
    paddingHorizontal: s(10),
    backgroundColor: '#F8FAFC',
    borderRadius: s(12),
    borderWidth: 1,
    borderColor: '#E2E8F0',
  },
  statusFilterDropdownText: {
    fontSize: s(12),
    color: COLOR_MAROON,
    fontWeight: '700',
    includeFontPadding: false,
  },
  actionHeaderBtn: {
    height: s(32),
    paddingHorizontal: s(10),
    justifyContent: 'center',
    alignItems: 'center',
  },
  actionHeaderText: {
    fontSize: s(13),
    fontWeight: '700',
    color: COLOR_MAROON,
    includeFontPadding: false,
  },

  historyCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: s(16),
    padding: s(14),
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: s(10),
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
  },
  cardHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: s(3),
    gap: s(8),
  },
  courseTitle: {
    flex: 1,
    fontSize: s(14),
    fontWeight: '700',
    color: COLOR_TEXT_DARK,
    includeFontPadding: false,
  },
  sessionSubtitle: {
    fontSize: s(12),
    fontWeight: '500',
    color: COLOR_TEXT_MUTED,
    marginBottom: s(2),
    includeFontPadding: false,
  },
  sessionMetaText: {
    fontSize: s(11.5),
    color: COLOR_TEXT_MUTED,
    includeFontPadding: false,
  },

  statusPill: {
    paddingVertical: s(4),
    paddingHorizontal: s(10),
    borderRadius: s(12),
    alignItems: 'center',
    justifyContent: 'center',
  },
  statusPillText: {
    fontSize: s(11),
    fontWeight: '700',
    includeFontPadding: false,
  },

  statusPillHadir: {
    backgroundColor: '#EAF8EC',
  },
  statusPillTextHadir: {
    color: '#16A34A',
  },
  statusPillTerlambat: {
    backgroundColor: '#FEF5E7',
  },
  statusPillTextTerlambat: {
    color: '#D97706',
  },
  statusPillIzin: {
    backgroundColor: '#E0F2FE',
  },
  statusPillTextIzin: {
    color: '#0284C7',
  },
  statusPillTidakHadir: {
    backgroundColor: '#FEE2E2',
  },
  statusPillTextTidakHadir: {
    color: '#DC2626',
  },

  statusPillApproved: {
    backgroundColor: '#EAF8EC',
  },
  statusPillTextApproved: {
    color: '#16A34A',
  },
  statusPillPending: {
    backgroundColor: '#FEF5E7',
  },
  statusPillTextPending: {
    color: '#D97706',
  },
  statusPillRejected: {
    backgroundColor: '#FEE2E2',
  },
  statusPillTextRejected: {
    color: '#DC2626',
  },

  emptyContainer: {
    backgroundColor: '#FFFFFF',
    borderRadius: s(16),
    padding: s(24),
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: s(5),
    borderWidth: 1,
    borderColor: '#F1F5F9',
    shadowColor: '#64748B',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.05,
    shadowRadius: 8,
    elevation: 2,
  },
  emptyTitle: {
    fontSize: s(15.5),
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
  emptyActionBtn: {
    backgroundColor: COLOR_MAROON,
    paddingVertical: s(8),
    paddingHorizontal: s(16),
    borderRadius: s(20),
  },
  emptyActionBtnText: {
    fontSize: s(12.5),
    fontWeight: '600',
    color: '#FFFFFF',
  },
  emptyFilterResetBtn: {
    backgroundColor: COLOR_MAROON,
    paddingVertical: s(8),
    paddingHorizontal: s(16),
    borderRadius: s(20),
    marginTop: s(4),
  },
  emptyFilterResetText: {
    fontSize: s(12),
    fontWeight: '600',
    color: '#FFFFFF',
  },

  dropdownAnchorContainer: {
    position: 'relative',
    zIndex: 100,
  },
  statusFilterDropdownBtnOpen: {
    borderColor: COLOR_MAROON,
    backgroundColor: '#FDF2F4',
  },
  dropdownMenu: {
    position: 'absolute',
    top: '100%',
    right: 0,
    marginTop: s(4),
    backgroundColor: '#FFFFFF',
    borderRadius: s(12),
    paddingVertical: s(4),
    minWidth: s(130),
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.15,
    shadowRadius: 10,
    elevation: 10,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    zIndex: 999,
  },
  dropdownMenuItem: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: s(8),
    paddingHorizontal: s(12),
  },
  dropdownMenuItemSelected: {
    backgroundColor: '#FDF2F4',
  },
  dropdownMenuText: {
    fontSize: s(12.5),
    color: COLOR_TEXT_DARK,
    fontWeight: '500',
    includeFontPadding: false,
  },
  dropdownMenuTextSelected: {
    color: COLOR_MAROON,
    fontWeight: '700',
  },
  dropdownBackdrop: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    zIndex: 40,
  },
});
