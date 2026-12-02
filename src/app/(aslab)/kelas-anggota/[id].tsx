import { Ionicons } from '@expo/vector-icons';
import { router, useLocalSearchParams, type Href } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import React, { useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Dimensions,
  FlatList,
  Platform,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { AslabHeader } from '@/components/aslab/aslab-header';
import { useAslab } from '@/features/aslab/aslab-context';
import type { LabMemberDoc } from '@/types';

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

type MemberRole = LabMemberDoc['role'];

const TABS: { key: MemberRole; label: string }[] = [
  { key: 'praktikan', label: 'Praktikan' },
  { key: 'asprak', label: 'Asisten' },
];

interface CandidateRow {
  id: string;
  name: string;
  nim?: string;
  isMember: boolean;
}

function notify(title: string, message: string) {
  if (Platform.OS === 'web') window.alert(`${title}\n\n${message}`);
  else Alert.alert(title, message);
}

export default function AslabKelolaAnggotaScreen() {
  const insets = useSafeAreaInsets();
  const { id } = useLocalSearchParams<{ id: string }>();
  const { labs, labMembers, users, bulkAssignMembers } = useAslab();

  const [activeTab, setActiveTab] = useState<MemberRole>('praktikan');
  const [query, setQuery] = useState('');
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set());
  const [busy, setBusy] = useState(false);

  const lab = useMemo(() => labs.find((l) => l.id === id), [labs, id]);

  const activeMemberIds = useMemo(
    () =>
      new Set(
        labMembers
          .filter((m) => m.labId === id && m.isActive !== false && m.role === activeTab)
          .map((m) => m.userId)
      ),
    [labMembers, id, activeTab]
  );

  // Kandidat sesuai tab. Role harus sama persis dengan role anggota (aturan Firestore).
  const candidates = useMemo<CandidateRow[]>(() => {
    const q = query.trim().toLowerCase();
    return users
      .filter((u) => u.role === activeTab)
      .filter((u) => {
        if (!q) return true;
        // Pencarian hanya berdasarkan nama atau NIM
        return u.name.toLowerCase().includes(q) || (u.nim ?? '').toLowerCase().includes(q);
      })
      .map((u) => ({ id: u.id, name: u.name, nim: u.nim, isMember: activeMemberIds.has(u.id) }))
      // Yang belum menjadi anggota tampil lebih dulu
      .sort((a, b) => Number(a.isMember) - Number(b.isMember) || a.name.localeCompare(b.name));
  }, [users, activeTab, query, activeMemberIds]);

  const roleLabel = activeTab === 'praktikan' ? 'Praktikan' : 'Asisten';
  const selectableCount = candidates.filter((c) => !c.isMember).length;

  const goBack = () => {
    if (router.canGoBack()) router.back();
    else router.replace(`/(aslab)/kelas/${encodeURIComponent(id ?? '')}` as Href);
  };

  const switchTab = (tab: MemberRole) => {
    if (tab === activeTab) return;
    setActiveTab(tab);
    setSelectedIds(new Set()); // pilihan tidak dibawa ke tab lain
    setQuery('');
  };

  const toggle = (userId: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(userId)) next.delete(userId);
      else next.add(userId);
      return next;
    });
  };

  const handleSubmit = async () => {
    if (!lab || selectedIds.size === 0) return;
    setBusy(true);
    try {
      const count = selectedIds.size;
      await bulkAssignMembers(lab.id, activeTab, Array.from(selectedIds));
      setSelectedIds(new Set());
      notify('Berhasil', `${count} ${roleLabel.toLowerCase()} ditambahkan ke ${lab.name}.`);
    } catch (err) {
      notify(
        'Gagal menambahkan anggota',
        err instanceof Error ? err.message : 'Coba lagi beberapa saat.'
      );
    } finally {
      setBusy(false);
    }
  };

  if (!lab) {
    return (
      <View style={styles.screen}>
        <StatusBar style="light" />
        <AslabHeader variant="page" title="Kelola Anggota" onBack={goBack} />
        <View style={styles.emptyBox}>
          <Ionicons name="layers-outline" size={44} color="#CBD5E1" />
          <Text style={styles.emptyTitle}>Kelas tidak ditemukan</Text>
        </View>
      </View>
    );
  }

  return (
    <View style={styles.screen}>
      <StatusBar style="light" />
      <AslabHeader variant="page" title="Kelola Anggota" onBack={goBack} />

      <View style={styles.topSection}>
        <Text style={styles.classCaption} numberOfLines={1}>
          {lab.name}
        </Text>

        {/* Pilihan halaman: Praktikan / Asisten */}
        <View style={styles.tabRow}>
          {TABS.map((tab) => {
            const active = tab.key === activeTab;
            return (
              <TouchableOpacity
                key={tab.key}
                style={[styles.tabPill, active && styles.tabPillActive]}
                onPress={() => switchTab(tab.key)}
                activeOpacity={0.8}
              >
                <Text style={[styles.tabText, active && styles.tabTextActive]}>{tab.label}</Text>
              </TouchableOpacity>
            );
          })}
        </View>

        <View style={styles.searchBox}>
          <Ionicons name="search-outline" size={18} color={COLOR_TEXT_MUTED} />
          <TextInput
            style={styles.searchInput}
            value={query}
            onChangeText={setQuery}
            placeholder={`Cari nama atau NIM ${roleLabel.toLowerCase()}...`}
            placeholderTextColor="#94A3B8"
            autoCorrect={false}
            returnKeyType="search"
          />
          {query ? (
            <TouchableOpacity onPress={() => setQuery('')} hitSlop={8}>
              <Ionicons name="close-circle" size={18} color="#94A3B8" />
            </TouchableOpacity>
          ) : null}
        </View>

        <View style={styles.selectionRow}>
          <Text style={styles.selectionText}>
            {selectedIds.size > 0
              ? `${selectedIds.size} dipilih`
              : `${selectableCount} ${roleLabel.toLowerCase()} dapat ditambahkan`}
          </Text>
          {selectedIds.size > 0 ? (
            <TouchableOpacity onPress={() => setSelectedIds(new Set())} hitSlop={8}>
              <Text style={styles.selectionAction}>Batalkan pilihan</Text>
            </TouchableOpacity>
          ) : null}
        </View>
      </View>

      <FlatList
        data={candidates}
        keyExtractor={(item) => item.id}
        style={styles.list}
        contentContainerStyle={styles.listContent}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
        ListEmptyComponent={
          <View style={styles.emptyBox}>
            <Ionicons name="people-outline" size={40} color="#CBD5E1" />
            <Text style={styles.emptyTitle}>
              {query ? 'Tidak ada yang cocok' : `Belum ada akun ${roleLabel.toLowerCase()}`}
            </Text>
          </View>
        }
        renderItem={({ item, index }) => {
          const checked = selectedIds.has(item.id);
          const isFirst = index === 0;
          const isLast = index === candidates.length - 1;
          return (
            <TouchableOpacity
              style={[
                styles.row,
                isFirst && styles.rowFirst,
                isLast && styles.rowLast,
                !isFirst && styles.rowDivider,
              ]}
              onPress={() => toggle(item.id)}
              disabled={item.isMember}
              activeOpacity={0.7}
            >
              <View
                style={[
                  styles.checkbox,
                  checked && styles.checkboxChecked,
                  item.isMember && styles.checkboxDisabled,
                ]}
              >
                {checked || item.isMember ? (
                  <Ionicons name="checkmark" size={14} color="#FFFFFF" />
                ) : null}
              </View>
              <View style={styles.avatar}>
                <Text style={styles.avatarText}>{item.name.trim().charAt(0).toUpperCase() || '?'}</Text>
              </View>
              <View style={styles.rowText}>
                <Text style={styles.rowName} numberOfLines={1}>
                  {item.name}
                </Text>
                <Text style={styles.rowSub} numberOfLines={1}>
                  {item.nim || 'NIM belum diisi'}
                </Text>
              </View>
              {item.isMember ? (
                <View style={styles.memberBadge}>
                  <Text style={styles.memberBadgeText}>Sudah anggota</Text>
                </View>
              ) : null}
            </TouchableOpacity>
          );
        }}
      />

      {/* Tombol simpan tetap di bawah */}
      <View style={[styles.footer, { paddingBottom: Math.max(insets.bottom, s(12)) }]}>
        <TouchableOpacity
          style={[styles.submitBtn, (selectedIds.size === 0 || busy) && styles.submitBtnDisabled]}
          onPress={() => void handleSubmit()}
          disabled={selectedIds.size === 0 || busy}
          activeOpacity={0.85}
        >
          {busy ? (
            <ActivityIndicator size="small" color="#FFFFFF" />
          ) : (
            <>
              <Ionicons name="person-add-outline" size={18} color="#FFFFFF" />
              <Text style={styles.submitText}>
                {selectedIds.size > 0
                  ? `Tambahkan ${selectedIds.size} ${roleLabel}`
                  : `Pilih ${roleLabel.toLowerCase()} untuk ditambahkan`}
              </Text>
            </>
          )}
        </TouchableOpacity>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  // Latar polos tanpa sekat agar header batik menyambung mulus ke konten
  screen: {
    flex: 1,
    backgroundColor: COLOR_BG,
  },
  topSection: {
    paddingHorizontal: s(16),
    paddingTop: s(14),
    gap: s(10),
  },
  classCaption: {
    fontSize: s(13),
    fontWeight: '700',
    color: COLOR_MAROON,
  },
  tabRow: {
    flexDirection: 'row',
    gap: s(8),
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
  selectionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  selectionText: {
    fontSize: s(12),
    color: COLOR_TEXT_MUTED,
  },
  selectionAction: {
    fontSize: s(12),
    fontWeight: '600',
    color: COLOR_MAROON,
  },

  list: {
    flex: 1,
  },
  listContent: {
    paddingHorizontal: s(16),
    paddingTop: s(8),
    paddingBottom: s(16),
  },
  // Satu kesatuan list (bukan card per orang), dipisah garis tipis
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: s(12),
    paddingHorizontal: s(14),
    paddingVertical: s(10),
    backgroundColor: '#FFFFFF',
    borderLeftWidth: 1,
    borderRightWidth: 1,
    borderColor: COLOR_CARD_BORDER,
  },
  rowFirst: {
    borderTopWidth: 1,
    borderTopLeftRadius: s(16),
    borderTopRightRadius: s(16),
  },
  rowLast: {
    borderBottomWidth: 1,
    borderBottomLeftRadius: s(16),
    borderBottomRightRadius: s(16),
  },
  rowDivider: {
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: COLOR_DIVIDER,
  },
  checkbox: {
    width: s(20),
    height: s(20),
    borderRadius: s(6),
    borderWidth: 1.5,
    borderColor: '#CBD5E1',
    alignItems: 'center',
    justifyContent: 'center',
  },
  checkboxChecked: {
    backgroundColor: COLOR_MAROON,
    borderColor: COLOR_MAROON,
  },
  checkboxDisabled: {
    backgroundColor: '#CBD5E1',
    borderColor: '#CBD5E1',
  },
  avatar: {
    width: s(36),
    height: s(36),
    borderRadius: s(18),
    backgroundColor: COLOR_MAROON_SOFT,
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarText: {
    fontSize: s(14),
    fontWeight: '700',
    color: COLOR_MAROON,
  },
  rowText: {
    flex: 1,
  },
  rowName: {
    fontSize: s(13.5),
    fontWeight: '700',
    color: COLOR_TEXT_DARK,
  },
  rowSub: {
    fontSize: s(12),
    color: COLOR_TEXT_MUTED,
    marginTop: s(1),
  },
  memberBadge: {
    paddingHorizontal: s(8),
    paddingVertical: s(3),
    borderRadius: s(10),
    backgroundColor: '#F1F5F9',
  },
  memberBadgeText: {
    fontSize: s(10.5),
    fontWeight: '700',
    color: COLOR_TEXT_MUTED,
  },

  footer: {
    paddingHorizontal: s(16),
    paddingTop: s(10),
    backgroundColor: COLOR_BG,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: COLOR_DIVIDER,
  },
  submitBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: s(8),
    backgroundColor: COLOR_MAROON,
    borderRadius: s(14),
    paddingVertical: s(13),
  },
  submitBtnDisabled: {
    opacity: 0.5,
  },
  submitText: {
    fontSize: s(14),
    fontWeight: '700',
    color: '#FFFFFF',
  },

  emptyBox: {
    alignItems: 'center',
    paddingVertical: s(40),
    paddingHorizontal: s(24),
    gap: s(6),
  },
  emptyTitle: {
    fontSize: s(14),
    fontWeight: '700',
    color: COLOR_TEXT_DARK,
    textAlign: 'center',
  },
});
