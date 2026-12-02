import { Ionicons } from '@expo/vector-icons';
import { router, useLocalSearchParams, type Href } from 'expo-router';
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
import { AslabRoomFormModal } from '@/features/aslab/components/AslabRoomFormModal';
import type { RoomFormInput } from '@/features/aslab/types';
import type { RoomDoc } from '@/types';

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

type TabKey = 'daftar' | 'jadwal';
type IconName = keyof typeof Ionicons.glyphMap;

const TABS: { key: TabKey; label: string }[] = [
  { key: 'daftar', label: 'Daftar Lab' },
  { key: 'jadwal', label: 'Jadwal Lab' },
];

interface RoomRow {
  room: RoomDoc;
  classCount: number;
}

export default function AslabLaboratoriumScreen() {
  const { tab } = useLocalSearchParams<{ tab?: string }>();
  const { rooms, labs, createRoom } = useAslab();

  // Tab aktif disimpan di parameter URL (?tab=jadwal) agar bisa dibuka langsung dari halaman lain
  const activeTab: TabKey = tab === 'jadwal' ? 'jadwal' : 'daftar';
  const setActiveTab = (next: TabKey) => router.setParams({ tab: next });

  const [query, setQuery] = useState('');
  const [formOpen, setFormOpen] = useState(false);

  const activeRooms = useMemo(() => rooms.filter((room) => room.isActive), [rooms]);

  const rows = useMemo<RoomRow[]>(() => {
    const q = query.trim().toLowerCase();
    return activeRooms
      .filter((room) =>
        !q
          ? true
          : [room.name, room.building, room.address ?? ''].some((f) => f.toLowerCase().includes(q))
      )
      .map((room) => ({
        room,
        classCount: labs.filter((lab) => lab.roomId === room.id && lab.isActive !== false).length,
      }));
  }, [activeRooms, labs, query]);

  const goBack = () => {
    if (router.canGoBack()) router.back();
    else router.replace('/(aslab)' as Href);
  };

  const handleCreate = async (input: RoomFormInput) => {
    await createRoom(input);
  };

  const listHeader = (
    <View style={styles.listHeader}>
      <View style={styles.searchBox}>
        <Ionicons name="search-outline" size={18} color={COLOR_TEXT_MUTED} />
        <TextInput
          style={styles.searchInput}
          value={query}
          onChangeText={setQuery}
          placeholder="Cari laboratorium atau gedung..."
          placeholderTextColor="#94A3B8"
          returnKeyType="search"
        />
        {query ? (
          <TouchableOpacity onPress={() => setQuery('')} hitSlop={8}>
            <Ionicons name="close-circle" size={18} color="#94A3B8" />
          </TouchableOpacity>
        ) : null}
      </View>

      <TouchableOpacity style={styles.addBtn} onPress={() => setFormOpen(true)} activeOpacity={0.85}>
        <Ionicons name="add-circle-outline" size={20} color="#FFFFFF" />
        <Text style={styles.addBtnText}>Tambah Laboratorium</Text>
      </TouchableOpacity>

      <View style={styles.sectionTitleRow}>
        <Ionicons name="business-outline" size={18} color={COLOR_MAROON} />
        <Text style={styles.sectionTitle}>Daftar Laboratorium ({rows.length})</Text>
      </View>
    </View>
  );

  return (
    <View style={styles.screen}>
      <StatusBar style="light" />
      <AslabHeader variant="page" title="Laboratorium" onBack={goBack} />

      {/* Pilihan tab: Daftar Lab / Jadwal Lab */}
      <View style={styles.tabRow}>
        {TABS.map((item) => {
          const active = item.key === activeTab;
          return (
            <TouchableOpacity
              key={item.key}
              style={[styles.tabPill, active && styles.tabPillActive]}
              onPress={() => setActiveTab(item.key)}
              activeOpacity={0.8}
            >
              <Text style={[styles.tabText, active && styles.tabTextActive]}>{item.label}</Text>
            </TouchableOpacity>
          );
        })}
      </View>

      {activeTab === 'daftar' ? (
        <FlatList
          data={rows}
          keyExtractor={(row) => `room-${row.room.id}`}
          contentContainerStyle={styles.listContent}
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
          ListHeaderComponent={listHeader}
          ListEmptyComponent={
            <View style={styles.emptyBox}>
              <Ionicons name="business-outline" size={44} color="#CBD5E1" />
              <Text style={styles.emptyTitle}>
                {query ? 'Tidak ada laboratorium yang cocok' : 'Belum ada laboratorium'}
              </Text>
              <Text style={styles.emptySub}>
                {query
                  ? 'Coba kata kunci lain.'
                  : 'Tambahkan laboratorium pertama, mis. "Lab A", agar bisa dipilih saat menambah kelas.'}
              </Text>
            </View>
          }
          renderItem={({ item }) => <RoomCard row={item} />}
        />
      ) : (
        // Tab Jadwal Lab diisi pada Fase 4; sementara tersedia tautan ke jadwal lama.
        <View style={styles.placeholderBox}>
          <Ionicons name="calendar-outline" size={44} color="#CBD5E1" />
          <Text style={styles.emptyTitle}>Jadwal per laboratorium segera hadir</Text>
          <Text style={styles.emptySub}>
            Di sini nantinya tampil pemakaian setiap laboratorium per tanggal dari semua kelas di
            dalamnya.
          </Text>
          <TouchableOpacity
            style={styles.secondaryBtn}
            onPress={() => router.push('/(aslab)/jadwal' as Href)}
            activeOpacity={0.8}
          >
            <Text style={styles.secondaryBtnText}>Buka Jadwal Praktikum</Text>
          </TouchableOpacity>
        </View>
      )}

      <AslabRoomFormModal
        visible={formOpen}
        initialData={null}
        existingNames={activeRooms.map((room) => room.name)}
        onClose={() => setFormOpen(false)}
        onSubmit={handleCreate}
      />
    </View>
  );
}

