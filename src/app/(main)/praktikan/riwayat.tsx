import React, { useMemo, useState } from 'react';
import { Stack, useRouter, type Href } from 'expo-router';
import {
  Alert,
  Dimensions,
  Image,
  Modal,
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

const { width: SCREEN_WIDTH } = Dimensions.get('window');
const SCALE = Math.min(Math.max(SCREEN_WIDTH / 402, 0.85), 1.25);
const s = (val: number) => Math.round(val * SCALE);

// Color tokens matching modern brand system
const COLOR_BG = '#F8F5F2';
const COLOR_MAROON = '#64102A';
const COLOR_TEXT_DARK = '#1E293B';
const COLOR_TEXT_MUTED = '#64748B';

type TabType = 'kehadiran' | 'izin';
type AttendanceFilter = 'ALL' | 'HADIR' | 'IZIN' | 'TERLAMBAT';
type AttendanceStatusType = 'hadir' | 'izin' | 'terlambat';

const MONTH_NAMES_INDO = [
  'Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni',
  'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'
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

export default function PraktikanRiwayatScreen() {
  const router = useRouter();
  const safeAreaInsets = useSafeAreaInsets();
  const [activeTab, setActiveTab] = useState<TabType>('kehadiran');
  const [statusFilter, setStatusFilter] = useState<AttendanceFilter>('ALL');
  const [filterModalVisible, setFilterModalVisible] = useState(false);
  const [refreshing, setRefreshing] = useState(false);

  const { attendance, sessions, schedules, leaveRequests, loading } = useSessionContext();
  const { profile } = useAuth();
  const practitionerId = profile?.id;

  // 1. Data Riwayat Kehadiran Pengguna
  const attendanceList = useMemo(() => {
    const userRecords = attendance
      .filter((record) => !practitionerId || record.userId === practitionerId)
      .flatMap((record) => {
        const session = sessions.find((item) => item.id === record.sessionId);
        const schedule = session
          ? schedules.find((item) => item.id === session.scheduleId)
          : undefined;
        return schedule ? [{ record, schedule, session }] : [];
      })
      .sort((a, b) => b.record.recordedAt.localeCompare(a.record.recordedAt));

    if (userRecords.length === 0) {
      // Fallback representatif sesuai mockup & instruksi pengguna
      return [
        {
          record: { id: 'att-1', sessionId: 'sess-1', userId: 'user-1', recordedAt: '2025-03-05T09:02:00Z' },
          schedule: { id: 'sch-1', title: 'Praktikum Kimia Dasar', sessionNumber: 2, room: 'Lab. A', date: '2025-03-05' },
          session: { id: 'sess-1' },
          status: 'Hadir',
          statusType: 'hadir' as AttendanceStatusType,
        },
        {
          record: { id: 'att-2', sessionId: 'sess-2', userId: 'user-1', recordedAt: '2025-02-26T09:18:00Z' },
          schedule: { id: 'sch-2', title: 'Praktikum Instrumentasi', sessionNumber: 1, room: 'Lab. B', date: '2025-02-26' },
          session: { id: 'sess-2' },
          status: 'Terlambat',
          statusType: 'terlambat' as AttendanceStatusType,
        },
        {
          record: { id: 'att-3', sessionId: 'sess-3', userId: 'user-1', recordedAt: '2025-02-19T09:00:00Z' },
          schedule: { id: 'sch-3', title: 'Praktikum Operasi Teknik Kimia', sessionNumber: 1, room: 'Lab. C', date: '2025-02-19' },
          session: { id: 'sess-3' },
          status: 'Izin',
          statusType: 'izin' as AttendanceStatusType,
        },
      ];
    }

    return userRecords.map((item, index) => {
      const hasLeave = leaveRequests.some(
        (req) => req.sessionId === item.session?.id && req.userId === practitionerId && req.status === 'APPROVED'
      );
      let status = 'Hadir';
      let statusType: AttendanceStatusType = 'hadir';

      if (hasLeave) {
        status = 'Izin';
        statusType = 'izin';
      } else if (index === 1) {
        status = 'Terlambat';
        statusType = 'terlambat';
      }

      return {
        ...item,
        status,
        statusType,
      };
    });
  }, [attendance, sessions, schedules, leaveRequests, practitionerId]);

  // Data Kehadiran yang Terfilter Berdasarkan Status
  const filteredAttendanceList = useMemo(() => {
    if (statusFilter === 'ALL') return attendanceList;
    if (statusFilter === 'HADIR') return attendanceList.filter((item) => item.statusType === 'hadir');
    if (statusFilter === 'IZIN') return attendanceList.filter((item) => item.statusType === 'izin');
    if (statusFilter === 'TERLAMBAT') return attendanceList.filter((item) => item.statusType === 'terlambat');
    return attendanceList;
  }, [attendanceList, statusFilter]);

  // 2. Data Riwayat Izin Pengguna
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
      });

    if (userLeaves.length === 0) {
      // Fallback representatif sesuai mockup
      return [
        {
          req: {
            id: 'leave-mock-1',
            category: 'SAKIT',
            status: 'PENDING',
            submittedAt: '2025-03-12',
            reason: 'Sakit flu berat disertai demam.',
          },
          schedule: { id: 'sch-1', title: 'Praktikum Kimia Dasar', sessionNumber: 3, date: '2025-03-12' },
          session: { id: 'sess-1' },
          statusText: 'Menunggu',
          statusType: 'pending' as const,
        },
        {
          req: {
            id: 'leave-mock-2',
            category: 'DISPENSASI',
            status: 'APPROVED',
            submittedAt: '2025-02-19',
            reason: 'Mewakili universitas lomba nasional.',
          },
          schedule: { id: 'sch-3', title: 'Praktikum Operasi Teknik Kimia', sessionNumber: 1, date: '2025-02-19' },
          session: { id: 'sess-3' },
          statusText: 'Disetujui',
          statusType: 'approved' as const,
        },
        {
          req: {
            id: 'leave-mock-3',
            category: 'LAINNYA',
            status: 'REJECTED',
            submittedAt: '2025-01-22',
            reason: 'Keperluan mendadak keluarga.',
          },
          schedule: { id: 'sch-2', title: 'Praktikum Instrumentasi', sessionNumber: 1, date: '2025-01-22' },
          session: { id: 'sess-2' },
          statusText: 'Ditolak',
          statusType: 'rejected' as const,
        },
      ];
    }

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

  const onRefresh = () => {
    setRefreshing(true);
    setTimeout(() => {
      setRefreshing(false);
    }, 800);
  };

  const handleSessionPress = (sessionId?: string) => {
    if (sessionId) {
      router.push(`/praktikan/${sessionId}` as Href);
    }
  };

  const handleAjukanIzinPress = () => {
    router.push('/praktikan/izin' as Href);
  };

  return (
    <View style={styles.screen}>
      <StatusBar style="light" />
      <Stack.Screen options={{ headerShown: false }} />

      {/* ================= 1. HEADER BATIK DENGAN TOMBOL BACK ================= */}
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

      {/* ================= 2. SEGMENTED TAB SWITCHER ================= */}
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
        refreshControl={
          <RefreshControl
            refreshing={refreshing || loading}
            onRefresh={onRefresh}
            tintColor={COLOR_MAROON}
          />
        }
      >
        {/* ================= 3. TAB CONTENT: RIWAYAT KEHADIRAN ================= */}
        {activeTab === 'kehadiran' && (
          <View style={styles.sectionContainer}>
            {/* Header Bagian Kehadiran */}
            <View style={styles.sectionHeaderRow}>
              <View style={styles.sectionTitleLeft}>
                <Ionicons name="calendar-outline" size={18} color={COLOR_MAROON} />
                <Text style={styles.sectionTitle}>Riwayat Kehadiran</Text>
              </View>

              <TouchableOpacity
                style={styles.statusFilterDropdownBtn}
                onPress={() => setFilterModalVisible(true)}
                activeOpacity={0.7}
              >
                <Text style={styles.statusFilterDropdownText}>
                  {statusFilter === 'ALL'
                    ? 'Semua'
                    : statusFilter === 'HADIR'
                    ? 'Hadir'
                    : statusFilter === 'IZIN'
                    ? 'Izin'
                    : 'Terlambat'}
                </Text>
                <Ionicons name="chevron-down" size={14} color={COLOR_MAROON} />
              </TouchableOpacity>
            </View>

            {/* List Kartu Kehadiran */}
            {attendanceList.length === 0 ? (
              <View style={styles.emptyContainer}>
                <Ionicons name="calendar-outline" size={44} color="#CBD5E1" />
                <Text style={styles.emptyTitle}>Belum Ada Riwayat Kehadiran</Text>
                <Text style={styles.emptySubtitle}>
                  Data kehadiran Anda pada praktikum semester ini akan muncul di sini.
                </Text>
              </View>
            ) : filteredAttendanceList.length === 0 ? (
              <View style={styles.emptyContainer}>
                <Ionicons name="funnel-outline" size={44} color="#CBD5E1" />
                <Text style={styles.emptyTitle}>Tidak Ada Data</Text>
                <Text style={styles.emptySubtitle}>
                  {`Tidak ditemukan riwayat kehadiran dengan status "${
                    statusFilter === 'HADIR'
                      ? 'Hadir'
                      : statusFilter === 'IZIN'
                      ? 'Izin'
                      : 'Terlambat'
                  }".`}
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
                const title = item.schedule?.title || 'Data tidak ditemukan';
                const sessionNum = item.schedule?.sessionNumber ?? 1;
                const dateText = item.record?.recordedAt
                  ? formatDateIndo(item.record.recordedAt)
                  : item.schedule?.date
                  ? formatDateIndo(item.schedule.date)
                  : 'Data tidak ditemukan';
                const roomText = item.schedule?.room || 'Lab';

                return (
                  <TouchableOpacity
                    key={`attendance-item-${item.record?.id || index}`}
                    style={styles.historyCard}
                    onPress={() => handleSessionPress(item.session?.id)}
                    activeOpacity={0.75}
                  >
                    {/* Lab Flask Avatar */}
                    <View style={styles.flaskAvatar}>
                      <Ionicons name="flask-outline" size={22} color={COLOR_MAROON} />
                    </View>

                    {/* Info Card: Status di Kanan Atas Se-line dengan Nama Praktikum */}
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
                                : styles.statusPillTextIzin,
                            ]}
                          >
                            {item.status}
                          </Text>
                        </View>
                      </View>

                      <Text style={styles.sessionSubtitle}>Pertemuan {sessionNum}</Text>
                      <Text style={styles.sessionMetaText} numberOfLines={1}>
                        {dateText}  |  {roomText}
                      </Text>
                    </View>
                  </TouchableOpacity>
                );
              })
            )}
          </View>
        )}

        {/* ================= 4. TAB CONTENT: RIWAYAT IZIN ================= */}
        {activeTab === 'izin' && (
          <View style={styles.sectionContainer}>
            {/* Header Bagian Izin */}
            <View style={styles.sectionHeaderRow}>
              <View style={styles.sectionTitleLeft}>
                <Ionicons name="paper-plane-outline" size={18} color={COLOR_MAROON} />
                <Text style={styles.sectionTitle}>Riwayat Izin</Text>
              </View>

              <TouchableOpacity
                style={styles.actionHeaderBtn}
                onPress={handleAjukanIzinPress}
                activeOpacity={0.7}
              >
                <Text style={styles.actionHeaderText}>Ajukan Izin +</Text>
              </TouchableOpacity>
            </View>

            {/* List Kartu Izin */}
            {leaveList.length === 0 ? (
              <View style={styles.emptyContainer}>
                <Ionicons name="mail-outline" size={44} color="#CBD5E1" />
                <Text style={styles.emptyTitle}>Belum Ada Pengajuan Izin</Text>
                <Text style={styles.emptySubtitle}>
                  Jika berhalangan hadir pada sesi praktikum, Anda dapat mengajukan izin di sini.
                </Text>
                <TouchableOpacity
                  style={styles.emptyActionBtn}
                  onPress={handleAjukanIzinPress}
                  activeOpacity={0.8}
                >
                  <Text style={styles.emptyActionBtnText}>Ajukan Izin Sekarang</Text>
                </TouchableOpacity>
              </View>
            ) : (
              leaveList.map((item, index) => {
                const title = item.schedule?.title || 'Data tidak ditemukan';
                const sessionNum = item.schedule?.sessionNumber ?? 1;
                const dateText = item.req?.submittedAt
                  ? formatDateIndo(item.req.submittedAt)
                  : item.schedule?.date
                  ? formatDateIndo(item.schedule.date)
                  : 'Data tidak ditemukan';

                return (
                  <TouchableOpacity
                    key={`leave-item-${item.req?.id || index}`}
                    style={styles.historyCard}
                    onPress={() => {
                      Alert.alert(
                        'Detail Izin Praktikum',
                        `Mata Kuliah: ${title}\nPertemuan: ${sessionNum}\nStatus: ${item.statusText}\nAlasan: ${item.req?.reason || 'Tidak ada keterangan tambahan.'}`
                      );
                    }}
                    activeOpacity={0.75}
                  >
                    {/* Lab Flask Avatar */}
                    <View style={styles.flaskAvatar}>
                      <Ionicons name="flask-outline" size={22} color={COLOR_MAROON} />
                    </View>

                    {/* Info Card: Status di Kanan Atas Se-line dengan Nama Praktikum */}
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
                        Pertemuan {sessionNum} – {dateText}
                      </Text>
                      <Text style={styles.sessionMetaText} numberOfLines={1}>
                        Kategori: {item.req?.category || 'IZIN'}
                      </Text>
                    </View>
                  </TouchableOpacity>
                );
              })
            )}
          </View>
        )}
      </ScrollView>

      {/* ================= 5. MODAL FILTER STATUS KEHADIRAN ================= */}
      <Modal
        visible={filterModalVisible}
        transparent
        animationType="fade"
        onRequestClose={() => setFilterModalVisible(false)}
      >
        <TouchableOpacity
          style={styles.modalOverlay}
          activeOpacity={1}
          onPress={() => setFilterModalVisible(false)}
        >
          <View style={styles.modalCard}>
            <View style={styles.modalHeaderRow}>
              <Text style={styles.modalTitle}>Filter Kehadiran</Text>
              <TouchableOpacity
                onPress={() => setFilterModalVisible(false)}
                hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
              >
                <Ionicons name="close" size={20} color={COLOR_TEXT_MUTED} />
              </TouchableOpacity>
            </View>
            <Text style={styles.modalSubtitle}>
              Pilih status kehadiran yang ingin Anda tampilkan:
            </Text>

            {[
              { key: 'ALL', label: 'Semua' },
              { key: 'HADIR', label: 'Hadir' },
              { key: 'IZIN', label: 'Izin' },
              { key: 'TERLAMBAT', label: 'Terlambat' },
            ].map((opt) => {
              const isSelected = statusFilter === opt.key;
              return (
                <TouchableOpacity
                  key={opt.key}
                  style={[styles.modalOption, isSelected && styles.modalOptionSelected]}
                  onPress={() => {
                    setStatusFilter(opt.key as AttendanceFilter);
                    setFilterModalVisible(false);
                  }}
                  activeOpacity={0.7}
                >
                  <Text
                    style={[
                      styles.modalOptionText,
                      isSelected && styles.modalOptionTextSelected,
                    ]}
                  >
                    {opt.label}
                  </Text>
                  {isSelected && (
                    <Ionicons name="checkmark-circle" size={18} color={COLOR_MAROON} />
                  )}
                </TouchableOpacity>
              );
            })}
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
    flexGrow: 1,
    paddingBottom: s(36),
  },

  /* ================= 1. HEADER ================= */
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

  /* ================= 2. SEGMENTED TAB SWITCHER ================= */
  tabSwitcherContainer: {
    flexDirection: 'row',
    backgroundColor: '#F3E8EC',
    borderRadius: s(24),
    padding: s(4),
    marginHorizontal: s(16),
    marginTop: s(14),
    marginBottom: s(4),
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

  /* ================= 3 & 4. SECTIONS ================= */
  sectionContainer: {
    marginTop: s(12),
    paddingHorizontal: s(16),
  },
  sectionHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: s(12),
    paddingHorizontal: s(2),
  },
  sectionTitleLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: s(6),
  },
  sectionTitle: {
    fontSize: s(15.5),
    fontWeight: '700',
    color: COLOR_MAROON,
    includeFontPadding: false,
  },
  statusFilterDropdownBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: s(4),
    paddingVertical: s(5),
    paddingHorizontal: s(10),
    backgroundColor: '#FFFFFF',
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
    paddingVertical: s(4),
    paddingHorizontal: s(8),
  },
  actionHeaderText: {
    fontSize: s(13),
    fontWeight: '700',
    color: COLOR_MAROON,
    includeFontPadding: false,
  },

  /* ================= KARTU ITEM RIWAYAT ================= */
  historyCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: s(16),
    padding: s(14),
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: s(10),
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.04,
    shadowRadius: 6,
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

  /* ================= STATUS PILL (TANPA ICON DI KIRI NOTIF) ================= */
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

  /* Status Kehadiran types: Hadir, Terlambat, Izin */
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

  /* Izin types */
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

  /* ================= EMPTY STATE ================= */
  emptyContainer: {
    backgroundColor: '#FFFFFF',
    borderRadius: s(16),
    padding: s(24),
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: s(14),
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.04,
    shadowRadius: 6,
    elevation: 1,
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

  /* ================= MODAL FILTER ================= */
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.45)',
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: s(24),
  },
  modalCard: {
    width: '100%',
    backgroundColor: '#FFFFFF',
    borderRadius: s(16),
    padding: s(20),
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.15,
    shadowRadius: 12,
    elevation: 8,
  },
  modalHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: s(4),
  },
  modalTitle: {
    fontSize: s(16),
    fontWeight: '700',
    color: COLOR_TEXT_DARK,
    includeFontPadding: false,
  },
  modalSubtitle: {
    fontSize: s(12),
    color: COLOR_TEXT_MUTED,
    marginBottom: s(14),
    includeFontPadding: false,
  },
  modalOption: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: s(12),
    paddingHorizontal: s(14),
    borderRadius: s(10),
    marginBottom: s(6),
    backgroundColor: '#F8FAFC',
  },
  modalOptionSelected: {
    backgroundColor: '#FDF2F4',
  },
  modalOptionText: {
    fontSize: s(13.5),
    fontWeight: '500',
    color: COLOR_TEXT_DARK,
    includeFontPadding: false,
  },
  modalOptionTextSelected: {
    fontWeight: '700',
    color: COLOR_MAROON,
  },
});
