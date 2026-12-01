import { Ionicons } from '@expo/vector-icons';
import { router, useLocalSearchParams, type Href } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import React, { useMemo, useState } from 'react';
import { Dimensions, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { AslabHeader } from '@/components/aslab/aslab-header';
import { useSessionContext, type SessionWithDetails } from '@/context/session-context';
import { useAslab } from '@/features/aslab/aslab-context';
import {
  formatRupiah,
  formatScheduleTime,
  resolveSessionLabId,
} from '@/features/aslab/aslab-dashboard-helpers';
import { AslabLabFormModal } from '@/features/aslab/components/AslabLabFormModal';
import type { AslabLabFormInput } from '@/features/aslab/types';

const { width: SCREEN_WIDTH } = Dimensions.get('window');
const SCALE = Math.min(Math.max(SCREEN_WIDTH / 402, 0.85), 1.25);
const s = (val: number) => Math.round(val * SCALE);

const COLOR_BG = '#FBF9F9';
const COLOR_MAROON = '#64102A';
const COLOR_TEXT_DARK = '#1E293B';
const COLOR_TEXT_MUTED = '#64748B';
const COLOR_CARD_BORDER = '#F1E9E9';

type DetailTab = 'asprak' | 'praktikan' | 'jadwal';
type IconName = keyof typeof Ionicons.glyphMap;

const DAY_NAMES = ['Min', 'Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab'];
const MONTH_NAMES = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];

function formatScheduleDate(dateStr?: string): string {
  if (!dateStr) return '-';
  const d = new Date(`${dateStr}T00:00:00`);
  if (Number.isNaN(d.getTime())) return dateStr;
  return `${DAY_NAMES[d.getDay()]}, ${d.getDate()} ${MONTH_NAMES[d.getMonth()]}`;
}

/** Status sesi seperti di halaman Jadwal (Aktif / Selesai / Terjadwal). */
function getSessionStatusStyle(session: SessionWithDetails) {
  if (session.status === 'OPEN') return { label: 'Aktif', color: '#15803D', bg: '#DCFCE7' };
  if (session.closedAt) return { label: 'Selesai', color: '#64748B', bg: '#F1F5F9' };
  return { label: 'Terjadwal', color: '#475569', bg: '#F1F5F9' };
}

