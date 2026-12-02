import { Ionicons } from '@expo/vector-icons';
import { router, useLocalSearchParams, type Href } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import React, { useMemo, useState } from 'react';
import { Dimensions, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';

import { AslabHeader } from '@/components/aslab/aslab-header';
import { useAslab } from '@/features/aslab/aslab-context';
import { AslabCourseFormModal } from '@/features/aslab/components/AslabCourseFormModal';
import { AslabLabFormModal } from '@/features/aslab/components/AslabLabFormModal';
import type { AslabLabFormInput, CourseFormInput } from '@/features/aslab/types';
import type { LabDoc, SprintSessionDoc } from '@/types';

const { width: SCREEN_WIDTH } = Dimensions.get('window');
const SCALE = Math.min(Math.max(SCREEN_WIDTH / 402, 0.85), 1.25);
const s = (val: number) => Math.round(val * SCALE);

// Token warna mengikuti halaman aslab lain (gaya asprak)
const COLOR_BG = '#FBF9F9';
const COLOR_MAROON = '#64102A';
const COLOR_MAROON_SOFT = '#FDF2F4';
const COLOR_TEXT_DARK = '#1E293B';
const COLOR_TEXT_MUTED = '#64748B';
const COLOR_CARD_BORDER = '#F1E9E9';
const COLOR_DIVIDER = '#EFE7E8';

type IconName = keyof typeof Ionicons.glyphMap;
type ClassStatus = 'complete' | 'needAsprak' | 'needPraktikan';

const STATUS_META: Record<ClassStatus, { label: string; bg: string; fg: string }> = {
  complete: { label: 'Lengkap', bg: '#DCFCE7', fg: '#15803D' },
  needAsprak: { label: 'Butuh Asprak', bg: '#FEF3C7', fg: '#B45309' },
  needPraktikan: { label: 'Butuh Praktikan', bg: '#FFEDD5', fg: '#C2410C' },
};

const DAY_NAMES = ['Minggu', 'Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu'];

interface ClassRow {
  lab: LabDoc;
  room: string;
  scheduleLabel: string;
  praktikanCount: number;
  asprakCount: number;
  status: ClassStatus;
}

function formatRupiah(value: number): string {
  return `Rp${Math.round(value)
    .toString()
    .replace(/\B(?=(\d{3})+(?!\d))/g, '.')}`;
}

function formatClock(date: Date): string {
  const hh = String(date.getHours()).padStart(2, '0');
  const mm = String(date.getMinutes()).padStart(2, '0');
  return `${hh}.${mm}`;
}

/**
 * Jadwal kelas diambil dari sesi terdekat yang akan datang;
 * bila tidak ada, dari sesi terakhir. Format: "Selasa, 13.00 – 15.00".
 */
function getScheduleLabel(sessions: SprintSessionDoc[]): string {
  const valid = sessions
    .map((sess) => ({ start: new Date(sess.startAt), end: new Date(sess.endAt) }))
    .filter(({ start }) => !Number.isNaN(start.getTime()))
    .sort((a, b) => a.start.getTime() - b.start.getTime());
  if (valid.length === 0) return 'Jadwal belum diatur';

  const now = Date.now();
  const picked = valid.find(({ end }) => end.getTime() >= now) ?? valid[valid.length - 1];
  const endLabel = Number.isNaN(picked.end.getTime()) ? '' : ` – ${formatClock(picked.end)}`;
  return `${DAY_NAMES[picked.start.getDay()]}, ${formatClock(picked.start)}${endLabel}`;
}

function pickCourseIcon(name: string): IconName {
  const n = name.toLowerCase();
  if (n.includes('basis data') || n.includes('database')) return 'server-outline';
  if (n.includes('web') || n.includes('platform') || n.includes('mobile')) return 'laptop-outline';
  if (n.includes('sistem operasi') || n.includes('jaringan')) return 'settings-outline';
  if (n.includes('machine') || n.includes('kecerdasan') || n.includes('data mining'))
    return 'hardware-chip-outline';
  if (n.includes('struktur') || n.includes('algoritma') || n.includes('pemrograman'))
    return 'code-slash-outline';
  return 'flask-outline';
}

export default function AslabPraktikumDetailScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { courses, labs, labMembers, sessions, createLab, updateCourse } = useAslab();

  const [addClassOpen, setAddClassOpen] = useState(false);
  const [editOpen, setEditOpen] = useState(false);

  const course = useMemo(() => courses.find((c) => c.id === id), [courses, id]);

  const classRows = useMemo<ClassRow[]>(() => {
    const activeMembers = labMembers.filter((m) => m.isActive !== false);
    return labs
      .filter((lab) => lab.courseId === id)
      .sort((a, b) => a.name.localeCompare(b.name))
      .map((lab) => {
        const members = activeMembers.filter((m) => m.labId === lab.id);
        const praktikanCount = members.filter((m) => m.role === 'praktikan').length;
        const asprakCount = members.filter((m) => m.role === 'asprak').length;

        let status: ClassStatus = 'complete';
        if (asprakCount === 0) status = 'needAsprak';
        else if (
          praktikanCount === 0 ||
          (typeof lab.capacity === 'number' && praktikanCount < lab.capacity)
        )
          status = 'needPraktikan';

        return {
          lab,
          room: lab.location?.name || lab.building || '-',
          scheduleLabel: getScheduleLabel(sessions.filter((sess) => sess.labId === lab.id)),
          praktikanCount,
          asprakCount,
          status,
        };
      });
  }, [labs, labMembers, sessions, id]);

  const totals = useMemo(() => {
    const classIds = new Set(classRows.map((r) => r.lab.id));
    const members = labMembers.filter((m) => m.isActive !== false && classIds.has(m.labId));
    return {
      praktikan: new Set(members.filter((m) => m.role === 'praktikan').map((m) => m.userId)).size,
      asprak: new Set(members.filter((m) => m.role === 'asprak').map((m) => m.userId)).size,
    };
  }, [classRows, labMembers]);

  const goBack = () => {
    if (router.canGoBack()) router.back();
    else router.replace('/(aslab)/labs' as Href);
  };

  if (!course) {
    return (
      <View style={styles.screen}>
        <StatusBar style="light" />
        <AslabHeader variant="page" title="Detail Praktikum" onBack={goBack} />
        <View style={styles.notFound}>
          <Ionicons name="flask-outline" size={44} color="#CBD5E1" />
          <Text style={styles.notFoundTitle}>Praktikum tidak ditemukan</Text>
          <Text style={styles.notFoundSub}>Praktikum ini mungkin sudah dihapus.</Text>
        </View>
      </View>
    );
  }

  const rooms = Array.from(new Set(classRows.map((r) => r.room).filter((r) => r !== '-')));
  // Ruangan berasal dari kelas; baris ini disembunyikan selama belum ada kelas berruangan.
  const roomLabel =
    rooms.length === 0
      ? null
      : rooms.length <= 2
        ? rooms.join(', ')
        : `${rooms.slice(0, 2).join(', ')} +${rooms.length - 2}`;

  const grace = course.attendanceConfig?.gracePeriodMinutes;
  const fine = course.attendanceConfig?.lateFineAmount;

  // Informasi praktikum: grid dengan garis tipis (bukan card per item)
  const infoGrid: { icon: IconName; value: string; label: string }[][] = [
    [
      {
        icon: 'calendar-outline',
        value: course.totalMeetings ? String(course.totalMeetings) : '-',
        label: 'Pertemuan',
      },
      { icon: 'cash-outline', value: typeof fine === 'number' ? formatRupiah(fine) : '-', label: 'Denda' },
      {
        icon: 'alarm-outline',
        value: typeof grace === 'number' ? `${grace} menit` : '-',
        label: 'Toleransi',
      },
    ],
    [
      { icon: 'layers-outline', value: String(classRows.length), label: 'Total Kelas' },
      { icon: 'people-outline', value: String(totals.praktikan), label: 'Total Praktikan' },
      { icon: 'school-outline', value: String(totals.asprak), label: 'Total Asprak' },
    ],
  ];

  const actions: { icon: IconName; label: string; onPress: () => void }[] = [
    { icon: 'add-circle-outline', label: 'Tambah\nKelas', onPress: () => setAddClassOpen(true) },
    { icon: 'create-outline', label: 'Edit\nPraktikum', onPress: () => setEditOpen(true) },
  ];

  const handleAddClass = async (input: AslabLabFormInput) => {
    await createLab({ ...input, courseId: course.id });
  };

  const handleEditCourse = async (input: CourseFormInput) => {
    await updateCourse(course.id, input);
  };

  return (
    <View style={styles.screen}>
      <StatusBar style="light" />
      <AslabHeader variant="page" title="Detail Praktikum" onBack={goBack} />

      <ScrollView
        style={styles.scroll}
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
      >
        {/* ================= IDENTITAS PRAKTIKUM ================= */}
        <View style={styles.card}>
          <View style={styles.heroRow}>
            <View style={styles.heroIcon}>
              <Ionicons name={pickCourseIcon(course.name)} size={30} color={COLOR_MAROON} />
            </View>
            <View style={styles.heroText}>
              <Text style={styles.courseName} numberOfLines={2}>
                {course.name}
              </Text>
              <View style={styles.chip}>
                <Text style={styles.chipText}>Praktikum · {course.code}</Text>
              </View>
              {roomLabel ? (
                <View style={styles.metaRow}>
                  <Ionicons name="business-outline" size={13} color={COLOR_TEXT_MUTED} />
                  <Text style={styles.metaText} numberOfLines={1}>
                    {roomLabel}
                  </Text>
                </View>
              ) : null}
            </View>
          </View>

          <View style={styles.infoGrid}>
            {infoGrid.map((row, rowIdx) => (
              <View key={`row-${rowIdx}`} style={[styles.infoRow, rowIdx > 0 && styles.infoRowDivider]}>
                {row.map((item, idx) => (
                  <View key={item.label} style={[styles.infoItem, idx > 0 && styles.infoItemDivider]}>
                    <View style={styles.infoValueRow}>
                      <Ionicons name={item.icon} size={14} color={COLOR_MAROON} />
                      <Text style={styles.infoValue} numberOfLines={1} adjustsFontSizeToFit>
                        {item.value}
                      </Text>
                    </View>
                    <Text style={styles.infoLabel} numberOfLines={1}>
                      {item.label}
                    </Text>
                  </View>
                ))}
              </View>
            ))}
          </View>
        </View>

        {/* ================= AKSI ================= */}
        <View style={styles.actionRow}>
          {actions.map((action) => (
            <TouchableOpacity
              key={action.label}
              style={styles.actionBtn}
              onPress={action.onPress}
              activeOpacity={0.85}
            >
              <Ionicons name={action.icon} size={22} color="#FFFFFF" />
              <Text style={styles.actionText}>{action.label}</Text>
            </TouchableOpacity>
          ))}
        </View>

        {/* ================= KELAS PRAKTIKUM ================= */}
        <View style={styles.sectionTitleRow}>
          <Ionicons name="layers-outline" size={18} color={COLOR_MAROON} />
          <Text style={styles.sectionTitle}>Kelas Praktikum ({classRows.length})</Text>
        </View>

        {classRows.length === 0 ? (
          <View style={styles.emptyBox}>
            <Ionicons name="layers-outline" size={40} color="#CBD5E1" />
            <Text style={styles.emptyTitle}>Belum ada kelas</Text>
            <Text style={styles.emptySub}>
              Tambahkan kelas pertama untuk praktikum ini lewat tombol Tambah Kelas.
            </Text>
          </View>
        ) : (
          classRows.map((row) => {
            const status = STATUS_META[row.status];
            const capacityLabel =
              typeof row.lab.capacity === 'number'
                ? `${row.praktikanCount} / ${row.lab.capacity}`
                : String(row.praktikanCount);
            return (
              <TouchableOpacity
                key={row.lab.id}
                style={styles.card}
                activeOpacity={0.85}
                onPress={() =>
                  router.push(`/(aslab)/lab/${encodeURIComponent(row.lab.id)}` as Href)
                }
              >
                <View style={styles.classTop}>
                  <View style={styles.classIcon}>
                    <Ionicons name="flask-outline" size={20} color={COLOR_MAROON} />
                  </View>
                  <View style={styles.classText}>
                    <Text style={styles.className} numberOfLines={1}>
                      {row.lab.name}
                    </Text>
                    <View style={styles.metaRow}>
                      <Ionicons name="desktop-outline" size={13} color={COLOR_TEXT_MUTED} />
                      <Text style={styles.metaText} numberOfLines={1}>
                        {row.room}
                      </Text>
                    </View>
                    <View style={styles.metaRow}>
                      <Ionicons name="time-outline" size={13} color={COLOR_TEXT_MUTED} />
                      <Text style={styles.metaText} numberOfLines={1}>
                        {row.scheduleLabel}
                      </Text>
                    </View>
                  </View>
                  <View style={[styles.statusPill, { backgroundColor: status.bg }]}>
                    <Text style={[styles.statusPillText, { color: status.fg }]} numberOfLines={1}>
                      {status.label}
                    </Text>
                  </View>
                  <Ionicons name="chevron-forward" size={18} color={COLOR_TEXT_DARK} />
                </View>

                <View style={styles.classStats}>
                  <View style={styles.classStatItem}>
                    <Ionicons name="people-outline" size={16} color={COLOR_TEXT_MUTED} />
                    <View>
                      <Text style={styles.classStatLabel}>Jumlah Praktikan</Text>
                      <Text style={styles.classStatValue}>{capacityLabel}</Text>
                    </View>
                  </View>
                  <View style={[styles.classStatItem, styles.classStatDivider]}>
                    <Ionicons name="school-outline" size={16} color={COLOR_TEXT_MUTED} />
                    <View>
                      <Text style={styles.classStatLabel}>Jumlah Asprak</Text>
                      <Text style={styles.classStatValue}>{row.asprakCount}</Text>
                    </View>
                  </View>
                </View>
              </TouchableOpacity>
            );
          })
        )}
      </ScrollView>

      <AslabLabFormModal
        visible={addClassOpen}
        initialData={null}
        courses={courses}
        defaultCourseId={course.id}
        createTitle="Tambah Kelas Praktikum"
        onClose={() => setAddClassOpen(false)}
        onSubmit={handleAddClass}
      />

      <AslabCourseFormModal
        visible={editOpen}
        initialData={course}
        onClose={() => setEditOpen(false)}
        onSubmit={handleEditCourse}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  // Latar polos tanpa sekat agar header batik menyambung mulus ke konten
  screen: {
    flex: 1,
    backgroundColor: COLOR_BG,
  },
  scroll: {
    flex: 1,
  },
  scrollContent: {
    paddingHorizontal: s(16),
    paddingTop: s(14),
    paddingBottom: s(24),
    gap: s(10),
  },
  card: {
    backgroundColor: '#FFFFFF',
    borderRadius: s(16),
    borderWidth: 1,
    borderColor: COLOR_CARD_BORDER,
    padding: s(14),
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.04,
    shadowRadius: 6,
    elevation: 1,
  },

  /* Identitas praktikum */
  heroRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: s(14),
  },
  heroIcon: {
    width: s(60),
    height: s(60),
    borderRadius: s(16),
    backgroundColor: COLOR_MAROON_SOFT,
    alignItems: 'center',
    justifyContent: 'center',
  },
  heroText: {
    flex: 1,
    gap: s(4),
  },
  courseName: {
    fontSize: s(19),
    fontWeight: '800',
    color: COLOR_TEXT_DARK,
  },
  chip: {
    alignSelf: 'flex-start',
    paddingHorizontal: s(10),
    paddingVertical: s(3),
    borderRadius: s(10),
    backgroundColor: '#FDE8EC',
  },
  chipText: {
    fontSize: s(11),
    fontWeight: '700',
    color: COLOR_MAROON,
  },
  metaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: s(5),
  },
  metaText: {
    flexShrink: 1,
    fontSize: s(12),
    color: COLOR_TEXT_MUTED,
  },

  /* Grid informasi dengan garis tipis */
  infoGrid: {
    marginTop: s(14),
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: COLOR_DIVIDER,
  },
  infoRow: {
    flexDirection: 'row',
    paddingVertical: s(10),
  },
  infoRowDivider: {
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: COLOR_DIVIDER,
  },
  infoItem: {
    flex: 1,
    paddingHorizontal: s(8),
    gap: s(2),
  },
  infoItemDivider: {
    borderLeftWidth: StyleSheet.hairlineWidth,
    borderLeftColor: COLOR_DIVIDER,
  },
  infoValueRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: s(5),
  },
  infoValue: {
    flexShrink: 1,
    fontSize: s(14),
    fontWeight: '800',
    color: COLOR_TEXT_DARK,
  },
  infoLabel: {
    fontSize: s(11),
    color: COLOR_TEXT_MUTED,
  },

  /* Tombol aksi */
  actionRow: {
    flexDirection: 'row',
    gap: s(10),
  },
  actionBtn: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: s(4),
    paddingVertical: s(12),
    borderRadius: s(14),
    backgroundColor: COLOR_MAROON,
    shadowColor: COLOR_MAROON,
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.2,
    shadowRadius: 6,
    elevation: 3,
  },
  actionText: {
    fontSize: s(12),
    fontWeight: '700',
    color: '#FFFFFF',
    textAlign: 'center',
  },

  /* Kelas praktikum */
  sectionTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: s(8),
    marginTop: s(6),
  },
  sectionTitle: {
    fontSize: s(15),
    fontWeight: '800',
    color: COLOR_TEXT_DARK,
  },
  classTop: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: s(10),
  },
  classIcon: {
    width: s(42),
    height: s(42),
    borderRadius: s(12),
    backgroundColor: COLOR_MAROON_SOFT,
    alignItems: 'center',
    justifyContent: 'center',
  },
  classText: {
    flex: 1,
    gap: s(2),
  },
  className: {
    fontSize: s(14.5),
    fontWeight: '800',
    color: COLOR_TEXT_DARK,
  },
  statusPill: {
    alignSelf: 'flex-start',
    paddingHorizontal: s(10),
    paddingVertical: s(4),
    borderRadius: s(10),
    maxWidth: s(120),
  },
  statusPillText: {
    fontSize: s(11),
    fontWeight: '700',
  },
  classStats: {
    flexDirection: 'row',
    marginTop: s(12),
    paddingTop: s(10),
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: COLOR_DIVIDER,
  },
  classStatItem: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: s(8),
    paddingHorizontal: s(6),
  },
  classStatDivider: {
    borderLeftWidth: StyleSheet.hairlineWidth,
    borderLeftColor: COLOR_DIVIDER,
    paddingLeft: s(12),
  },
  classStatLabel: {
    fontSize: s(11),
    color: COLOR_TEXT_MUTED,
  },
  classStatValue: {
    fontSize: s(13.5),
    fontWeight: '800',
    color: COLOR_TEXT_DARK,
  },

  emptyBox: {
    alignItems: 'center',
    paddingVertical: s(32),
    paddingHorizontal: s(24),
    gap: s(6),
  },
  emptyTitle: {
    fontSize: s(15),
    fontWeight: '700',
    color: COLOR_TEXT_DARK,
  },
  emptySub: {
    fontSize: s(12.5),
    color: COLOR_TEXT_MUTED,
    textAlign: 'center',
  },

  /* Praktikum tidak ditemukan */
  notFound: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: s(32),
    gap: s(8),
  },
  notFoundTitle: {
    fontSize: s(16),
    fontWeight: '700',
    color: COLOR_TEXT_DARK,
  },
  notFoundSub: {
    fontSize: s(13),
    color: COLOR_TEXT_MUTED,
    textAlign: 'center',
  },
});
