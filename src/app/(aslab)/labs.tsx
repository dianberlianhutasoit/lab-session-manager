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
import { useSessionContext } from '@/context/session-context';
import { useAslab } from '@/features/aslab/aslab-context';
import { AslabLabFormModal } from '@/features/aslab/components/AslabLabFormModal';
import type { AslabLabFormInput } from '@/features/aslab/types';
import type { Lab } from '@/types';

const { width: SCREEN_WIDTH } = Dimensions.get('window');
const SCALE = Math.min(Math.max(SCREEN_WIDTH / 402, 0.85), 1.25);
const s = (val: number) => Math.round(val * SCALE);

// Token warna mengikuti halaman aslab lain (gaya asprak)
const COLOR_BG = '#FBF9F9';
const COLOR_MAROON = '#64102A';
const COLOR_TEXT_DARK = '#1E293B';
const COLOR_TEXT_MUTED = '#64748B';
const COLOR_BORDER = '#E2E8F0';
const COLOR_CARD_BORDER = '#F1E9E9';

type StatusFilter = 'all' | 'active' | 'inactive';

const STATUS_FILTERS: { key: StatusFilter; label: string }[] = [
  { key: 'all', label: 'Semua' },
  { key: 'active', label: 'Aktif' },
  { key: 'inactive', label: 'Tidak Aktif' },
];

function formatLabLocation(lab: Lab): string {
  const building = lab.location?.name || lab.building;
  const parts = [building, lab.code].filter(Boolean);
  return parts.length > 0 ? parts.join(' – ') : '-';
}

