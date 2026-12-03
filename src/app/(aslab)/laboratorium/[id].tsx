import { Ionicons } from '@expo/vector-icons';
import { router, useLocalSearchParams, type Href } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import React, { useMemo, useState } from 'react';
import {
  Alert,
  Dimensions,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';

import { AslabHeader } from '@/components/aslab/aslab-header';
import { useAslab } from '@/features/aslab/aslab-context';
import { AslabRoomFormModal } from '@/features/aslab/components/AslabRoomFormModal';
import type { RoomFormInput } from '@/features/aslab/types';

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

function notify(title: string, message: string) {
  if (Platform.OS === 'web') window.alert(`${title}\n\n${message}`);
  else Alert.alert(title, message);
}

export default function AslabLaboratoriumDetailScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { rooms, labs, courses, labMembers, updateRoom, deleteRoom } = useAslab();

  const [editOpen, setEditOpen] = useState(false);

  const room = useMemo(() => rooms.find((r) => r.id === id && r.isActive), [rooms, id]);

  // Kelas aktif yang ditempatkan di laboratorium ini
  const classes = useMemo(() => {
    const courseMap = new Map(courses.map((c) => [c.id, c]));
    return labs
      .filter((lab) => lab.roomId === id && lab.isActive !== false)
      .map((lab) => ({
        lab,
        courseName: courseMap.get(lab.courseId)?.name ?? 'Tanpa praktikum',
        praktikanCount: labMembers.filter(
          (m) => m.labId === lab.id && m.role === 'praktikan' && m.isActive !== false
        ).length,
      }))
      .sort((a, b) => a.lab.name.localeCompare(b.lab.name));
  }, [labs, courses, labMembers, id]);

  const goBack = () => {
    if (router.canGoBack()) router.back();
    else router.replace('/(aslab)/laboratorium' as Href);
  };

  if (!room) {
    return (
      <View style={styles.screen}>
        <StatusBar style="light" />
        <AslabHeader variant="page" title="Detail Laboratorium" onBack={goBack} />
        <View style={styles.notFound}>
          <Ionicons name="business-outline" size={44} color="#CBD5E1" />
          <Text style={styles.notFoundTitle}>Laboratorium tidak ditemukan</Text>
          <Text style={styles.notFoundSub}>Laboratorium ini mungkin sudah dihapus.</Text>
        </View>
      </View>
    );
  }

  // Informasi lab: list per baris tanpa ikon, dipisah garis tipis
  const infoRows: { label: string; value: string }[] = [
    { label: 'Gedung', value: room.building || '-' },
    { label: 'Lantai / Ruang', value: room.address || '-' },
    {
      label: 'Koordinat',
      value: `${room.latitude.toFixed(6)}, ${room.longitude.toFixed(6)}`,
    },
    { label: 'Radius Presensi', value: `${room.radiusMeters} meter` },
    {
      label: 'Kapasitas Kursi',
      value: room.capacity !== undefined ? `${room.capacity} kursi` : '-',
    },
  ];

  const handleUpdate = async (input: RoomFormInput) => {
    await updateRoom(room.id, input);
  };

  const confirmDelete = () => {
    if (classes.length > 0) {
      notify(
        'Laboratorium masih dipakai',
        `Ada ${classes.length} kelas di laboratorium ini. Pindahkan atau hapus kelas tersebut terlebih dahulu.`
      );
      return;
    }
    const message = `Laboratorium "${room.name}" akan dihapus dan tidak bisa dipilih lagi saat menambah kelas.`;
    const run = async () => {
      try {
        await deleteRoom(room.id);
        goBack();
      } catch (err) {
        notify(
          'Gagal menghapus laboratorium',
          err instanceof Error ? err.message : 'Coba lagi beberapa saat.'
        );
      }
    };
    if (Platform.OS === 'web') {
      if (window.confirm(`Hapus Laboratorium\n\n${message}`)) void run();
      return;
    }
    Alert.alert('Hapus Laboratorium', message, [
      { text: 'Batal', style: 'cancel' },
      { text: 'Hapus', style: 'destructive', onPress: () => void run() },
    ]);
  };

  return (
    <View style={styles.screen}>
      <StatusBar style="light" />
      <AslabHeader variant="page" title="Detail Laboratorium" onBack={goBack} />

      <ScrollView
        style={styles.scroll}
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
      >
        {/* ================= IDENTITAS LAB ================= */}
        <View style={styles.card}>
          <View style={styles.heroRow}>
            <View style={styles.heroIcon}>
              <Ionicons name="business-outline" size={28} color={COLOR_MAROON} />
            </View>
            <View style={styles.heroText}>
              <Text style={styles.heroCaption}>Laboratorium</Text>
              <Text style={styles.heroTitle} numberOfLines={2}>
                {room.name}
              </Text>
            </View>
          </View>

          <View style={styles.infoList}>
            {infoRows.map((row, idx) => (
              <View key={row.label} style={[styles.infoRow, idx > 0 && styles.rowDivider]}>
                <Text style={styles.infoLabel}>{row.label}</Text>
                <Text style={styles.infoValue} numberOfLines={1}>
                  {row.value}
                </Text>
              </View>
            ))}
          </View>
        </View>

        {/* ================= AKSI ================= */}
        <View style={styles.actionRow}>
          <TouchableOpacity
            style={styles.actionBtn}
            onPress={() => setEditOpen(true)}
            activeOpacity={0.85}
          >
            <Ionicons name="create-outline" size={18} color="#FFFFFF" />
            <Text style={styles.actionText}>Edit Laboratorium</Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={[styles.actionBtn, styles.deleteBtn]}
            onPress={confirmDelete}
            activeOpacity={0.85}
          >
            <Ionicons name="trash-outline" size={18} color="#B91C1C" />
            <Text style={[styles.actionText, styles.deleteText]}>Hapus</Text>
          </TouchableOpacity>
        </View>

        {/* ================= KELAS DI LAB INI ================= */}
        <View style={styles.sectionTitleRow}>
          <Ionicons name="layers-outline" size={18} color={COLOR_MAROON} />
          <Text style={styles.sectionTitle}>Kelas di Lab Ini ({classes.length})</Text>
        </View>

        <View style={styles.listCard}>
          {classes.length === 0 ? (
            <Text style={styles.emptyText}>
              Belum ada kelas di laboratorium ini. Kelas ditempatkan di sini saat menambah kelas pada
              halaman Detail Praktikum.
            </Text>
          ) : (
            classes.map((item, idx) => (
              <TouchableOpacity
                key={item.lab.id}
                style={[styles.classRow, idx > 0 && styles.rowDivider]}
                onPress={() =>
                  router.push(`/(aslab)/kelas/${encodeURIComponent(item.lab.id)}` as Href)
                }
                activeOpacity={0.7}
              >
                <View style={styles.classText}>
                  <Text style={styles.className} numberOfLines={1}>
                    {item.lab.name}
                  </Text>
                  <Text style={styles.classSub} numberOfLines={1}>
                    {item.courseName} · {item.praktikanCount} praktikan
                  </Text>
                </View>
                <Ionicons name="chevron-forward" size={16} color={COLOR_TEXT_MUTED} />
              </TouchableOpacity>
            ))
          )}
        </View>
      </ScrollView>

      <AslabRoomFormModal
        visible={editOpen}
        initialData={room}
        existingNames={rooms
          .filter((r) => r.isActive && r.id !== room.id)
          .map((r) => r.name)}
        onClose={() => setEditOpen(false)}
        onSubmit={handleUpdate}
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
  heroRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: s(14),
  },
  heroIcon: {
    width: s(56),
    height: s(56),
    borderRadius: s(16),
    backgroundColor: COLOR_MAROON_SOFT,
    alignItems: 'center',
    justifyContent: 'center',
  },
  heroText: {
    flex: 1,
    gap: s(2),
  },
  heroCaption: {
    fontSize: s(12),
    fontWeight: '600',
    color: COLOR_MAROON,
  },
  heroTitle: {
    fontSize: s(19),
    fontWeight: '800',
    color: COLOR_TEXT_DARK,
  },
  infoList: {
    marginTop: s(14),
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: COLOR_DIVIDER,
  },
  infoRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: s(12),
    paddingVertical: s(11),
  },
  infoLabel: {
    fontSize: s(13),
    color: COLOR_TEXT_MUTED,
  },
  infoValue: {
    flexShrink: 1,
    fontSize: s(13.5),
    fontWeight: '700',
    color: COLOR_TEXT_DARK,
    textAlign: 'right',
  },
  rowDivider: {
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: COLOR_DIVIDER,
  },

  /* Tombol aksi ringkas */
  actionRow: {
    flexDirection: 'row',
    gap: s(10),
  },
  actionBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: s(6),
    paddingVertical: s(10),
    borderRadius: s(12),
    backgroundColor: COLOR_MAROON,
  },
  actionText: {
    fontSize: s(13),
    fontWeight: '700',
    color: '#FFFFFF',
  },
  deleteBtn: {
    flex: 0,
    paddingHorizontal: s(18),
    backgroundColor: '#FEF2F2',
    borderWidth: 1,
    borderColor: '#FECACA',
  },
  deleteText: {
    color: '#B91C1C',
  },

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
  listCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: s(16),
    borderWidth: 1,
    borderColor: COLOR_CARD_BORDER,
    paddingHorizontal: s(14),
  },
  classRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: s(10),
    paddingVertical: s(11),
  },
  classText: {
    flex: 1,
  },
  className: {
    fontSize: s(13.5),
    fontWeight: '700',
    color: COLOR_TEXT_DARK,
  },
  classSub: {
    fontSize: s(12),
    color: COLOR_TEXT_MUTED,
    marginTop: s(1),
  },
  emptyText: {
    fontSize: s(12.5),
    color: COLOR_TEXT_MUTED,
    textAlign: 'center',
    paddingVertical: s(16),
  },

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
