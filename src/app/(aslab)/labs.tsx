import { Ionicons } from '@expo/vector-icons';
import { router, type Href } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import React, { useMemo, useState } from 'react';
import {
  Dimensions,
  FlatList,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';

import { AslabHeader } from '@/components/aslab/aslab-header';
import { useAslab } from '@/features/aslab/aslab-context';
import { AslabCourseFormModal } from '@/features/aslab/components/AslabCourseFormModal';
import { RoomMasterModal } from '@/features/aslab/components/RoomMasterModal';
import type { CourseFormInput } from '@/features/aslab/types';
import type { CourseDoc, LabDoc } from '@/types';

const { width: SCREEN_WIDTH } = Dimensions.get('window');
const SCALE = Math.min(Math.max(SCREEN_WIDTH / 402, 0.85), 1.25);
const s = (val: number) => Math.round(val * SCALE);

// Token warna mengikuti halaman aslab lain (gaya asprak)
const COLOR_BG = '#FBF9F9';
const COLOR_MAROON = '#64102A';
const COLOR_MAROON_SOFT = '#FDF2F4';
const COLOR_TEXT_DARK = '#1E293B';
const COLOR_TEXT_MUTED = '#64748B';
const COLOR_BORDER = '#E2E8F0';
const COLOR_CARD_BORDER = '#F1E9E9';
const COLOR_DIVIDER = '#EFE7E8';

type FilterKey = 'all' | 'active' | 'action';
type SortKey = 'newest' | 'name';
type PraktikumStatus = 'complete' | 'needAsprak' | 'incomplete';
type IconName = keyof typeof Ionicons.glyphMap;

const FILTERS: { key: FilterKey; label: string }[] = [
  { key: 'all', label: 'Semua' },
  { key: 'active', label: 'Aktif' },
  { key: 'action', label: 'Butuh Tindakan' },
];

const SORT_LABEL: Record<SortKey, string> = {
  newest: 'Terbaru',
  name: 'Nama A–Z',
};

const STATUS_META: Record<PraktikumStatus, { label: string; bg: string; fg: string }> = {
  complete: { label: 'Lengkap', bg: '#DCFCE7', fg: '#15803D' },
  needAsprak: { label: 'Butuh Asprak', bg: '#FEF3C7', fg: '#B45309' },
  incomplete: { label: 'Data Belum Lengkap', bg: '#FEE2E2', fg: '#B91C1C' },
};

interface PraktikumRow {
  course: CourseDoc;
  classCount: number;
  praktikanCount: number;
  asprakCount: number;
  graceLabel: string;
  fineLabel: string;
  isActive: boolean;
  status: PraktikumStatus;
}

function formatRupiah(value: number): string {
  return `Rp${Math.round(value)
    .toString()
    .replace(/\B(?=(\d{3})+(?!\d))/g, '.')}`;
}

function formatRange(values: number[], format: (v: number) => string): string {
  if (values.length === 0) return '-';
  const min = Math.min(...values);
  const max = Math.max(...values);
  return min === max ? format(min) : `${format(min)}–${format(max)}`;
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
  return 'book-outline';
}

export default function AslabPraktikumScreen() {
  const { courses, labs, labMembers, createCourse } = useAslab();

  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<FilterKey>('all');
  const [sortKey, setSortKey] = useState<SortKey>('newest');
  const [formOpen, setFormOpen] = useState(false);
  const [roomsOpen, setRoomsOpen] = useState(false);

  const rows = useMemo<PraktikumRow[]>(() => {
    const labsByCourse = new Map<string, LabDoc[]>();
    for (const lab of labs) {
      // Kelas yang dihapus (isActive: false) tidak dihitung
      if (!lab.courseId || lab.isActive === false) continue;
      const list = labsByCourse.get(lab.courseId) ?? [];
      list.push(lab);
      labsByCourse.set(lab.courseId, list);
    }

    const activeMembers = labMembers.filter((m) => m.isActive !== false);

    return courses.map((course) => {
      const classes = labsByCourse.get(course.id) ?? [];
      const classIds = new Set(classes.map((l) => l.id));
      const members = activeMembers.filter((m) => classIds.has(m.labId));
      const praktikan = new Set(members.filter((m) => m.role === 'praktikan').map((m) => m.userId));
      const asprak = new Set(members.filter((m) => m.role === 'asprak').map((m) => m.userId));
      const classesWithAsprak = new Set(
        members.filter((m) => m.role === 'asprak').map((m) => m.labId)
      );

      let status: PraktikumStatus = 'complete';
      if (classes.length === 0) status = 'incomplete';
      else if (classes.some((l) => !classesWithAsprak.has(l.id))) status = 'needAsprak';

      return {
        course,
        classCount: classes.length,
        praktikanCount: praktikan.size,
        asprakCount: asprak.size,
        // Utamakan aturan milik praktikum; data lama tanpa aturan memakai rentang dari kelas.
        graceLabel: formatRange(
          course.attendanceConfig
            ? [course.attendanceConfig.gracePeriodMinutes]
            : classes
                .map((l) => l.attendanceConfig?.gracePeriodMinutes)
                .filter((v): v is number => typeof v === 'number'),
          (v) => `${v} mnt`
        ),
        fineLabel: formatRange(
          course.attendanceConfig
            ? [course.attendanceConfig.lateFineAmount]
            : classes
                .map((l) => l.attendanceConfig?.lateFineAmount)
                .filter((v): v is number => typeof v === 'number'),
          formatRupiah
        ),
        isActive: classes.some((l) => l.isActive !== false),
        status,
      };
    });
  }, [courses, labs, labMembers]);

  const filteredRows = useMemo(() => {
    const q = query.trim().toLowerCase();
    return rows
      .filter((row) => {
        if (filter === 'active' && !row.isActive) return false;
        if (filter === 'action' && row.status === 'complete') return false;
        if (!q) return true;
        return [row.course.name, row.course.code].some((f) => f.toLowerCase().includes(q));
      })
      .sort((a, b) => {
        if (sortKey === 'name') return a.course.name.localeCompare(b.course.name);
        return (b.course.createdAt ?? '').localeCompare(a.course.createdAt ?? '');
      });
  }, [rows, query, filter, sortKey]);

  const handleCreate = async (input: CourseFormInput) => {
    await createCourse(input);
  };

  const toggleSort = () => setSortKey((prev) => (prev === 'newest' ? 'name' : 'newest'));

  const listHeader = (
    <View style={styles.listHeader}>
      <View style={styles.searchBox}>
        <Ionicons name="search-outline" size={18} color={COLOR_TEXT_MUTED} />
        <TextInput
          style={styles.searchInput}
          value={query}
          onChangeText={setQuery}
          placeholder="Cari praktikum (mis. Basis Data, Sistem Operasi...)"
          placeholderTextColor="#94A3B8"
          returnKeyType="search"
        />
        {query ? (
          <TouchableOpacity onPress={() => setQuery('')} hitSlop={8}>
            <Ionicons name="close-circle" size={18} color="#94A3B8" />
          </TouchableOpacity>
        ) : null}
      </View>

      <View style={styles.filterRow}>
        {FILTERS.map((f) => {
          const active = filter === f.key;
          return (
            <TouchableOpacity
              key={f.key}
              style={[styles.filterPill, active && styles.filterPillActive]}
              onPress={() => setFilter(f.key)}
              activeOpacity={0.8}
            >
              <Text style={[styles.filterPillText, active && styles.filterPillTextActive]}>
                {f.label}
              </Text>
            </TouchableOpacity>
          );
        })}
      </View>

      <TouchableOpacity
        style={styles.addBtn}
        onPress={() => setFormOpen(true)}
        activeOpacity={0.85}
      >
        <Ionicons name="add-circle-outline" size={22} color="#FFFFFF" />
        <Text style={styles.addBtnText}>Tambah Praktikum</Text>
      </TouchableOpacity>

      <View style={styles.sectionRow}>
        <View style={styles.sectionTitleRow}>
          <Text style={styles.sectionTitle}>Daftar Praktikum ({filteredRows.length})</Text>
        </View>
        <TouchableOpacity style={styles.sortBtn} onPress={toggleSort} hitSlop={8}>
          <Text style={styles.sortText}>Urutkan: {SORT_LABEL[sortKey]}</Text>
          <Ionicons name="chevron-down" size={14} color={COLOR_MAROON} />
        </TouchableOpacity>
      </View>
    </View>
  );

  return (
    <View style={styles.screen}>
      <StatusBar style="light" />
      <AslabHeader variant="page" title="Praktikum" />
      <Text accessibilityRole="button" onPress={() => setRoomsOpen(true)}
        style={{ padding: 14, textAlign: 'center', fontWeight: '700' }}>Kelola Ruangan</Text>
      {roomsOpen && <RoomMasterModal onClose={() => setRoomsOpen(false)} />}

      <FlatList
        data={filteredRows}
        keyExtractor={(row) => `praktikum-${row.course.id}`}
        contentContainerStyle={styles.listContent}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        ListHeaderComponent={listHeader}
        ListEmptyComponent={
          <View style={styles.emptyBox}>
            <Ionicons name="flask-outline" size={44} color="#CBD5E1" />
            <Text style={styles.emptyTitle}>Tidak ada praktikum</Text>
            <Text style={styles.emptySub}>
              {query || filter !== 'all'
                ? 'Tidak ada praktikum yang cocok dengan pencarian atau filter.'
                : 'Belum ada praktikum. Tambahkan praktikum pertama Anda.'}
            </Text>
          </View>
        }
        renderItem={({ item: row }) => <PraktikumCard row={row} />}
      />

      <AslabCourseFormModal
        visible={formOpen}
        initialData={null}
        onClose={() => setFormOpen(false)}
        onSubmit={handleCreate}
      />
    </View>
  );
}

function PraktikumCard({ row }: { row: PraktikumRow }) {
  const status = STATUS_META[row.status];
  const stats: { icon: IconName; value: string; label: string }[] = [
    { icon: 'layers-outline', value: String(row.classCount), label: 'Kelas' },
    { icon: 'people-outline', value: String(row.praktikanCount), label: 'Praktikan' },
    { icon: 'school-outline', value: String(row.asprakCount), label: 'Asprak' },
    { icon: 'time-outline', value: row.graceLabel, label: 'Toleransi' },
    { icon: 'cash-outline', value: row.fineLabel, label: 'Denda' },
  ];

  return (
    <TouchableOpacity
      style={styles.card}
      activeOpacity={0.85}
      onPress={() =>
        router.push(`/(aslab)/praktikum/${encodeURIComponent(row.course.id)}` as Href)
      }
    >
      <View style={styles.cardBody}>
        <View style={styles.cardTop}>
          <View style={styles.courseIcon}>
            <Ionicons name={pickCourseIcon(row.course.name)} size={22} color={COLOR_MAROON} />
          </View>
          <View style={styles.cardTitleWrap}>
            <Text style={styles.courseName} numberOfLines={1}>
              {row.course.name}
            </Text>
            <View style={styles.metaRow}>
              <Ionicons name="calendar-outline" size={13} color={COLOR_TEXT_MUTED} />
              <Text style={styles.metaText} numberOfLines={1}>
                {row.isActive ? 'Aktif' : 'Belum aktif'} •{' '}
                {row.course.totalMeetings
                  ? `${row.course.totalMeetings} pertemuan`
                  : row.course.code}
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

        <View style={styles.statsRow}>
          {stats.map((stat, index) => (
            <View
              key={stat.label}
              style={[styles.statItem, index > 0 && styles.statItemDivider]}
            >
              <View style={styles.statValueRow}>
                <Ionicons name={stat.icon} size={13} color={COLOR_TEXT_MUTED} />
                <Text style={styles.statValue} numberOfLines={1} adjustsFontSizeToFit>
                  {stat.value}
                </Text>
              </View>
              <Text style={styles.statLabel} numberOfLines={1}>
                {stat.label}
              </Text>
            </View>
          ))}
        </View>
      </View>
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: COLOR_BG,
  },
  listContent: {
    paddingHorizontal: s(16),
    paddingTop: s(14),
    paddingBottom: s(24),
    // Jarak antar card praktikum
    gap: s(8),
  },
  listHeader: {
    gap: s(12),
    marginBottom: s(4),
  },
  searchBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: s(8),
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: COLOR_BORDER,
    borderRadius: s(14),
    paddingHorizontal: s(12),
    paddingVertical: s(4),
  },
  searchInput: {
    flex: 1,
    fontSize: s(13),
    color: COLOR_TEXT_DARK,
    paddingVertical: s(8),
  },
  filterRow: {
    flexDirection: 'row',
    gap: s(8),
  },
  filterPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: s(6),
    paddingVertical: s(8),
    paddingHorizontal: s(16),
    borderRadius: s(20),
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: COLOR_BORDER,
  },
  filterPillActive: {
    backgroundColor: COLOR_MAROON,
    borderColor: COLOR_MAROON,
  },
  filterPillText: {
    fontSize: s(12.5),
    fontWeight: '600',
    color: COLOR_TEXT_DARK,
  },
  filterPillTextActive: {
    color: '#FFFFFF',
    fontWeight: '700',
  },
  addBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: s(8),
    backgroundColor: COLOR_MAROON,
    borderRadius: s(14),
    paddingVertical: s(13),
    shadowColor: COLOR_MAROON,
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.2,
    shadowRadius: 8,
    elevation: 4,
  },
  addBtnText: {
    fontSize: s(15),
    fontWeight: '700',
    color: '#FFFFFF',
  },
  sectionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: s(4),
  },
  sectionTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: s(8),
  },
  sectionTitle: {
    fontSize: s(15),
    fontWeight: '800',
    color: COLOR_TEXT_DARK,
  },
  sortBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: s(4),
  },
  sortText: {
    fontSize: s(12),
    fontWeight: '600',
    color: COLOR_MAROON,
  },

  card: {
    flexDirection: 'row',
    backgroundColor: '#FFFFFF',
    borderRadius: s(16),
    borderWidth: 1,
    borderColor: COLOR_CARD_BORDER,
    overflow: 'hidden',
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.04,
    shadowRadius: 6,
    elevation: 1,
  },
  cardBody: {
    flex: 1,
    paddingTop: s(14),
    paddingHorizontal: s(14),
    paddingBottom: s(10),
  },
  cardTop: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: s(12),
  },
  courseIcon: {
    width: s(42),
    height: s(42),
    borderRadius: s(12),
    backgroundColor: COLOR_MAROON_SOFT,
    alignItems: 'center',
    justifyContent: 'center',
  },
  cardTitleWrap: {
    flex: 1,
    gap: s(3),
  },
  courseName: {
    fontSize: s(15.5),
    fontWeight: '800',
    color: COLOR_TEXT_DARK,
  },
  metaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: s(5),
  },
  metaText: {
    fontSize: s(12),
    color: COLOR_TEXT_MUTED,
    flexShrink: 1,
  },
  statusPill: {
    alignSelf: 'flex-start',
    paddingHorizontal: s(10),
    paddingVertical: s(4),
    borderRadius: s(10),
    maxWidth: s(130),
  },
  statusPillText: {
    fontSize: s(11),
    fontWeight: '700',
  },

  // Informasi tambahan: list sejajar dengan garis tipis (bukan card)
  statsRow: {
    flexDirection: 'row',
    marginTop: s(12),
    paddingTop: s(10),
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: COLOR_DIVIDER,
  },
  statItem: {
    flex: 1,
    paddingHorizontal: s(6),
    gap: s(2),
  },
  statItemDivider: {
    borderLeftWidth: StyleSheet.hairlineWidth,
    borderLeftColor: COLOR_DIVIDER,
  },
  statValueRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: s(4),
  },
  statValue: {
    flexShrink: 1,
    fontSize: s(12.5),
    fontWeight: '700',
    color: COLOR_TEXT_DARK,
  },
  statLabel: {
    fontSize: s(10.5),
    color: COLOR_TEXT_MUTED,
  },

  emptyBox: {
    alignItems: 'center',
    paddingVertical: s(40),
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
});