function RoomCard({ row }: { row: RoomRow }) {
  const { room } = row;
  const place = [room.building, room.address].filter(Boolean).join(' · ');
  const stats: { icon: IconName; value: string; label: string }[] = [
    { icon: 'layers-outline', value: String(row.classCount), label: 'Kelas' },
    {
      icon: 'people-outline',
      value: room.capacity !== undefined ? String(room.capacity) : '-',
      label: 'Kapasitas',
    },
    { icon: 'radio-outline', value: `${room.radiusMeters} m`, label: 'Radius' },
  ];

  return (
    <TouchableOpacity
      style={styles.card}
      activeOpacity={0.85}
      onPress={() =>
        router.push(`/(aslab)/laboratorium/${encodeURIComponent(room.id)}` as Href)
      }
    >
      <View style={styles.cardTop}>
        <View style={styles.roomIcon}>
          <Ionicons name="business-outline" size={22} color={COLOR_MAROON} />
        </View>
        <View style={styles.cardTitleWrap}>
          <Text style={styles.roomName} numberOfLines={1}>
            {room.name}
          </Text>
          <Text style={styles.metaText} numberOfLines={1}>
            {place || '-'}
          </Text>
        </View>
        <Ionicons name="chevron-forward" size={18} color={COLOR_TEXT_DARK} />
      </View>

      {/* Informasi tambahan: list sejajar dengan garis tipis */}
      <View style={styles.statsRow}>
        {stats.map((stat, index) => (
          <View key={stat.label} style={[styles.statItem, index > 0 && styles.statItemDivider]}>
            <View style={styles.statValueRow}>
              <Ionicons name={stat.icon} size={13} color={COLOR_TEXT_MUTED} />
              <Text style={styles.statValue} numberOfLines={1}>
                {stat.value}
              </Text>
            </View>
            <Text style={styles.statLabel}>{stat.label}</Text>
          </View>
        ))}
      </View>
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  // Latar polos tanpa sekat agar header batik menyambung mulus ke konten
  screen: {
    flex: 1,
    backgroundColor: COLOR_BG,
  },
  tabRow: {
    flexDirection: 'row',
    gap: s(8),
    paddingHorizontal: s(16),
    paddingTop: s(14),
  },
  tabPill: {
    flex: 1,
    alignItems: 'center',
    paddingVertical: s(9),
    borderRadius: s(20),
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: COLOR_BORDER,
  },
  tabPillActive: {
    backgroundColor: COLOR_MAROON,
    borderColor: COLOR_MAROON,
  },
  tabText: {
    fontSize: s(13),
    fontWeight: '600',
    color: COLOR_TEXT_DARK,
  },
  tabTextActive: {
    color: '#FFFFFF',
    fontWeight: '700',
  },
  listContent: {
    paddingHorizontal: s(16),
    paddingTop: s(12),
    paddingBottom: s(24),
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
  addBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: s(8),
    backgroundColor: COLOR_MAROON,
    borderRadius: s(14),
    paddingVertical: s(12),
    shadowColor: COLOR_MAROON,
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.2,
    shadowRadius: 8,
    elevation: 4,
  },
  addBtnText: {
    fontSize: s(14),
    fontWeight: '700',
    color: '#FFFFFF',
  },
  sectionTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: s(8),
    marginTop: s(4),
  },
  sectionTitle: {
    fontSize: s(15),
    fontWeight: '800',
    color: COLOR_TEXT_DARK,
  },

  card: {
    backgroundColor: '#FFFFFF',
    borderRadius: s(16),
    borderWidth: 1,
    borderColor: COLOR_CARD_BORDER,
    paddingTop: s(14),
    paddingHorizontal: s(14),
    paddingBottom: s(10),
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.04,
    shadowRadius: 6,
    elevation: 1,
  },
  cardTop: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: s(12),
  },
  roomIcon: {
    width: s(42),
    height: s(42),
    borderRadius: s(12),
    backgroundColor: COLOR_MAROON_SOFT,
    alignItems: 'center',
    justifyContent: 'center',
  },
  cardTitleWrap: {
    flex: 1,
    gap: s(2),
  },
  roomName: {
    fontSize: s(15.5),
    fontWeight: '800',
    color: COLOR_TEXT_DARK,
  },
  metaText: {
    fontSize: s(12),
    color: COLOR_TEXT_MUTED,
  },
  statsRow: {
    flexDirection: 'row',
    marginTop: s(12),
    paddingTop: s(10),
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: COLOR_DIVIDER,
  },
  statItem: {
    flex: 1,
    paddingHorizontal: s(8),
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
    fontSize: s(13),
    fontWeight: '700',
    color: COLOR_TEXT_DARK,
  },
  statLabel: {
    fontSize: s(11),
    color: COLOR_TEXT_MUTED,
  },

  emptyBox: {
    alignItems: 'center',
    paddingVertical: s(40),
    paddingHorizontal: s(24),
    gap: s(6),
  },
  placeholderBox: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: s(32),
    gap: s(8),
  },
  emptyTitle: {
    fontSize: s(15),
    fontWeight: '700',
    color: COLOR_TEXT_DARK,
    textAlign: 'center',
  },
  emptySub: {
    fontSize: s(12.5),
    color: COLOR_TEXT_MUTED,
    textAlign: 'center',
  },
  secondaryBtn: {
    marginTop: s(8),
    paddingHorizontal: s(16),
    paddingVertical: s(10),
    borderRadius: s(12),
    borderWidth: 1,
    borderColor: COLOR_MAROON,
  },
  secondaryBtnText: {
    fontSize: s(13),
    fontWeight: '700',
    color: COLOR_MAROON,
  },
});
