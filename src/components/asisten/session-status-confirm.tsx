import { Ionicons } from '@expo/vector-icons';
import React, { useEffect, useMemo, useState } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';

import { useSessionContext, type SessionWithDetails } from '@/context/session-context';
import { resolveSessionConfigSnapshotOptional } from '@/features/asprak/services/session-snapshot-helpers';

// Token warna mengikuti halaman lain (gaya maroon Labora)
const COLOR_MAROON = '#64102A';
const COLOR_MAROON_SOFT = '#FDF2F4';
const COLOR_DANGER = '#B91C1C';
const COLOR_DANGER_SOFT = '#FEF2F2';
const COLOR_TEXT_DARK = '#1E293B';
const COLOR_TEXT_MUTED = '#64748B';
const COLOR_DIVIDER = '#EFE7E8';

type IconName = keyof typeof Ionicons.glyphMap;

export interface SessionStatusConfirmRequest {
  session: SessionWithDetails;
  /** Diisi bila akun yang bertindak berbeda dari asprak pengampu (asisten pengganti). */
  substituteWarning?: { assignedName: string; actingName: string };
  onConfirm: () => void;
}

// Satu host modal (dipasang di root layout) menerima permintaan dari fungsi imperatif
// confirmSessionStatusChange, sehingga semua pemanggil memakai modal yang sama.
let listener: ((request: SessionStatusConfirmRequest) => void) | null = null;

/** Mengembalikan false bila host belum terpasang (pemanggil memakai Alert bawaan). */
export function requestSessionStatusConfirm(request: SessionStatusConfirmRequest): boolean {
  if (!listener) return false;
  listener(request);
  return true;
}

function formatRupiah(value: number): string {
  return `Rp${Math.round(value).toString().replace(/\B(?=(\d{3})+(?!\d))/g, '.')}`;
}

export function SessionStatusConfirmHost() {
  const [request, setRequest] = useState<SessionStatusConfirmRequest | null>(null);

  useEffect(() => {
    listener = setRequest;
    return () => {
      if (listener === setRequest) listener = null;
    };
  }, []);

  const close = () => setRequest(null);

  return (
    <Modal visible={request !== null} transparent animationType="fade" onRequestClose={close}>
      {request ? (
        <ConfirmContent
          request={request}
          onCancel={close}
          onConfirm={() => {
            const confirm = request.onConfirm;
            setRequest(null);
            confirm();
          }}
        />
      ) : null}
    </Modal>
  );
}

