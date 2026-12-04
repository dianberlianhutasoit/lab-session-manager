import { Ionicons } from '@expo/vector-icons';
import { router, useLocalSearchParams, type Href } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import React, { useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Dimensions,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { AslabHeader } from '@/components/aslab/aslab-header';
import { formatDateIndo, toLocalDateStr } from '@/components/aslab/aslab-date-picker-modal';
import { useAslab } from '@/features/aslab/aslab-context';
import { getDashboardDateRangeBounds } from '@/features/aslab/aslab-dashboard-helpers';
import { AslabMemberSheet } from '@/features/aslab/components/AslabMemberSheet';
import { buildRoomOptions, getLabPlace, toRoomOption } from '@/features/aslab/lab-place';
import { describeSessionClash, findSessionClash } from '@/features/aslab/session-clash';
import { useNow } from '@/features/aslab/use-now';
import {
  AslabSessionFormModal,
  type ClassFormValues,
  type ClassOption,
  type SessionFormValues,
} from '@/features/aslab/components/AslabSessionFormModal';
import type { SprintSessionDoc } from '@/types';
import { adaptSession, sessionDocumentId, sessionScheduleView } from '@/features/asprak/services/canonical-session';
import { firestoreSaveCanonicalSession } from '@/features/asprak/services/session-api';

const { width: SCREEN_WIDTH, height: SCREEN_HEIGHT } = Dimensions.get('window');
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

/** Jumlah baris awal tiap daftar sebelum "Lihat Semua". */
const PREVIEW_COUNT = 5;

const DAY_NAMES = ['Minggu', 'Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu'];

type IconName = keyof typeof Ionicons.glyphMap;

interface PersonRow {
  userId: string;
  name: string;
  sub: string;
}

function formatClock(date: Date): string {
  return `${String(date.getHours()).padStart(2, '0')}.${String(date.getMinutes()).padStart(2, '0')}`;
}

function notify(title: string, message: string) {
  if (Platform.OS === 'web') window.alert(`${title}\n\n${message}`);
  else Alert.alert(title, message);
}

function getSessionStatus(sess: SprintSessionDoc) {
  if (sess.status === 'OPEN') return { label: 'Aktif', bg: '#DCFCE7', fg: '#15803D' };
  if (sess.status === 'CLOSED' || sess.closedAt) return { label: 'Selesai', bg: '#F1F5F9', fg: '#64748B' };
  return { label: 'Terjadwal', bg: '#FDE8EC', fg: COLOR_MAROON };
}

export default function AslabKelasDetailScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { courses, rooms, labs, labMembers, users, sessions, createSession, cancelSession, updateLab } =
    useAslab();

  const now = useNow();
  const insets = useSafeAreaInsets();
  const [addSessionOpen, setAddSessionOpen] = useState(false);
  const [editingSessionId, setEditingSessionId] = useState<string | null>(null);
  const [editClassOpen, setEditClassOpen] = useState(false);
  const [memberSheetOpen, setMemberSheetOpen] = useState(false);
  const [memberSheetTop, setMemberSheetTop] = useState(0);
  // Judul kelas (ikon + "Kelas Praktikum" + nama): panel Kelola Anggota berhenti tepat di bawahnya
  const heroRef = useRef<React.ComponentRef<typeof View>>(null);
  const [showAllPraktikan, setShowAllPraktikan] = useState(false);
  const [showAllSessions, setShowAllSessions] = useState(false);
  // ID sesi yang sedang dihapus (soft delete), untuk indikator proses dan mencegah klik ganda
  const [cancellingId, setCancellingId] = useState<string | null>(null);

  const lab = useMemo(() => labs.find((l) => l.id === id), [labs, id]);
  const course = useMemo(
    () => (lab?.courseId ? courses.find((c) => c.id === lab.courseId) : undefined),
    [courses, lab]
  );
  const userMap = useMemo(() => new Map(users.map((u) => [u.id, u])), [users]);
  const roomsById = useMemo(() => new Map(rooms.map((room) => [room.id, room])), [rooms]);
  const roomOptions = useMemo(() => buildRoomOptions(rooms), [rooms]);

  // Kelas lain pada praktikum yang sama (untuk mencegah nama kelas ganda saat Edit Kelas)
  const siblingClasses = useMemo<ClassOption[]>(() => {
    if (!lab) return [];
    const prefix = course ? `${course.name} - ` : '';
    return labs
      .filter((l) => l.courseId === lab.courseId && l.id !== lab.id && l.isActive !== false)
      .map((l) => ({
        labId: l.id,
        label: prefix && l.name.startsWith(prefix) ? l.name.slice(prefix.length) : l.name,
        room: null,
      }));
  }, [labs, lab, course]);

  const members = useMemo(() => {
    const active = labMembers.filter((m) => m.labId === id && m.isActive !== false);
    const toRow = (userId: string, fallbackSub: string): PersonRow => {
      const user = userMap.get(userId);
      return {
        userId,
        name: user?.name ?? userId,
        sub: user?.nim || user?.email || fallbackSub,
      };
    };
    const byName = (a: PersonRow, b: PersonRow) => a.name.localeCompare(b.name);
    return {
      asprak: active
        .filter((m) => m.role === 'asprak')
        .map((m) => toRow(m.userId, 'Asisten Praktikum'))
        .sort(byName),
      praktikan: active
        .filter((m) => m.role === 'praktikan')
        .map((m) => toRow(m.userId, 'Praktikan'))
        .sort(byName),
    };
  }, [labMembers, id, userMap]);

  const classSessions = useMemo(
    () =>
      sessions
        .filter((sess) => sess.labId === id)
        .sort((a, b) => a.sessionNumber - b.sessionNumber || a.startAt.localeCompare(b.startAt)),
    [sessions, id]
  );

  const goBack = () => {
    if (router.canGoBack()) router.back();
    else router.replace('/(aslab)/labs' as Href);
  };

  if (!lab) {
    return (
      <View style={styles.screen}>
        <StatusBar style="light" />
        <AslabHeader variant="page" title="Detail Kelas" onBack={goBack} />
        <View style={styles.notFound}>
          <Ionicons name="layers-outline" size={44} color="#CBD5E1" />
          <Text style={styles.notFoundTitle}>Kelas tidak ditemukan</Text>
          <Text style={styles.notFoundSub}>Kelas ini mungkin sudah dihapus.</Text>
        </View>
      </View>
    );
  }

  const { building, labName } = getLabPlace(lab, roomsById);
  const roomName = labName || '-';
  const editingSession = classSessions.find(sess => sess.id === editingSessionId);
  const getScheduleView = (sess: SprintSessionDoc) =>
    sessionScheduleView(adaptSession(sess.id, sess), { courseCode: course?.code ?? '', labName: lab.name });
  const editingSchedule = editingSession ? getScheduleView(editingSession) : null;

  // Label kelas: kontrak V2 menyimpan "A1"; awalan nama praktikum dipotong bila ada (data lama)
  const prefix = course ? `${course.name} - ` : '';
  const classLabel = prefix && lab.name.startsWith(prefix) ? lab.name.slice(prefix.length) : lab.name;

  // Jadwal tetap kelas: dari pertemuan terdekat yang akan datang (atau terakhir)
  const upcoming =
    classSessions.find((sess) => new Date(sess.endAt).getTime() >= now) ??
    classSessions[classSessions.length - 1];
  const scheduleLabel = upcoming
    ? `${DAY_NAMES[new Date(upcoming.startAt).getDay()]}, ${formatClock(new Date(upcoming.startAt))} – ${formatClock(new Date(upcoming.endAt))}`
    : 'Belum dijadwalkan';

  const praktikanLabel =
    typeof lab.capacity === 'number'
      ? `${members.praktikan.length} / ${lab.capacity} orang`
      : `${members.praktikan.length} orang`;

  // Informasi kelas: list per baris tanpa ikon, dipisah garis tipis
  const infoRows: { label: string; value: string }[] = [
    { label: 'Gedung', value: building || '-' },
    { label: 'Lab', value: roomName },
    { label: 'Jadwal', value: scheduleLabel },
    { label: 'Jumlah Praktikan', value: praktikanLabel },
    { label: 'Jumlah Asprak', value: `${members.asprak.length} orang` },
  ];

  const lockedClass: ClassOption = {
    labId: lab.id,
    label: classLabel,
    room: toRoomOption(lab, roomsById),
  };

  /**
   * Edit Kelas: ubah nama kelas dan/atau pindahkan ke laboratorium lain.
   * Kontrak V2: hanya sesi SCHEDULED yang ikut pindah; sesi OPEN/CLOSED tetap memakai
   * lokasi pada snapshot-nya. Backend (move-lab) memvalidasi ulang secara atomik.
   */
  const handleEditClass = async (values: ClassFormValues) => {
    const room = values.room;

    // Pindah lab: sesi terjadwal kelas ini tidak boleh bentrok dengan sesi di lab tujuan
    if (room.key !== lab.roomId) {
      const ownSessionIds = new Set(classSessions.map((sess) => sess.id));
      for (const sess of classSessions.filter((item) => item.status === 'SCHEDULED')) {
        const clash = findSessionClash({
          labId: lab.id,
          roomId: room.key,
          start: new Date(sess.startAt).getTime(),
          end: new Date(sess.endAt).getTime(),
          labs,
          sessions,
          excludeSessionIds: ownSessionIds,
        });
        if (clash) {
          throw new Error(
            `Tidak dapat pindah ke ${room.name}: Pertemuan ${sess.sessionNumber} kelas ini bentrok. ${describeSessionClash(clash, room.name)}`
          );
        }
      }
    }

    await updateLab(lab.id, {
      courseId: lab.courseId,
      roomId: room.key,
      // Kontrak V2: labs.name hanya nama kelas (mis. "A1")
      name: values.className.trim(),
      building: room.building,
      address: room.name,
      latitude: room.latitude,
      longitude: room.longitude,
      radiusMeters: room.radiusMeters,
      gracePeriodMinutes:
        lab.attendanceConfig?.gracePeriodMinutes ??
        course?.attendanceConfig?.gracePeriodMinutes ??
        15,
      lateFineAmount:
        lab.attendanceConfig?.lateFineAmount ?? course?.attendanceConfig?.lateFineAmount ?? 10000,
      capacity: lab.capacity,
      description: lab.description,
    });
  };

  /** Ukur posisi judul kelas di layar, lalu buka panel tepat di bawahnya. */
  const openMemberSheet = () => {
    // Batas minimum: tetap di bawah header bila judul sudah tergulir ke luar layar
    const minTop = insets.top + s(64);
    const maxTop = SCREEN_HEIGHT * 0.45;
    const node = heroRef.current;
    if (!node) {
      setMemberSheetTop(minTop);
      setMemberSheetOpen(true);
      return;
    }
    node.measureInWindow((_x, y, _w, h) => {
      const bottomOfTitle = y + h + s(10);
      setMemberSheetTop(Math.min(Math.max(bottomOfTitle, minTop), maxTop));
      setMemberSheetOpen(true);
    });
  };

  const handleAddSession = async (values: SessionFormValues) => {
    const asprakId = labMembers.find(
      (m) => m.labId === lab.id && m.role === 'asprak' && m.isActive !== false
    )?.userId;
    // Kontrak V2: setiap sesi wajib punya asprak yang ditugaskan
    if (!asprakId) {
      throw new Error('Tambahkan asprak ke kelas ini lewat Kelola Anggota sebelum membuat sesi.');
    }
    // Waktu dimasukkan dalam WIB, disimpan sebagai ISO UTC
    const startAt = new Date(`${values.date}T${values.startTime}:00+07:00`);
    const endAt = new Date(`${values.date}T${values.endTime}:00+07:00`);

    // Cek awal agar pesannya jelas; backend tetap memvalidasi bentrok ruangan secara atomik
    const clash = findSessionClash({
      labId: lab.id,
      roomId: lab.roomId,
      start: startAt.getTime(),
      end: endAt.getTime(),
      labs,
      sessions,
    });
    if (clash) throw new Error(describeSessionClash(clash, labName || undefined));

    await createSession({
      labId: lab.id,
      courseId: lab.courseId,
      roomId: lab.roomId,
      asprakId,
      title: `Pertemuan ${values.sessionNumber}`,
      sessionNumber: values.sessionNumber,
      startAt: startAt.toISOString(),
      endAt: endAt.toISOString(),
    });
  };

  const handleEditSession = async (values: SessionFormValues) => {
    if (!editingSession || editingSession.status !== 'SCHEDULED' || !editingSchedule) {
      throw new Error('Sesi sudah tidak tersedia untuk diedit. Hanya sesi terjadwal yang dapat diubah.');
    }
    if (editingSession.id !== sessionDocumentId(editingSession.labId, editingSession.sessionNumber)) {
      throw new Error('ID sesi tidak sesuai dengan nomor pertemuan.');
    }
    const startAt = values.date === editingSchedule.date && values.startTime === editingSchedule.startTime
      ? editingSession.startAt : new Date(`${values.date}T${values.startTime}:00+07:00`).toISOString();
    const endAt = values.date === editingSchedule.date && values.endTime === editingSchedule.endTime
      ? editingSession.endAt : new Date(`${values.date}T${values.endTime}:00+07:00`).toISOString();
    const clash = findSessionClash({
      labId: editingSession.labId,
      roomId: editingSession.roomId,
      start: Date.parse(startAt),
      end: Date.parse(endAt),
      labs,
      sessions,
      excludeSessionIds: new Set([editingSession.id]),
    });
    if (clash) throw new Error(describeSessionClash(clash, labName || undefined));
    await firestoreSaveCanonicalSession({ ...editingSession, title: undefined, startAt, endAt }, true);
  };

  /**
   * Hapus sesi (soft delete -> status CANCELLED) setelah konfirmasi. Hanya sesi Terjadwal;
   * backend menolak bila sudah ada presensi, denda, atau pengajuan izin yang belum ditolak.
   */
  const confirmCancelSession = (sess: SprintSessionDoc) => {
    if (cancellingId) return;
    const start = new Date(sess.startAt);
    const when = `${formatDateIndo(toLocalDateStr(start))} · ${formatClock(start)}`;
    const title = 'Hapus Sesi';
    const message =
      `Pertemuan ${sess.sessionNumber} (${when}) akan dihapus dari jadwal. ` +
      'Asprak dan praktikan tidak lagi melihat sesi ini, dan nomor pertemuannya dapat dijadwalkan ulang. ' +
      'Riwayat sesi tetap tersimpan.';
    const run = async () => {
      setCancellingId(sess.id);
      try {
        await cancelSession(sess.id);
      } catch (err) {
        notify('Gagal menghapus sesi', err instanceof Error ? err.message : 'Coba lagi beberapa saat.');
      } finally {
        setCancellingId(null);
      }
    };
    if (Platform.OS === 'web') {
      if (window.confirm(`${title}\n\n${message}`)) void run();
      return;
    }
    Alert.alert(title, message, [
      { text: 'Batal', style: 'cancel' },
      { text: 'Hapus', style: 'destructive', onPress: () => void run() },
    ]);
  };

  const visiblePraktikan = showAllPraktikan
    ? members.praktikan
    : members.praktikan.slice(0, PREVIEW_COUNT);
  const visibleSessions = showAllSessions ? classSessions : classSessions.slice(0, PREVIEW_COUNT);
  const todayStr = getDashboardDateRangeBounds('today', new Date(now)).startIsoWib.slice(0, 10);

  return (
    <View style={styles.screen}>
      <StatusBar style="light" />
      <AslabHeader
        variant="page"
        title="Detail Kelas"
        onBack={goBack}
        rightIcon="create-outline"
        onRightPress={() => setEditClassOpen(true)}
      />

      <ScrollView
        style={styles.scroll}
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
      >
        {/* ================= IDENTITAS KELAS ================= */}
        <View style={styles.card}>
          <View ref={heroRef} style={styles.heroRow} collapsable={false}>
            <View style={styles.heroIcon}>
              <Ionicons name="layers-outline" size={28} color={COLOR_MAROON} />
            </View>
            <View style={styles.heroText}>
              <Text style={styles.heroCaption}>Kelas Praktikum</Text>
              <Text style={styles.heroTitle} numberOfLines={2}>
                {course ? `${course.name} - ${classLabel}` : classLabel}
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
            onPress={openMemberSheet}
            activeOpacity={0.85}
          >
            <Ionicons name="people-outline" size={18} color="#FFFFFF" />
            <Text style={styles.actionText}>Kelola Anggota</Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={styles.actionBtn}
            onPress={() => setAddSessionOpen(true)}
            activeOpacity={0.85}
          >
            <Ionicons name="add-circle-outline" size={18} color="#FFFFFF" />
            <Text style={styles.actionText}>Tambah Sesi</Text>
          </TouchableOpacity>
        </View>

        {/* ================= ASISTEN PRAKTIKUM ================= */}
        <SectionTitle icon="school-outline" title={`Asisten Praktikum (${members.asprak.length})`} />
        <View style={styles.listCard}>
          {members.asprak.length === 0 ? (
            <Text style={styles.emptyText}>Belum ada asisten praktikum di kelas ini.</Text>
          ) : (
            members.asprak.map((row, idx) => (
              <PersonItem key={row.userId} row={row} badge="Asprak" divider={idx > 0} />
            ))
          )}
        </View>

        {/* ================= PRAKTIKAN ================= */}
        <SectionTitle
          icon="people-outline"
          title={`Praktikan (${members.praktikan.length})`}
          actionLabel={
            members.praktikan.length > PREVIEW_COUNT
              ? showAllPraktikan
                ? 'Sembunyikan'
                : `Lihat Semua (${members.praktikan.length})`
              : undefined
          }
          onAction={() => setShowAllPraktikan((v) => !v)}
        />
        <View style={styles.listCard}>
          {members.praktikan.length === 0 ? (
            <Text style={styles.emptyText}>Belum ada praktikan di kelas ini.</Text>
          ) : (
            visiblePraktikan.map((row, idx) => (
              <PersonItem key={row.userId} row={row} divider={idx > 0} />
            ))
          )}
        </View>

        {/* ================= JADWAL PERTEMUAN ================= */}
        <SectionTitle
          icon="calendar-outline"
          title={`Jadwal Pertemuan (${classSessions.length})`}
          actionLabel={
            classSessions.length > PREVIEW_COUNT
              ? showAllSessions
                ? 'Sembunyikan'
                : `Lihat Semua (${classSessions.length})`
              : undefined
          }
          onAction={() => setShowAllSessions((v) => !v)}
        />
        <View style={styles.listCard}>
          {classSessions.length === 0 ? (
            <Text style={styles.emptyText}>
              Belum ada pertemuan. Tambahkan lewat tombol Tambah Sesi.
            </Text>
          ) : (
            visibleSessions.map((sess, idx) => {
              const schedule = getScheduleView(sess);
              const status = getSessionStatus(sess);
              const dateStr = schedule?.date;
              return (
                <View key={sess.id} style={[styles.sessionRow, idx > 0 && styles.rowDivider]}>
                  <View style={styles.sessionText}>
                    <Text style={styles.personName}>
                      Pertemuan {sess.sessionNumber}
                      {dateStr === todayStr ? '  ·  Hari ini' : ''}
                    </Text>
                    <Text style={styles.personSub} numberOfLines={1}>
                      {formatDateIndo(dateStr)} · {schedule?.startTime.replace(':', '.') ?? '-'} –{' '}
                      {schedule?.endTime.replace(':', '.') ?? '-'} ·{' '}
                      {roomName}
                    </Text>
                  </View>
                  <View style={[styles.badge, { backgroundColor: status.bg }]}>
                    <Text style={[styles.badgeText, { color: status.fg }]}>{status.label}</Text>
                  </View>
                  {sess.status === 'SCHEDULED' && (
                    <TouchableOpacity
                      style={styles.deleteSessionBtn}
                      onPress={() => setEditingSessionId(sess.id)}
                      disabled={cancellingId !== null}
                      hitSlop={8}
                      accessibilityLabel={`Edit Pertemuan ${sess.sessionNumber}`}
                    >
                      <Ionicons name="pencil-outline" size={18} color={COLOR_MAROON} />
                    </TouchableOpacity>
                  )}
                  {sess.status === 'SCHEDULED' ? (
                    <TouchableOpacity
                      style={styles.deleteSessionBtn}
                      onPress={() => confirmCancelSession(sess)}
                      disabled={cancellingId !== null}
                      hitSlop={8}
                      accessibilityLabel={`Hapus Pertemuan ${sess.sessionNumber}`}
                    >
                      {cancellingId === sess.id ? (
                        <ActivityIndicator size="small" color="#DC2626" />
                      ) : (
                        <Ionicons
                          name="trash-outline"
                          size={18}
                          color={cancellingId !== null ? '#CBD5E1' : '#DC2626'}
                        />
                      )}
                    </TouchableOpacity>
                  ) : null}
                </View>
              );
            })
          )}
        </View>
      </ScrollView>

      <AslabMemberSheet
        visible={memberSheetOpen}
        lab={lab}
        topOffset={memberSheetTop}
        onClose={() => setMemberSheetOpen(false)}
      />

      <AslabSessionFormModal
        visible={addSessionOpen || Boolean(editingSession && editingSchedule)}
        totalMeetings={course?.totalMeetings}
        classes={[lockedClass]}
        rooms={[]}
        lockedClass={lockedClass}
        takenSessions={classSessions.map((sess) => ({
          labId: sess.labId,
          sessionNumber: sess.sessionNumber,
        }))}
        editingSession={editingSession && editingSchedule ? {
          sessionNumber: editingSession.sessionNumber,
          date: editingSchedule.date,
          startTime: editingSchedule.startTime,
          endTime: editingSchedule.endTime,
        } : undefined}
        onClose={() => {
          setAddSessionOpen(false);
          setEditingSessionId(null);
        }}
        onSubmitSession={editingSessionId ? handleEditSession : handleAddSession}
      />

      <AslabSessionFormModal
        visible={editClassOpen}
        totalMeetings={course?.totalMeetings}
        classes={siblingClasses}
        rooms={roomOptions}
        takenSessions={[]}
        editingClass={lockedClass}
        onClose={() => setEditClassOpen(false)}
        onSubmitClass={handleEditClass}
      />
    </View>
  );
}

