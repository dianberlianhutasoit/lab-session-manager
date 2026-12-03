import { Ionicons } from '@expo/vector-icons';
import React, { useEffect, useState } from 'react';
import { Dimensions, Modal, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import type { SessionWithDetails } from '@/context/session-context';

const { width: SCREEN_WIDTH } = Dimensions.get('window');
const SCALE = Math.min(Math.max(SCREEN_WIDTH / 402, 0.85), 1.25);
const s = (val: number) => Math.round(val * SCALE);

// Token warna sama dengan modal "Keluar dari Labora?" di halaman profil
const COLOR_BUTTON = '#791636';
const COLOR_TEXT_DARK = '#1E293B';
const COLOR_TEXT_MUTED = '#64748B';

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

/** "Basis Data · Kelas A1" dari data tampilan sesi. */
function sessionLabel(session: SessionWithDetails): string {
  const schedule = session.schedule;
  const course = schedule?.courseName || schedule?.title || 'Sesi praktikum';
  const className = schedule?.className?.trim();
  if (!className) return course;
  return `${course} · ${className.toLowerCase().startsWith('kelas') ? className : `Kelas ${className}`}`;
}

/**
 * Kotak konfirmasi sederhana untuk buka/tutup sesi, mengikuti modal keluar akun:
 * judul, satu keterangan singkat, tombol Batal dan Ya.
 */
export function SessionStatusConfirmHost() {
  const insets = useSafeAreaInsets();
  const [request, setRequest] = useState<SessionStatusConfirmRequest | null>(null);

  useEffect(() => {
    listener = setRequest;
    return () => {
      if (listener === setRequest) listener = null;
    };
  }, []);

  const close = () => setRequest(null);
  const confirm = () => {
    if (!request) return;
    const run = request.onConfirm;
    setRequest(null);
    run();
  };

  const isClosing = request?.session.status === 'OPEN';
  const subtitle = request
    ? isClosing
      ? `${sessionLabel(request.session)} akan ditutup. Praktikan yang belum presensi akan dicatat tidak hadir.`
      : `${sessionLabel(request.session)} akan dibuka dan praktikan dapat mulai presensi.`
    : '';

  return (
    <Modal visible={request !== null} transparent animationType="fade" onRequestClose={close}>
      <TouchableOpacity style={styles.backdrop} activeOpacity={1} onPress={close}>
        <View
          style={[styles.card, { marginBottom: Math.max(insets.bottom, s(20)) + s(14) }]}
          onStartShouldSetResponder={() => true}
        >
          <TouchableOpacity
            style={styles.closeIconBtn}
            onPress={close}
            hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
            accessibilityLabel="Tutup"
          >
            <Ionicons name="close" size={20} color={COLOR_TEXT_MUTED} />
          </TouchableOpacity>

          <Text style={styles.title}>{isClosing ? 'Tutup Sesi?' : 'Buka Sesi?'}</Text>
          <Text style={styles.subtitle}>{subtitle}</Text>
          {request?.substituteWarning ? (
            <Text style={styles.note}>
              Sesi ini milik {request.substituteWarning.assignedName}. Anda bertindak sebagai asisten pengganti.
            </Text>
          ) : null}

          <View style={styles.btnRow}>
            <TouchableOpacity style={styles.cancelBtn} onPress={close} activeOpacity={0.8}>
              <Text style={styles.cancelBtnText}>Batal</Text>
            </TouchableOpacity>
            <TouchableOpacity style={styles.confirmBtn} onPress={confirm} activeOpacity={0.8}>
              <Text style={styles.confirmBtnText}>{isClosing ? 'Ya, Tutup' : 'Ya, Buka'}</Text>
            </TouchableOpacity>
          </View>
        </View>
      </TouchableOpacity>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.45)',
    justifyContent: 'flex-end',
    alignItems: 'center',
    paddingHorizontal: s(16),
  },
  card: {
    width: '100%',
    maxWidth: 480,
    backgroundColor: '#FFFFFF',
    borderRadius: s(20),
    paddingVertical: s(20),
    paddingHorizontal: s(18),
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.15,
    shadowRadius: 12,
    elevation: 6,
    position: 'relative',
  },
  closeIconBtn: {
    position: 'absolute',
    top: s(14),
    right: s(14),
    zIndex: 10,
    padding: s(4),
  },
  title: {
    fontSize: s(17),
    fontWeight: '700',
    color: COLOR_TEXT_DARK,
    textAlign: 'center',
    marginTop: s(6),
    marginBottom: s(4),
    includeFontPadding: false,
  },
  subtitle: {
    fontSize: s(13),
    lineHeight: s(19),
    color: COLOR_TEXT_MUTED,
    textAlign: 'center',
    paddingHorizontal: s(8),
    marginBottom: s(20),
    includeFontPadding: false,
  },
  note: {
    fontSize: s(12),
    lineHeight: s(17),
    color: '#B45309',
    textAlign: 'center',
    marginTop: -s(12),
    marginBottom: s(20),
    paddingHorizontal: s(8),
  },
  btnRow: {
    flexDirection: 'row',
    gap: s(12),
  },
  cancelBtn: {
    flex: 1,
    paddingVertical: s(11),
    borderRadius: s(12),
    borderWidth: 1,
    borderColor: '#E2E8F0',
    backgroundColor: '#F8FAFC',
    alignItems: 'center',
    justifyContent: 'center',
  },
  cancelBtnText: {
    fontSize: s(13.5),
    fontWeight: '600',
    color: '#334155',
    includeFontPadding: false,
  },
  confirmBtn: {
    flex: 1,
    paddingVertical: s(11),
    borderRadius: s(12),
    backgroundColor: COLOR_BUTTON,
    alignItems: 'center',
    justifyContent: 'center',
  },
  confirmBtnText: {
    fontSize: s(13.5),
    fontWeight: '700',
    color: '#FFFFFF',
    includeFontPadding: false,
  },
});