function ConfirmContent({
  request,
  onCancel,
  onConfirm,
}: {
  request: SessionStatusConfirmRequest;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  const { session, substituteWarning } = request;
  const { labMembers, labs, getSessionAttendanceDocs } = useSessionContext();
  const isClosing = session.status === 'OPEN';
  const schedule = session.schedule;

  // Dampak dihitung dari data yang sama dengan yang dipakai server saat transisi
  const impacts = useMemo<{ icon: IconName; text: string }[]>(() => {
    if (isClosing) {
      const roster = Array.isArray(session.rosterSnapshot) ? [...new Set(session.rosterSnapshot)] : [];
      const recorded = new Set(getSessionAttendanceDocs(session.id).map((doc) => doc.studentId));
      const missing = roster.filter((uid) => !recorded.has(uid)).length;
      return [
        missing > 0
          ? { icon: 'person-remove-outline', text: `${missing} dari ${roster.length} praktikan belum presensi dan akan dicatat Tidak Hadir.` }
          : { icon: 'checkmark-done-outline', text: `Semua ${roster.length} praktikan sudah memiliki catatan presensi.` },
        { icon: 'qr-code-outline', text: 'QR sesi dihapus dan praktikan tidak dapat presensi lagi.' },
        { icon: 'lock-closed-outline', text: 'Sesi yang sudah ditutup tidak dapat dibuka kembali.' },
      ];
    }
    const rosterCount = labMembers.filter(
      (m) => m.labId === session.labId && m.role === 'praktikan' && m.isActive !== false
    ).length;
    const config = resolveSessionConfigSnapshotOptional(labs.find((lab) => lab.id === session.labId));
    return [
      { icon: 'people-outline', text: `Daftar peserta dikunci: ${rosterCount} praktikan aktif kelas saat ini.` },
      { icon: 'qr-code-outline', text: 'Anda dapat membuat QR sesi, lalu praktikan presensi dengan memindai QR di lokasi ruangan.' },
      config
        ? { icon: 'time-outline', text: `Toleransi keterlambatan ${config.gracePeriodMinutes} menit; terlambat didenda ${formatRupiah(config.lateFineAmount)}.` }
        : { icon: 'time-outline', text: 'Aturan toleransi dan denda kelas disalin ke sesi saat dibuka.' },
    ];
  }, [isClosing, session, labMembers, labs, getSessionAttendanceDocs]);

  const courseName = schedule?.courseName || schedule?.title || 'Sesi Praktikum';
  const className = schedule?.className?.trim();
  const details: { icon: IconName; text: string }[] = [
    className ? { icon: 'layers-outline', text: className.toLowerCase().startsWith('kelas') ? className : `Kelas ${className}` } : null,
    schedule?.roomName
      ? { icon: 'location-outline', text: [schedule.roomName, schedule.building].filter(Boolean).join(' · ') }
      : null,
    schedule?.startTime && schedule?.endTime
      ? { icon: 'time-outline', text: `${schedule.date ? `${schedule.date} · ` : ''}${schedule.startTime} – ${schedule.endTime} WIB` }
      : null,
  ].filter((item): item is { icon: IconName; text: string } => item !== null);

  const accent = isClosing ? COLOR_DANGER : COLOR_MAROON;
  const accentSoft = isClosing ? COLOR_DANGER_SOFT : COLOR_MAROON_SOFT;

  return (
    <View style={styles.overlay}>
      <Pressable style={StyleSheet.absoluteFill} onPress={onCancel} accessibilityLabel="Batal" />
      <View style={styles.dialog}>
        <ScrollView contentContainerStyle={styles.body} showsVerticalScrollIndicator={false}>
          <View style={[styles.iconCircle, { backgroundColor: accentSoft }]}>
            <Ionicons name={isClosing ? 'stop-circle-outline' : 'play-circle-outline'} size={30} color={accent} />
          </View>
          <Text style={styles.title}>{isClosing ? 'Tutup Sesi Praktikum?' : 'Buka Sesi Praktikum?'}</Text>

          {/* Ringkasan sesi */}
          <View style={styles.summaryCard}>
            {schedule?.sessionNumber ? (
              <Text style={styles.meetingText}>PERTEMUAN {schedule.sessionNumber}</Text>
            ) : null}
            <Text style={styles.courseName} numberOfLines={2}>{courseName}</Text>
            {details.map((item) => (
              <View key={item.icon} style={styles.detailRow}>
                <Ionicons name={item.icon} size={14} color={COLOR_TEXT_MUTED} />
                <Text style={styles.detailText} numberOfLines={1}>{item.text}</Text>
              </View>
            ))}
          </View>

          {substituteWarning ? (
            <View style={styles.warningBox}>
              <Ionicons name="warning-outline" size={16} color="#B45309" />
              <Text style={styles.warningText}>
                Sesi ini ditugaskan kepada {substituteWarning.assignedName}. Anda akan{' '}
                {isClosing ? 'menutupnya' : 'membukanya'} sebagai {substituteWarning.actingName} (asisten pengganti).
              </Text>
            </View>
          ) : null}

          {/* Dampak tindakan */}
          <Text style={styles.sectionLabel}>{isClosing ? 'Yang terjadi saat ditutup' : 'Yang terjadi saat dibuka'}</Text>
          <View style={styles.impactList}>
            {impacts.map((item, index) => (
              <View key={item.text} style={[styles.impactRow, index > 0 && styles.impactDivider]}>
                <Ionicons name={item.icon} size={16} color={accent} />
                <Text style={styles.impactText}>{item.text}</Text>
              </View>
            ))}
          </View>
        </ScrollView>

        <View style={styles.footer}>
          <TouchableOpacity style={styles.cancelBtn} onPress={onCancel} activeOpacity={0.85}>
            <Text style={styles.cancelText}>Batal</Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={[styles.confirmBtn, { backgroundColor: accent }]}
            onPress={onConfirm}
            activeOpacity={0.85}
          >
            <Ionicons name={isClosing ? 'stop' : 'play'} size={15} color="#FFFFFF" />
            <Text style={styles.confirmText}>{isClosing ? 'Tutup Sesi' : 'Buka Sesi'}</Text>
          </TouchableOpacity>
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    backgroundColor: 'rgba(31, 21, 26, 0.5)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 20,
  },
  dialog: {
    width: '100%',
    maxWidth: 440,
    maxHeight: '88%',
    backgroundColor: '#FFFFFF',
    borderRadius: 20,
    overflow: 'hidden',
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.15,
    shadowRadius: 16,
    elevation: 12,
  },
  body: {
    padding: 20,
    paddingBottom: 12,
    alignItems: 'stretch',
    gap: 12,
  },
  iconCircle: {
    alignSelf: 'center',
    width: 60,
    height: 60,
    borderRadius: 30,
    alignItems: 'center',
    justifyContent: 'center',
  },
  title: {
    fontSize: 18,
    fontWeight: '800',
    color: COLOR_TEXT_DARK,
    textAlign: 'center',
  },
  summaryCard: {
    backgroundColor: '#FBF9F9',
    borderWidth: 1,
    borderColor: '#F1E9E9',
    borderRadius: 14,
    padding: 12,
    gap: 4,
  },
  meetingText: {
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 0.5,
    color: COLOR_MAROON,
  },
  courseName: {
    fontSize: 15.5,
    fontWeight: '800',
    color: COLOR_TEXT_DARK,
    marginBottom: 2,
  },
  detailRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  detailText: {
    flex: 1,
    fontSize: 12.5,
    color: COLOR_TEXT_MUTED,
  },
  warningBox: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
    padding: 11,
    borderRadius: 12,
    backgroundColor: '#FFFBEB',
    borderWidth: 1,
    borderColor: '#FDE68A',
  },
  warningText: {
    flex: 1,
    fontSize: 12.5,
    lineHeight: 18,
    color: '#92400E',
  },
  sectionLabel: {
    fontSize: 12.5,
    fontWeight: '700',
    color: COLOR_TEXT_DARK,
  },
  impactList: {
    borderWidth: 1,
    borderColor: '#F1E9E9',
    borderRadius: 14,
    paddingHorizontal: 12,
  },
  impactRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
    paddingVertical: 10,
  },
  impactDivider: {
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: COLOR_DIVIDER,
  },
  impactText: {
    flex: 1,
    fontSize: 12.5,
    lineHeight: 18,
    color: COLOR_TEXT_DARK,
  },
  footer: {
    flexDirection: 'row',
    gap: 10,
    padding: 16,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: COLOR_DIVIDER,
  },
  cancelBtn: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 12,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#E2E8F0',
  },
  cancelText: {
    fontSize: 14,
    fontWeight: '700',
    color: COLOR_TEXT_MUTED,
  },
  confirmBtn: {
    flex: 1.4,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
    paddingVertical: 12,
    borderRadius: 12,
  },
  confirmText: {
    fontSize: 14,
    fontWeight: '700',
    color: '#FFFFFF',
  },
});
