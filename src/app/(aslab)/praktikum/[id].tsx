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
import { AslabCourseFormModal } from '@/features/aslab/components/AslabCourseFormModal';
import {
  AslabSessionFormModal,
  type ClassFormValues,
  type ClassOption,
} from '@/features/aslab/components/AslabSessionFormModal';
import { buildRoomOptions, getLabPlace, toRoomOption } from '@/features/aslab/lab-place';
import type { CourseFormInput } from '@/features/aslab/types';
import type { LabDoc } from '@/types';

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

interface ClassRow {
  lab: LabDoc;
  building: string;
  labName: string;
  praktikanCount: number;
  asprakCount: number;
  status: ClassStatus;
}

function formatRupiah(value: number): string {
  return `Rp${Math.round(value)
    .toString()
    .replace(/\B(?=(\d{3})+(?!\d))/g, '.')}`;
}

function notify(title: string, message: string) {
  if (Platform.OS === 'web') window.alert(`${title}\n\n${message}`);
  else Alert.alert(title, message);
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
  const {
    courses,
    rooms,
    labs,
    labMembers,
    sessions,
    createLab,
    deleteLab,
    updateCourse,
    deleteCourse,
  } = useAslab();

  const [addClassOpen, setAddClassOpen] = useState(false);
  const [editOpen, setEditOpen] = useState(false);

  const course = useMemo(() => courses.find((c) => c.id === id), [courses, id]);
  const roomsById = useMemo(() => new Map(rooms.map((room) => [room.id, room])), [rooms]);

  const classRows = useMemo<ClassRow[]>(() => {
    const activeMembers = labMembers.filter((m) => m.isActive !== false);
    return labs
      // Kelas yang dihapus ditandai isActive: false (riwayat sesi & presensi tetap tersimpan)
      .filter((lab) => lab.courseId === id && lab.isActive !== false)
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
          ...getLabPlace(lab, roomsById),
          praktikanCount,
          asprakCount,
          status,
        };
      });
  }, [labs, labMembers, id, roomsById]);

  const totals = useMemo(() => {
    const classIds = new Set(classRows.map((r) => r.lab.id));
    const members = labMembers.filter((m) => m.isActive !== false && classIds.has(m.labId));
    return {
      praktikan: new Set(members.filter((m) => m.role === 'praktikan').map((m) => m.userId)).size,
      asprak: new Set(members.filter((m) => m.role === 'asprak').map((m) => m.userId)).size,
    };
  }, [classRows, labMembers]);

  // Laboratorium aktif (halaman Laboratorium) untuk rekomendasi kolom Lab.
  const roomOptions = useMemo(() => buildRoomOptions(rooms), [rooms]);

  // Kelas yang sudah ada pada praktikum ini (untuk mencegah nama kelas ganda).
  const classOptions = useMemo<ClassOption[]>(() => {
    const prefix = course ? `${course.name} - ` : '';
    return classRows.map((row) => {
      const label =
        prefix && row.lab.name.startsWith(prefix) ? row.lab.name.slice(prefix.length) : row.lab.name;
      return { labId: row.lab.id, label, room: toRoomOption(row.lab, roomsById) };
    });
  }, [classRows, course, roomsById]);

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

  const labNames = Array.from(new Set(classRows.map((r) => r.labName).filter(Boolean)));
  // Ruangan berasal dari kelas; baris ini disembunyikan selama belum ada kelas berruangan.
  const roomLabel =
    labNames.length === 0
      ? null
      : labNames.length <= 2
        ? labNames.join(', ')
        : `${labNames.slice(0, 2).join(', ')} +${labNames.length - 2}`;

  const grace = course.attendanceConfig?.gracePeriodMinutes;
  const fine = course.attendanceConfig?.lateFineAmount;

  // Aturan praktikum: list per baris tanpa ikon, dipisah garis tipis.
  // Ringkasan kelas (total kelas/praktikan/asprak) ditampilkan di judul bagian Kelas Praktikum.
  const infoRows: { label: string; value: string }[] = [
    {
      label: 'Jumlah Pertemuan',
      value: course.totalMeetings ? `${course.totalMeetings} pertemuan` : '-',
    },
    { label: 'Nominal Denda', value: typeof fine === 'number' ? formatRupiah(fine) : '-' },
    {
      label: 'Toleransi Keterlambatan',
      value: typeof grace === 'number' ? `${grace} menit` : '-',
    },
  ];

  const actions: { icon: IconName; label: string; onPress: () => void }[] = [
    { icon: 'add-circle-outline', label: 'Tambah Kelas', onPress: () => setAddClassOpen(true) },
    { icon: 'create-outline', label: 'Edit Praktikum', onPress: () => setEditOpen(true) },
  ];

  /**
   * Tambah Kelas = membuat dokumen `labs` untuk kelas baru yang ditempatkan di satu
   * laboratorium (roomId). Gedung, nama lab, dan titik geofence disalin dari laboratorium
   * tersebut, ditambah aturan keterlambatan praktikum. Jadwal dibuat lewat Tambah Sesi.
   */
  const handleAddClass = async (values: ClassFormValues) => {
    await createLab({
      courseId: course.id,
      roomId: values.room.key,
      // Kontrak V2: labs.name hanya nama kelas (mis. "A1"); label lengkap dibentuk di UI
      name: values.className.trim(),
      building: values.room.building,
      address: values.room.name,
      latitude: values.room.latitude,
      longitude: values.room.longitude,
      radiusMeters: values.room.radiusMeters,
      gracePeriodMinutes: grace ?? 15,
      lateFineAmount: fine ?? 10000,
    });
  };

  /** Hapus kelas setelah konfirmasi (soft delete: kelas disembunyikan, data riwayat tetap ada). */
  const confirmDeleteClass = (labId: string, name: string) => {
    // Kelas dengan sesi terjadwal/berlangsung ditolak (aturan yang sama dijaga di aslab-context)
    const pending = sessions.filter(
      (sess) => sess.labId === labId && (sess.status === 'SCHEDULED' || sess.status === 'OPEN')
    );
    if (pending.length > 0) {
      const hasOpen = pending.some((sess) => sess.status === 'OPEN');
      notify(
        'Kelas masih memiliki sesi',
        hasOpen
          ? `Kelas "${name}" sedang memiliki sesi berlangsung. Tutup sesi tersebut terlebih dahulu.`
          : `Kelas "${name}" masih memiliki ${pending.length} sesi terjadwal. Hapus sesi tersebut di Detail Kelas terlebih dahulu.`
      );
      return;
    }
    const message = `Kelas "${name}" akan dihapus dari praktikum ini. Riwayat sesi dan presensi tetap tersimpan.`;
    const run = async () => {
      try {
        await deleteLab(labId);
      } catch (err) {
        notify('Gagal menghapus kelas', err instanceof Error ? err.message : 'Coba lagi beberapa saat.');
      }
    };
    if (Platform.OS === 'web') {
      if (window.confirm(`Hapus Kelas\n\n${message}`)) void run();
      return;
    }
    Alert.alert('Hapus Kelas', message, [
      { text: 'Batal', style: 'cancel' },
      { text: 'Hapus', style: 'destructive', onPress: () => void run() },
    ]);
  };

  const handleEditCourse = async (input: CourseFormInput) => {
    await updateCourse(course.id, input);
  };

  /** Hapus praktikum (soft delete). Hanya bila tidak ada kelas aktif. */
  const confirmDeleteCourse = () => {
    if (classRows.length > 0) {
      notify(
        'Praktikum masih memiliki kelas',
        `Ada ${classRows.length} kelas pada praktikum ini. Hapus kelas tersebut terlebih dahulu.`
      );
      return;
    }
    const message = `Praktikum "${course.name}" akan dihapus dan tidak bisa dipilih lagi. Riwayat sesi, presensi, dan denda tetap tersimpan.`;
    const run = async () => {
      try {
        await deleteCourse(course.id);
        goBack();
      } catch (err) {
        notify('Gagal menghapus praktikum', err instanceof Error ? err.message : 'Coba lagi beberapa saat.');
      }
    };
    if (Platform.OS === 'web') {
      if (window.confirm(`Hapus Praktikum\n\n${message}`)) void run();
      return;
    }
    Alert.alert('Hapus Praktikum', message, [
      { text: 'Batal', style: 'cancel' },
      { text: 'Hapus', style: 'destructive', onPress: () => void run() },
    ]);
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

          <View style={styles.infoList}>
            {infoRows.map((row, idx) => (
              <View key={row.label} style={[styles.infoRow, idx > 0 && styles.infoRowDivider]}>
                <Text style={styles.infoLabel} numberOfLines={1}>
                  {row.label}
                </Text>
                <Text style={styles.infoValue} numberOfLines={1}>
                  {row.value}
                </Text>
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
              <Ionicons name={action.icon} size={18} color="#FFFFFF" />
              <Text style={styles.actionText} numberOfLines={1}>
                {action.label}
              </Text>
            </TouchableOpacity>
          ))}
          <TouchableOpacity
            style={[styles.actionBtn, styles.deleteActionBtn]}
            onPress={confirmDeleteCourse}
            activeOpacity={0.85}
            accessibilityRole="button"
            accessibilityLabel={`Hapus praktikum ${course.name}`}
          >
            <Ionicons name="trash-outline" size={18} color="#B91C1C" />
          </TouchableOpacity>
        </View>

        {/* ================= KELAS PRAKTIKUM ================= */}
        <View style={styles.sectionHeader}>
          <View style={styles.sectionTitleRow}>
            <Ionicons name="layers-outline" size={18} color={COLOR_MAROON} />
            <Text style={styles.sectionTitle}>Kelas Praktikum ({classRows.length})</Text>
          </View>
          {classRows.length > 0 ? (
            <Text style={styles.sectionSummary}>
              {totals.praktikan} praktikan · {totals.asprak} asprak
            </Text>
          ) : null}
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
                  router.push(`/(aslab)/kelas/${encodeURIComponent(row.lab.id)}` as Href)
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
                      <Ionicons name="business-outline" size={13} color={COLOR_TEXT_MUTED} />
                      <Text style={styles.metaText} numberOfLines={1}>
                        {row.building || '-'}
                      </Text>
                    </View>
                    <View style={styles.metaRow}>
                      <Ionicons name="desktop-outline" size={13} color={COLOR_TEXT_MUTED} />
                      <Text style={styles.metaText} numberOfLines={1}>
                        {row.labName || '-'}
                      </Text>
                    </View>
                  </View>
                  <View style={styles.classTopRight}>
                    <View style={[styles.statusPill, { backgroundColor: status.bg }]}>
                      <Text style={[styles.statusPillText, { color: status.fg }]} numberOfLines={1}>
                        {status.label}
                      </Text>
                    </View>
                    <TouchableOpacity
                      style={styles.deleteBtn}
                      onPress={() => confirmDeleteClass(row.lab.id, row.lab.name)}
                      hitSlop={8}
                      accessibilityRole="button"
                      accessibilityLabel={`Hapus ${row.lab.name}`}
                    >
                      <Ionicons name="trash-outline" size={16} color="#B91C1C" />
                    </TouchableOpacity>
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

      <AslabSessionFormModal
        visible={addClassOpen}
        totalMeetings={course.totalMeetings}
        classes={classOptions}
        rooms={roomOptions}
        takenSessions={sessions.map((sess) => ({
          labId: sess.labId,
          sessionNumber: sess.sessionNumber,
        }))}
        onClose={() => setAddClassOpen(false)}
        onSubmitClass={handleAddClass}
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

  /* List informasi: label kiri, nilai kanan, dipisah garis tipis */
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
  infoRowDivider: {
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: COLOR_DIVIDER,
  },
  infoLabel: {
    flex: 1,
    fontSize: s(13),
    color: COLOR_TEXT_MUTED,
  },
  infoValue: {
    fontSize: s(13.5),
    fontWeight: '700',
    color: COLOR_TEXT_DARK,
    textAlign: 'right',
  },

  /* Tombol aksi */
  actionRow: {
    flexDirection: 'row',
    gap: s(10),
  },
  // Tombol ringkas satu baris (ikon + teks berdampingan)
  actionBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: s(6),
    paddingVertical: s(10),
    paddingHorizontal: s(8),
    borderRadius: s(12),
    backgroundColor: COLOR_MAROON,
    shadowColor: COLOR_MAROON,
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.2,
    shadowRadius: 6,
    elevation: 3,
  },
  // Tombol hapus praktikum: ringkas (ikon saja) agar dua tombol utama tetap lega
  deleteActionBtn: {
    flex: 0,
    paddingHorizontal: s(14),
    backgroundColor: '#FEF2F2',
    borderWidth: 1,
    borderColor: '#FECACA',
    shadowOpacity: 0,
    elevation: 0,
  },
  actionText: {
    flexShrink: 1,
    fontSize: s(13),
    fontWeight: '700',
    color: '#FFFFFF',
  },

  /* Kelas praktikum */
  sectionHeader: {
    marginTop: s(6),
    gap: s(2),
  },
  sectionTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: s(8),
  },
  // Ringkasan kelas, sejajar dengan teks judul (setelah ikon)
  sectionSummary: {
    marginLeft: s(26),
    fontSize: s(12),
    color: COLOR_TEXT_MUTED,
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
  // Status di atas, tombol hapus di bawahnya
  classTopRight: {
    alignItems: 'flex-end',
    alignSelf: 'stretch',
    justifyContent: 'space-between',
    gap: s(6),
  },
  deleteBtn: {
    width: s(28),
    height: s(28),
    borderRadius: s(14),
    backgroundColor: '#FEF2F2',
    alignItems: 'center',
    justifyContent: 'center',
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