function SectionTitle({
  icon,
  title,
  actionLabel,
  onAction,
}: {
  icon: IconName;
  title: string;
  actionLabel?: string;
  onAction?: () => void;
}) {
  return (
    <View style={styles.sectionRow}>
      <View style={styles.sectionTitleRow}>
        <Ionicons name={icon} size={18} color={COLOR_MAROON} />
        <Text style={styles.sectionTitle}>{title}</Text>
      </View>
      {actionLabel && onAction ? (
        <TouchableOpacity onPress={onAction} hitSlop={8}>
          <Text style={styles.sectionAction}>{actionLabel}</Text>
        </TouchableOpacity>
      ) : null}
    </View>
  );
}

/** Baris anggota dalam list (tanpa card per orang), dipisah garis tipis. */
function PersonItem({ row, badge, divider }: { row: PersonRow; badge?: string; divider: boolean }) {
  const initial = row.name.trim().charAt(0).toUpperCase() || '?';
  return (
    <View style={[styles.personRow, divider && styles.rowDivider]}>
      <View style={styles.avatar}>
        <Text style={styles.avatarText}>{initial}</Text>
      </View>
      <View style={styles.personText}>
        <Text style={styles.personName} numberOfLines={1}>
          {row.name}
        </Text>
        <Text style={styles.personSub} numberOfLines={1}>
          {row.sub}
        </Text>
      </View>
      {badge ? (
        <View style={styles.badge}>
          <Text style={styles.badgeText}>{badge}</Text>
        </View>
      ) : null}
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

  /* Identitas kelas */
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
    fontSize: s(18),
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
    shadowColor: COLOR_MAROON,
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.2,
    shadowRadius: 6,
    elevation: 3,
  },
  actionText: {
    fontSize: s(13),
    fontWeight: '700',
    color: '#FFFFFF',
  },

  /* Judul bagian */
  sectionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: s(6),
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
  sectionAction: {
    fontSize: s(12),
    fontWeight: '600',
    color: COLOR_MAROON,
  },

  /* Satu card per daftar, isi berupa list bergaris tipis */
  listCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: s(16),
    borderWidth: 1,
    borderColor: COLOR_CARD_BORDER,
    paddingHorizontal: s(14),
  },
  personRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: s(12),
    paddingVertical: s(10),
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
  personText: {
    flex: 1,
  },
  personName: {
    fontSize: s(13.5),
    fontWeight: '700',
    color: COLOR_TEXT_DARK,
  },
  personSub: {
    fontSize: s(12),
    color: COLOR_TEXT_MUTED,
    marginTop: s(1),
  },
  badge: {
    paddingHorizontal: s(10),
    paddingVertical: s(3),
    borderRadius: s(10),
    backgroundColor: '#FDE8EC',
  },
  badgeText: {
    fontSize: s(11),
    fontWeight: '700',
    color: COLOR_MAROON,
  },
  deleteSessionBtn: {
    width: s(32),
    height: s(32),
    marginLeft: s(6),
    borderRadius: s(16),
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#FEF2F2',
  },
  sessionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: s(10),
    paddingVertical: s(11),
  },
  sessionText: {
    flex: 1,
  },
  emptyText: {
    fontSize: s(12.5),
    color: COLOR_TEXT_MUTED,
    textAlign: 'center',
    paddingVertical: s(16),
  },

  /* Kelas tidak ditemukan */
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
