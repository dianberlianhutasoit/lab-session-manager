import { Ionicons } from '@expo/vector-icons';
import React, { useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Dimensions,
  FlatList,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useAslab } from '@/features/aslab/aslab-context';
import type { LabDoc, LabMemberDoc } from '@/types';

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

interface AslabMemberSheetProps {
  visible: boolean;
  lab: LabDoc;
  /** Jarak tepi atas panel dari atas layar (panel berhenti tepat di bawah judul kelas). */
  topOffset: number;
  onClose: () => void;
}

/**
 * Panel "Kelola Anggota" yang muncul dari bawah: tab Praktikan/Asisten,
 * cari nama/NIM, pilih banyak pengguna, lalu tambahkan sekaligus.
 * Anggota aktif dapat dikeluarkan (soft delete) lewat tombol Keluarkan.
 */
export function AslabMemberSheet({ visible, lab, topOffset, onClose }: AslabMemberSheetProps) {
  return (
    // statusBarTranslucent: koordinat modal = koordinat layar, sehingga topOffset hasil
    // measureInWindow di halaman cocok dengan posisi panel (terutama di Android).
    <Modal
      visible={visible}
      transparent
      statusBarTranslucent
      animationType="slide"
      onRequestClose={onClose}
    >
      {visible ? <SheetContent lab={lab} topOffset={topOffset} onClose={onClose} /> : null}
    </Modal>
  );
}

function SheetContent({ lab, topOffset, onClose }: Omit<AslabMemberSheetProps, 'visible'>) {
  const insets = useSafeAreaInsets();
  const { labMembers, users, sessions, bulkAssignMembers, removeMember } = useAslab();

  const [activeTab, setActiveTab] = useState<MemberRole>('praktikan');
  const [query, setQuery] = useState('');
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set());
  const [busy, setBusy] = useState(false);
  const [removingId, setRemovingId] = useState<string | null>(null);

  const activeMemberIds = useMemo(
    () =>
      new Set(
        labMembers
          .filter((m) => m.labId === lab.id && m.isActive !== false && m.role === activeTab)
          .map((m) => m.userId)
      ),
    [labMembers, lab.id, activeTab]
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
    if (selectedIds.size === 0) return;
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

  /** Keluarkan anggota (soft delete) setelah konfirmasi; riwayat presensi dan denda tetap ada. */
  const confirmRemove = (item: CandidateRow) => {
    const scheduledDuty =
      activeTab === 'asprak'
        ? sessions.filter(
            (sess) =>
              sess.labId === lab.id &&
              sess.status === 'SCHEDULED' &&
              (sess.asprakId === item.id || sess.substituteAsprakId === item.id)
          ).length
        : 0;
    const warning =
      scheduledDuty > 0
        ? `\n\nPerhatian: ${item.name} masih menjadi asprak di ${scheduledDuty} sesi terjadwal. Sesi tersebut tidak dapat dibuka sampai asprak sesinya diganti.`
        : '';
    const message = `${item.name} akan dikeluarkan dari ${lab.name}. Riwayat presensi dan denda tetap tersimpan, dan anggota dapat ditambahkan kembali.${warning}`;
    const run = async () => {
      setRemovingId(item.id);
      try {
        await removeMember(lab.id, item.id);
      } catch (err) {
        notify('Gagal mengeluarkan anggota', err instanceof Error ? err.message : 'Coba lagi beberapa saat.');
      } finally {
        setRemovingId(null);
      }
    };
    if (Platform.OS === 'web') {
      if (window.confirm(`Keluarkan ${roleLabel}\n\n${message}`)) void run();
      return;
    }
    Alert.alert(`Keluarkan ${roleLabel}`, message, [
      { text: 'Batal', style: 'cancel' },
      { text: 'Keluarkan', style: 'destructive', onPress: () => void run() },
    ]);
  };

  return (
    <View style={styles.root}>
      {/* Area di atas panel (judul kelas tetap terlihat): ketuk untuk menutup */}
      <Pressable style={{ height: topOffset }} onPress={onClose} accessibilityLabel="Tutup panel" />

      <KeyboardAvoidingView
        style={styles.sheet}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <View style={styles.handle} />

        <View style={styles.sheetHeader}>
          <Text style={styles.sheetTitle}>Kelola Anggota</Text>
          <TouchableOpacity onPress={onClose} style={styles.closeBtn} hitSlop={8}>
            <Ionicons name="close" size={18} color={COLOR_TEXT_MUTED} />
          </TouchableOpacity>
        </View>

        <View style={styles.topSection}>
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
                  <Text style={styles.avatarText}>
                    {item.name.trim().charAt(0).toUpperCase() || '?'}
                  </Text>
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
                  <TouchableOpacity
                    style={styles.removeBtn}
                    onPress={() => confirmRemove(item)}
                    disabled={removingId !== null}
                    hitSlop={6}
                    accessibilityRole="button"
                    accessibilityLabel={`Keluarkan ${item.name}`}
                  >
                    {removingId === item.id ? (
                      <ActivityIndicator size="small" color="#B91C1C" />
                    ) : (
                      <>
                        <Ionicons name="person-remove-outline" size={13} color="#B91C1C" />
                        <Text style={styles.removeBtnText}>Keluarkan</Text>
                      </>
                    )}
                  </TouchableOpacity>
                ) : null}
              </TouchableOpacity>
            );
          }}
        />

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
      </KeyboardAvoidingView>
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
  },
  sheet: {
    flex: 1,
    backgroundColor: COLOR_BG,
    borderTopLeftRadius: s(24),
    borderTopRightRadius: s(24),
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: -4 },
    shadowOpacity: 0.12,
    shadowRadius: 12,
    elevation: 16,
    overflow: 'hidden',
  },
  handle: {
    alignSelf: 'center',
    width: s(40),
    height: s(4),
    borderRadius: s(2),
    backgroundColor: '#D9CDD0',
    marginTop: s(8),
  },
  sheetHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: s(16),
    paddingTop: s(8),
  },
  sheetTitle: {
    fontSize: s(16),
    fontWeight: '800',
    color: COLOR_TEXT_DARK,
  },
  closeBtn: {
    width: s(30),
    height: s(30),
    borderRadius: s(15),
    backgroundColor: '#F1F5F9',
    alignItems: 'center',
    justifyContent: 'center',
  },
  topSection: {
    paddingHorizontal: s(16),
    paddingTop: s(10),
    gap: s(10),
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
  // Anggota aktif: tombol keluarkan (merah lembut) menggantikan label "Sudah anggota"
  removeBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: s(4),
    minWidth: s(84),
    justifyContent: 'center',
    paddingHorizontal: s(9),
    paddingVertical: s(5),
    borderRadius: s(10),
    backgroundColor: '#FEF2F2',
    borderWidth: 1,
    borderColor: '#FECACA',
  },
  removeBtnText: {
    fontSize: s(11),
    fontWeight: '700',
    color: '#B91C1C',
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
    paddingVertical: s(32),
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