export default function AslabLabDetailScreen() {
  const insets = useSafeAreaInsets();
  const { id, room } = useLocalSearchParams<{ id: string; room?: string }>();
  // Data lab, anggota & sesi: sumber yang sama dengan beranda/jadwal (session-context)
  const { labs, labMembers, users, getSessionsWithDetails } = useSessionContext();
  // Data aslab: mata kuliah & dokumen lab lengkap untuk form edit (semua aslab boleh mengedit)
  const { labs: aslabLabs, courses, updateLab } = useAslab();

  const [activeTab, setActiveTab] = useState<DetailTab>('asprak');
  const [editOpen, setEditOpen] = useState(false);

  const lab = useMemo(() => labs.find((l) => l.id === id), [labs, id]);
  // Dokumen lab versi aslab (berisi konfigurasi lengkap). Tidak ada hanya bila lab belum tersinkron.
  const editableLab = useMemo(() => aslabLabs.find((l) => l.id === id), [aslabLabs, id]);
  const course = useMemo(
    () => (lab?.courseId ? courses.find((c) => c.id === lab.courseId) : undefined),
    [courses, lab]
  );
  const userMap = useMemo(() => new Map(users.map((u) => [u.id, u])), [users]);

  const members = useMemo(() => {
    const active = labMembers.filter((m) => m.labId === id && m.isActive !== false);
    const toRow = (userId: string) => {
      const user = userMap.get(userId);
      return { userId, name: user?.name ?? userId, email: user?.email ?? '-' };
    };
    const byName = (a: { name: string }, b: { name: string }) => a.name.localeCompare(b.name);
    return {
      asprak: active.filter((m) => m.role === 'asprak').map((m) => toRow(m.userId)).sort(byName),
      praktikan: active.filter((m) => m.role === 'praktikan').map((m) => toRow(m.userId)).sort(byName),
    };
  }, [labMembers, id, userMap]);

  const labSessions = useMemo(
    () =>
      getSessionsWithDetails()
        .filter((sess) => resolveSessionLabId(sess, labs) === id)
        .sort((a, b) => {
          const aKey = `${a.schedule?.date ?? ''} ${a.schedule?.startTime ?? ''}`;
          const bKey = `${b.schedule?.date ?? ''} ${b.schedule?.startTime ?? ''}`;
          return aKey.localeCompare(bKey);
        }),
    [getSessionsWithDetails, labs, id]
  );

  const goBack = () => {
    if (router.canGoBack()) router.back();
    else router.replace('/(aslab)/labs' as Href);
  };

  const handleSubmitEdit = async (input: AslabLabFormInput) => {
    if (!editableLab) return;
    await updateLab(editableLab.id, input);
  };

  if (!lab) {
    return (
      <View style={styles.screen}>
        <StatusBar style="light" />
        <AslabHeader variant="page" title="Detail Laboratorium" onBack={goBack} />
        <View style={styles.notFound}>
          <Ionicons name="flask-outline" size={44} color="#CBD5E1" />
          <Text style={styles.notFoundTitle}>
            {room ? `Ruang "${room}" belum terdaftar` : 'Laboratorium tidak ditemukan'}
          </Text>
          <Text style={styles.notFoundSub}>
            {room
              ? 'Ruang sesi ini belum terhubung dengan data laboratorium mana pun. Tambahkan lab dengan nama atau kode yang sesuai agar detailnya tampil di sini.'
              : 'Lab ini mungkin sudah dihapus.'}
          </Text>
        </View>
      </View>
    );
  }

  const isActive = lab.isActive !== false;
  const lat = lab.location?.latitude ?? lab.latitude;
  const lng = lab.location?.longitude ?? lab.longitude;

  const infoRows: { icon: IconName; label: string; value: string }[] = [
    {
      icon: 'location-outline',
      label: 'Lokasi',
      value: lab.location?.name || lab.building || '-',
    },
    {
      icon: 'navigate-outline',
      label: 'Koordinat',
      value: Number.isFinite(lat) && Number.isFinite(lng) ? `${lat.toFixed(6)}, ${lng.toFixed(6)}` : '-',
    },
    { icon: 'radio-outline', label: 'Radius Presensi', value: `${lab.radiusMeters ?? lab.radius ?? 0} meter` },
    {
      icon: 'time-outline',
      label: 'Toleransi Keterlambatan',
      value: `${lab.attendanceConfig?.gracePeriodMinutes ?? 0} menit`,
    },
    {
      icon: 'cash-outline',
      label: 'Nominal Denda',
      value: formatRupiah(lab.attendanceConfig?.lateFineAmount ?? 0),
    },
  ];

  const tabs: { key: DetailTab; label: string }[] = [
    { key: 'asprak', label: `Asprak (${members.asprak.length})` },
    { key: 'praktikan', label: `Praktikan (${members.praktikan.length})` },
    { key: 'jadwal', label: `Jadwal (${labSessions.length})` },
  ];

  const renderMemberList = (rows: typeof members.asprak, badge: string, emptyText: string) =>
    rows.length === 0 ? (
      <Text style={styles.emptyListText}>{emptyText}</Text>
    ) : (
      rows.map((row, idx) => (
        <React.Fragment key={row.userId}>
          <View style={styles.memberRow}>
            <View style={styles.memberAvatar}>
              <Ionicons name="person" size={18} color={COLOR_MAROON} />
            </View>
            <View style={styles.memberInfo}>
              <Text style={styles.memberName} numberOfLines={1}>
                {row.name}
              </Text>
              <Text style={styles.memberEmail} numberOfLines={1}>
                {row.email}
              </Text>
            </View>
            <View style={styles.memberBadge}>
              <Text style={styles.memberBadgeText}>{badge}</Text>
            </View>
          </View>
          {idx < rows.length - 1 ? <View style={styles.listDivider} /> : null}
        </React.Fragment>
      ))
    );

  return (
    <View style={styles.screen}>
      <StatusBar style="light" />
      <AslabHeader variant="page" title="Detail Laboratorium" onBack={goBack} />

      <ScrollView
        contentContainerStyle={[styles.scrollContent, { paddingBottom: s(96) + insets.bottom }]}
        showsVerticalScrollIndicator={false}
      >
        {/* ================= KARTU IDENTITAS + KONFIGURASI ================= */}
        <View style={styles.card}>
          <View style={styles.heroRow}>
            <View style={styles.heroIcon}>
              <Ionicons name="flask-outline" size={28} color={COLOR_MAROON} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.labName} numberOfLines={2}>
                {lab.name}
              </Text>
              <Text style={styles.courseName} numberOfLines={1}>
                {course ? course.name : 'Tanpa Mata Kuliah'}
              </Text>
            </View>
            <View style={[styles.statusPill, !isActive && styles.statusPillInactive]}>
              <Text style={[styles.statusPillText, !isActive && styles.statusPillTextInactive]}>
                {isActive ? 'Aktif' : 'Nonaktif'}
              </Text>
            </View>
          </View>

          <View style={styles.infoList}>
            {infoRows.map((row, idx) => (
              <React.Fragment key={row.label}>
                <View style={styles.infoRow}>
                  <Ionicons name={row.icon} size={18} color={COLOR_MAROON} />
                  <Text style={styles.infoLabel}>{row.label}</Text>
                  <Text style={styles.infoValue} numberOfLines={1}>
                    {row.value}
                  </Text>
                </View>
                {idx < infoRows.length - 1 ? <View style={styles.listDivider} /> : null}
              </React.Fragment>
            ))}
          </View>
        </View>

        {/* ================= TAB ASPRAK / PRAKTIKAN / JADWAL ================= */}
        <View style={styles.tabRow}>
          {tabs.map((tab) => {
            const active = activeTab === tab.key;
            return (
              <TouchableOpacity
                key={tab.key}
                style={[styles.tabPill, active && styles.tabPillActive]}
                onPress={() => setActiveTab(tab.key)}
                activeOpacity={0.8}
              >
                <Text style={[styles.tabPillText, active && styles.tabPillTextActive]} numberOfLines={1}>
                  {tab.label}
                </Text>
              </TouchableOpacity>
            );
          })}
        </View>

        <View style={styles.card}>
          {activeTab === 'asprak'
            ? renderMemberList(members.asprak, 'Asprak', 'Belum ada asprak di laboratorium ini.')
            : null}
          {activeTab === 'praktikan'
            ? renderMemberList(members.praktikan, 'Praktikan', 'Belum ada praktikan di laboratorium ini.')
            : null}
          {activeTab === 'jadwal' ? (
            labSessions.length === 0 ? (
              <Text style={styles.emptyListText}>Belum ada jadwal sesi di laboratorium ini.</Text>
            ) : (
              labSessions.map((sess, idx) => {
                const st = getSessionStatusStyle(sess);
                const asprakName = sess.assistant?.name;
                return (
                  <React.Fragment key={sess.id}>
                    <View style={styles.memberRow}>
                      <View style={styles.memberAvatar}>
                        <Ionicons name="calendar-outline" size={18} color={COLOR_MAROON} />
                      </View>
                      <View style={styles.memberInfo}>
                        <Text style={styles.memberName} numberOfLines={1}>
                          Pertemuan {sess.schedule?.sessionNumber ?? '-'} ·{' '}
                          {sess.schedule?.title || 'Praktikum'}
                        </Text>
                        <Text style={styles.memberEmail} numberOfLines={1}>
                          {formatScheduleDate(sess.schedule?.date)} ·{' '}
                          {formatScheduleTime(sess.schedule?.startTime)} –{' '}
                          {formatScheduleTime(sess.schedule?.endTime)}
                          {asprakName ? ` · ${asprakName}` : ''}
                        </Text>
                      </View>
                      <View style={[styles.memberBadge, { backgroundColor: st.bg }]}>
                        <Text style={[styles.memberBadgeText, { color: st.color }]}>{st.label}</Text>
                      </View>
                    </View>
                    {idx < labSessions.length - 1 ? <View style={styles.listDivider} /> : null}
                  </React.Fragment>
                );
              })
            )
          ) : null}
        </View>
      </ScrollView>

      {/* ================= TOMBOL EDIT KONFIGURASI (TETAP DI BAWAH) ================= */}
      <View style={[styles.footer, { paddingBottom: Math.max(insets.bottom, s(12)) }]}>
        {editableLab ? null : (
          <Text style={styles.footerNote}>
            Data konfigurasi lab ini belum tersinkron. Coba lagi beberapa saat.
          </Text>
        )}
        <TouchableOpacity
          style={[styles.editBtn, !editableLab && styles.editBtnDisabled]}
          onPress={() => setEditOpen(true)}
          disabled={!editableLab}
          activeOpacity={0.85}
        >
          <Ionicons name="create-outline" size={20} color="#FFFFFF" />
          <Text style={styles.editBtnText}>Edit Konfigurasi</Text>
        </TouchableOpacity>
      </View>

      {editableLab ? (
        <AslabLabFormModal
          visible={editOpen}
          initialData={editableLab}
          courses={courses}
          onClose={() => setEditOpen(false)}
          onSubmit={handleSubmitEdit}
        />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: COLOR_BG,
  },
  scrollContent: {
    paddingHorizontal: s(16),
    paddingTop: s(14),
    gap: s(14),
  },
  card: {
    backgroundColor: '#FFFFFF',
    borderRadius: s(18),
    borderWidth: 1,
    borderColor: COLOR_CARD_BORDER,
    padding: s(14),
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.05,
    shadowRadius: 6,
    elevation: 2,
  },

  /* Identitas lab */
  heroRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: s(12),
  },
  heroIcon: {
    width: s(56),
    height: s(56),
    borderRadius: s(16),
    backgroundColor: '#FDF2F4',
    alignItems: 'center',
    justifyContent: 'center',
  },
  labName: {
    fontSize: s(18),
    fontWeight: '800',
    color: COLOR_MAROON,
  },
  courseName: {
    fontSize: s(13),
    color: COLOR_TEXT_MUTED,
    marginTop: s(2),
  },
  statusPill: {
    paddingHorizontal: s(10),
    paddingVertical: s(4),
    borderRadius: s(12),
    backgroundColor: '#DCFCE7',
  },
  statusPillInactive: {
    backgroundColor: '#F1F5F9',
  },
  statusPillText: {
    fontSize: s(11.5),
    fontWeight: '700',
    color: '#15803D',
  },
  statusPillTextInactive: {
    color: '#64748B',
  },

  /* Daftar konfigurasi */
  // List polos (tanpa bingkai card), tiap baris dipisah garis tipis
  infoList: {
    marginTop: s(14),
    borderTopWidth: 1,
    borderTopColor: '#F1F5F9',
  },
  infoRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: s(10),
    paddingVertical: s(12),
  },
  infoLabel: {
    flex: 1,
    fontSize: s(13),
    fontWeight: '500',
    color: COLOR_TEXT_DARK,
  },
  infoValue: {
    maxWidth: '50%',
    fontSize: s(13),
    fontWeight: '600',
    color: COLOR_TEXT_DARK,
    textAlign: 'right',
  },
  listDivider: {
    height: 1,
    backgroundColor: '#F1F5F9',
  },

  /* Tab segment */
  tabRow: {
    flexDirection: 'row',
    gap: s(8),
  },
  tabPill: {
    flex: 1,
    alignItems: 'center',
    paddingVertical: s(10),
    borderRadius: s(20),
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#E2E8F0',
  },
  tabPillActive: {
    backgroundColor: COLOR_MAROON,
    borderColor: COLOR_MAROON,
  },
  tabPillText: {
    fontSize: s(12.5),
    fontWeight: '600',
    color: COLOR_TEXT_DARK,
  },
  tabPillTextActive: {
    color: '#FFFFFF',
    fontWeight: '700',
  },

  /* Baris anggota / jadwal */
  memberRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: s(12),
    paddingVertical: s(10),
  },
  memberAvatar: {
    width: s(40),
    height: s(40),
    borderRadius: s(20),
    backgroundColor: '#FDF2F4',
    alignItems: 'center',
    justifyContent: 'center',
  },
  memberInfo: {
    flex: 1,
  },
  memberName: {
    fontSize: s(14),
    fontWeight: '700',
    color: COLOR_TEXT_DARK,
  },
  memberEmail: {
    fontSize: s(12),
    color: COLOR_TEXT_MUTED,
    marginTop: s(2),
  },
  memberBadge: {
    paddingHorizontal: s(10),
    paddingVertical: s(4),
    borderRadius: s(10),
    backgroundColor: '#FDE8EC',
  },
  memberBadgeText: {
    fontSize: s(11),
    fontWeight: '700',
    color: COLOR_MAROON,
  },
  emptyListText: {
    fontSize: s(13),
    color: COLOR_TEXT_MUTED,
    fontStyle: 'italic',
    textAlign: 'center',
    paddingVertical: s(16),
  },

  /* Footer tombol edit */
  footer: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    paddingHorizontal: s(16),
    paddingTop: s(10),
    backgroundColor: COLOR_BG,
  },
  editBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: s(8),
    backgroundColor: COLOR_MAROON,
    borderRadius: s(16),
    paddingVertical: s(15),
    shadowColor: COLOR_MAROON,
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.25,
    shadowRadius: 10,
    elevation: 5,
  },
  editBtnDisabled: {
    opacity: 0.5,
  },
  footerNote: {
    fontSize: s(11.5),
    color: COLOR_TEXT_MUTED,
    textAlign: 'center',
    marginBottom: s(8),
  },
  editBtnText: {
    fontSize: s(15),
    fontWeight: '700',
    color: '#FFFFFF',
  },

  /* Lab tidak ditemukan */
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