export default function AslabLabsScreen() {
  // Daftar lab & anggota: sumber yang sama dengan Detail Laboratorium (session-context)
  const { labs, labMembers } = useSessionContext();
  // Mata kuliah & pembuatan lab: data/aksi milik aslab
  const { courses, createLab } = useAslab();

  const [query, setQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const [formOpen, setFormOpen] = useState(false);

  const courseMap = useMemo(() => new Map(courses.map((c) => [c.id, c])), [courses]);

  const memberCountByLab = useMemo(() => {
    const map = new Map<string, number>();
    for (const m of labMembers) {
      if (m.isActive === false) continue;
      map.set(m.labId, (map.get(m.labId) ?? 0) + 1);
    }
    return map;
  }, [labMembers]);

  const filteredLabs = useMemo(() => {
    const q = query.trim().toLowerCase();
    return labs
      .filter((lab) => {
        const isActive = lab.isActive !== false;
        if (statusFilter === 'active' && !isActive) return false;
        if (statusFilter === 'inactive' && isActive) return false;
        if (!q) return true;
        const courseName = lab.courseId ? courseMap.get(lab.courseId)?.name ?? '' : '';
        return [lab.name, courseName, lab.building, lab.location?.name, lab.code]
          .filter(Boolean)
          .some((field) => (field as string).toLowerCase().includes(q));
      })
      .sort((a, b) => a.name.localeCompare(b.name));
  }, [labs, query, statusFilter, courseMap]);

  const handleCreateLab = async (input: AslabLabFormInput) => {
    await createLab(input);
  };

  return (
    <View style={styles.screen}>
      <StatusBar style="light" />
      <AslabHeader variant="page" title="Laboratorium" />

      {/* ================= PENCARIAN & FILTER ================= */}
      <View style={styles.topSection}>
        <View style={styles.searchBox}>
          <Ionicons name="search-outline" size={18} color={COLOR_TEXT_MUTED} />
          <TextInput
            style={styles.searchInput}
            value={query}
            onChangeText={setQuery}
            placeholder="Cari laboratorium, mata kuliah, atau gedung..."
            placeholderTextColor="#94A3B8"
            returnKeyType="search"
          />
          {query ? (
            <TouchableOpacity onPress={() => setQuery('')} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}>
              <Ionicons name="close-circle" size={18} color="#94A3B8" />
            </TouchableOpacity>
          ) : null}
        </View>

        <View style={styles.filterRow}>
          {STATUS_FILTERS.map((f) => {
            const active = statusFilter === f.key;
            return (
              <TouchableOpacity
                key={f.key}
                style={[styles.filterPill, active && styles.filterPillActive]}
                onPress={() => setStatusFilter(f.key)}
                activeOpacity={0.8}
              >
                <Text style={[styles.filterPillText, active && styles.filterPillTextActive]}>
                  {f.label}
                </Text>
              </TouchableOpacity>
            );
          })}
        </View>
      </View>

      {/* ================= DAFTAR LABORATORIUM ================= */}
      <FlatList
        data={filteredLabs}
        keyExtractor={(lab) => `aslab-lab-${lab.id}`}
        contentContainerStyle={styles.listContent}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        ListEmptyComponent={
          <View style={styles.emptyBox}>
            <Ionicons name="flask-outline" size={44} color="#CBD5E1" />
            <Text style={styles.emptyTitle}>Tidak ada laboratorium</Text>
            <Text style={styles.emptySub}>
              {query || statusFilter !== 'all'
                ? 'Tidak ada laboratorium yang cocok dengan pencarian atau filter.'
                : 'Belum ada laboratorium. Tambahkan laboratorium pertama Anda.'}
            </Text>
          </View>
        }
        renderItem={({ item: lab }) => {
          const isActive = lab.isActive !== false;
          const courseName = lab.courseId ? courseMap.get(lab.courseId)?.name : undefined;
          return (
            <TouchableOpacity
              style={styles.labCard}
              onPress={() => router.push(`/(aslab)/lab/${encodeURIComponent(lab.id)}` as Href)}
              activeOpacity={0.8}
            >
              <View style={styles.labIcon}>
                <Ionicons name="flask-outline" size={22} color={COLOR_MAROON} />
              </View>

              <View style={styles.labInfo}>
                <Text style={styles.labName} numberOfLines={1}>
                  {lab.name}
                </Text>
                <Text style={styles.labCourse} numberOfLines={1}>
                  {courseName ?? 'Tanpa Mata Kuliah'}
                </Text>
                <View style={styles.metaRow}>
                  <Ionicons name="location-outline" size={14} color={COLOR_TEXT_MUTED} />
                  <Text style={styles.metaText} numberOfLines={1}>
                    {formatLabLocation(lab)}
                  </Text>
                </View>
                <View style={styles.bottomRow}>
                  <View style={styles.metaRow}>
                    <Ionicons name="person-outline" size={14} color={COLOR_TEXT_DARK} />
                    <Text style={styles.memberText}>{memberCountByLab.get(lab.id) ?? 0} Anggota</Text>
                  </View>
                  <View style={[styles.statusPill, !isActive && styles.statusPillInactive]}>
                    <Text style={[styles.statusPillText, !isActive && styles.statusPillTextInactive]}>
                      {isActive ? 'Aktif' : 'Tidak Aktif'}
                    </Text>
                  </View>
                </View>
              </View>

              <Ionicons name="chevron-forward" size={18} color={COLOR_TEXT_DARK} style={styles.chevron} />
            </TouchableOpacity>
          );
        }}
      />

      {/* ================= TOMBOL TAMBAH LABORATORIUM ================= */}
      <View style={[styles.footer, { paddingBottom: s(12) }]}>
        <TouchableOpacity style={styles.addBtn} onPress={() => setFormOpen(true)} activeOpacity={0.85}>
          <Ionicons name="add" size={22} color="#FFFFFF" />
          <Text style={styles.addBtnText}>Tambah Laboratorium</Text>
        </TouchableOpacity>
      </View>

      <AslabLabFormModal
        visible={formOpen}
        initialData={null}
        courses={courses}
        onClose={() => setFormOpen(false)}
        onSubmit={handleCreateLab}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: COLOR_BG,
  },
  topSection: {
    paddingHorizontal: s(16),
    paddingTop: s(14),
    gap: s(12),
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
    paddingVertical: s(8),
    paddingHorizontal: s(18),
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

  listContent: {
    paddingHorizontal: s(16),
    paddingTop: s(14),
    paddingBottom: s(16),
    gap: s(12),
  },
  labCard: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#FFFFFF',
    borderRadius: s(16),
    borderWidth: 1,
    borderColor: COLOR_CARD_BORDER,
    padding: s(14),
    gap: s(12),
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.05,
    shadowRadius: 6,
    elevation: 2,
  },
  labIcon: {
    alignSelf: 'flex-start',
    width: s(42),
    height: s(42),
    borderRadius: s(21),
    backgroundColor: '#FDF2F4',
    alignItems: 'center',
    justifyContent: 'center',
  },
  labInfo: {
    flex: 1,
    gap: s(3),
  },
  labName: {
    fontSize: s(15),
    fontWeight: '800',
    color: COLOR_TEXT_DARK,
  },
  labCourse: {
    fontSize: s(12.5),
    color: COLOR_TEXT_MUTED,
  },
  metaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: s(5),
    flexShrink: 1,
  },
  metaText: {
    fontSize: s(12),
    color: COLOR_TEXT_MUTED,
    flexShrink: 1,
  },
  bottomRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: s(2),
  },
  memberText: {
    fontSize: s(12),
    fontWeight: '600',
    color: COLOR_TEXT_DARK,
  },
  statusPill: {
    paddingHorizontal: s(10),
    paddingVertical: s(3),
    borderRadius: s(10),
    backgroundColor: '#DCFCE7',
  },
  statusPillInactive: {
    backgroundColor: '#F1F5F9',
  },
  statusPillText: {
    fontSize: s(11),
    fontWeight: '700',
    color: '#15803D',
  },
  statusPillTextInactive: {
    color: '#475569',
  },
  chevron: {
    marginLeft: s(2),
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

  footer: {
    paddingHorizontal: s(16),
    paddingTop: s(6),
    backgroundColor: COLOR_BG,
  },
  addBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: s(8),
    backgroundColor: COLOR_MAROON,
    borderRadius: s(16),
    paddingVertical: s(14),
    shadowColor: COLOR_MAROON,
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.25,
    shadowRadius: 10,
    elevation: 5,
  },
  addBtnText: {
    fontSize: s(15),
    fontWeight: '700',
    color: '#FFFFFF',
  },
});
