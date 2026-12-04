import { Ionicons } from '@expo/vector-icons';
import { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Dimensions,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';

import { QRDisplay } from '@/components/common/qr-display';
import type { SessionWithDetails } from '@/context/session-context';
import { getSessionQr, regenerateSessionQr } from '@/features/asprak/services/session-api';
import { useNow } from '@/features/aslab/use-now';
import { isSessionWithinSchedule } from '@/features/asprak/asprak-dashboard-helpers';
import type { SessionQr } from '@/types';

const { width: SCREEN_WIDTH } = Dimensions.get('window');
const SCALE = Math.min(Math.max(SCREEN_WIDTH / 402, 0.85), 1.25);
const s = (val: number) => Math.round(val * SCALE);
// QR selalu muat di layar sempit, tapi tidak terlalu besar di tablet
const QR_SIZE = Math.min(s(220), SCREEN_WIDTH - 120);

// Token warna mengikuti halaman lain (gaya maroon Labora)
const COLOR_MAROON = '#64102A';
const COLOR_BUTTON = '#791636';
const COLOR_MAROON_SOFT = '#FDF2F4';
const COLOR_TEXT_DARK = '#1E293B';
const COLOR_TEXT_MUTED = '#64748B';
const COLOR_CARD_BORDER = '#F1E9E9';

type IconName = keyof typeof Ionicons.glyphMap;

interface SessionQRModalProps {
  visible: boolean;
  session: SessionWithDetails | null;
  onClose: () => void;
}

interface LoadedQr {
  sessionId: string;
  qr: SessionQr | null;
  error: string | null;
}

function formatIssuedAt(iso: string) {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '-';
  return date.toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' });
}

/**
 * QR presensi sesi. Token dibuat dan disimpan server (session_qr/{sessionId}):
 * - buka modal  -> GET token aktif (tidak membatalkan QR yang sedang dipindai)
 * - Generate QR -> regenerate: selalu token baru, QR lama langsung batal
 * - sesi ditutup -> server menghapus token, QR mati
 */
export function SessionQRModal({ visible, session, onClose }: SessionQRModalProps) {
  // Hasil terakhir dari server, ditandai ID sesinya agar tidak tertukar antar sesi
  const [loaded, setLoaded] = useState<LoadedQr | null>(null);
  const [generating, setGenerating] = useState(false);
  // Konfirmasi generate ulang ditampilkan di dalam modal (tanpa Alert di atas modal)
  const [confirmingRegenerate, setConfirmingRegenerate] = useState(false);

  const sessionId = session?.id;
  const now = useNow(1000);
  const isOpen = session?.status === 'OPEN' && isSessionWithinSchedule(session, now);
  const active = visible && Boolean(sessionId) && isOpen;

  // Buka modal: ambil QR aktif dari server (tidak membuat token baru)
  useEffect(() => {
    if (!active || !sessionId) return;
    let cancelled = false;
    getSessionQr(sessionId)
      .then((result) => {
        if (!cancelled) setLoaded({ sessionId, qr: result, error: null });
      })
      .catch((err) => {
        if (!cancelled) {
          setLoaded({ sessionId, qr: null, error: err instanceof Error ? err.message : 'Gagal memuat QR.' });
        }
      });
    return () => {
      cancelled = true;
    };
  }, [active, sessionId]);

  const current = active && loaded?.sessionId === sessionId ? loaded : null;
  const qr = current?.qr ?? null;
  const error = current?.error ?? null;
  const loading = generating || (active && !current);

  const generate = useCallback(async () => {
    if (!sessionId) return;
    setConfirmingRegenerate(false);
    setGenerating(true);
    try {
      setLoaded({ sessionId, qr: await regenerateSessionQr(sessionId), error: null });
    } catch (err) {
      setLoaded((prev) => ({
        sessionId,
        qr: prev?.sessionId === sessionId ? prev.qr : null,
        error: err instanceof Error ? err.message : 'Gagal membuat QR.',
      }));
    } finally {
      setGenerating(false);
    }
  }, [sessionId]);

  const handleGeneratePress = () => {
    if (qr) setConfirmingRegenerate(true);
    else void generate();
  };

  // Lupakan QR saat modal ditutup agar pembukaan berikutnya memuat ulang dari server
  const handleClose = () => {
    setLoaded(null);
    setConfirmingRegenerate(false);
    onClose();
  };

  if (!session) return null;

  // Isi area QR sesuai keadaan
  const placeholder: { icon: IconName; title: string; sub: string } | null = !isOpen
    ? {
        icon: 'lock-closed-outline',
        title: session.status === 'CLOSED' ? 'Sesi sudah ditutup' : 'Sesi belum dibuka',
        sub: 'QR presensi hanya bisa dibuat saat sesi berlangsung.',
      }
    : !loading && !qr
      ? { icon: 'qr-code-outline', title: 'QR belum dibuat', sub: 'Tekan Generate QR untuk membuat QR presensi sesi ini.' }
      : null;

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={handleClose}>
      <View style={styles.overlay}>
        <Pressable style={StyleSheet.absoluteFill} onPress={handleClose} accessibilityLabel="Tutup" />
        <View style={styles.dialog}>
          <ScrollView contentContainerStyle={styles.body} showsVerticalScrollIndicator={false} bounces={false}>
            {/* Header */}
            <View style={styles.header}>
              <View style={styles.headerText}>
                <Text style={styles.title}>QR Presensi</Text>
                <Text style={styles.subtitle}>Tampilkan QR ini kepada praktikan di ruangan.</Text>
              </View>
              <TouchableOpacity
                onPress={handleClose}
                style={styles.closeBtn}
                hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
                accessibilityLabel="Tutup"
              >
                <Ionicons name="close" size={20} color={COLOR_TEXT_MUTED} />
              </TouchableOpacity>
            </View>

            {/* Area QR */}
            <View style={styles.qrFrame}>
              {placeholder ? (
                <View style={styles.qrPlaceholder}>
                  <View style={styles.placeholderIcon}>
                    <Ionicons name={placeholder.icon} size={28} color={COLOR_MAROON} />
                  </View>
                  <Text style={styles.placeholderTitle}>{placeholder.title}</Text>
                  <Text style={styles.placeholderSub}>{placeholder.sub}</Text>
                </View>
              ) : loading || !qr ? (
                <View style={styles.qrPlaceholder}>
                  <ActivityIndicator size="large" color={COLOR_MAROON} />
                </View>
              ) : (
                <QRDisplay value={qr.token} size={QR_SIZE} />
              )}
            </View>

            {isOpen && qr && !loading ? (
              <View style={styles.issuedChip}>
                <Ionicons name="time-outline" size={13} color={COLOR_MAROON} />
                <Text style={styles.issuedText}>Dibuat pukul {formatIssuedAt(qr.issuedAt)}</Text>
              </View>
            ) : null}

            {error ? (
              <View style={styles.errorBox}>
                <Ionicons name="alert-circle-outline" size={15} color="#B91C1C" />
                <Text style={styles.errorText}>{error}</Text>
              </View>
            ) : null}
          </ScrollView>

          {/* Aksi */}
          <View style={styles.footer}>
            {confirmingRegenerate ? (
              <>
                <Text style={styles.confirmTitle}>Generate Ulang QR?</Text>
                <Text style={styles.confirmSub}>
                  QR yang sedang ditampilkan langsung tidak berlaku. Praktikan yang belum presensi harus memindai QR baru.
                </Text>
                <View style={styles.btnRow}>
                  <TouchableOpacity
                    style={styles.secondaryBtn}
                    onPress={() => setConfirmingRegenerate(false)}
                    activeOpacity={0.8}
                  >
                    <Text style={styles.secondaryBtnText}>Batal</Text>
                  </TouchableOpacity>
                  <TouchableOpacity style={styles.primaryBtn} onPress={() => void generate()} activeOpacity={0.8}>
                    <Text style={styles.primaryBtnText}>Ya, Generate Ulang</Text>
                  </TouchableOpacity>
                </View>
              </>
            ) : (
              <View style={styles.btnRow}>
                <TouchableOpacity style={styles.secondaryBtn} onPress={handleClose} activeOpacity={0.8}>
                  <Text style={styles.secondaryBtnText}>Tutup</Text>
                </TouchableOpacity>
                {isOpen ? (
                  <TouchableOpacity
                    style={[styles.primaryBtn, loading && styles.btnDisabled]}
                    onPress={handleGeneratePress}
                    disabled={loading}
                    activeOpacity={0.8}
                  >
                    <Ionicons name={qr ? 'refresh' : 'qr-code-outline'} size={16} color="#FFFFFF" />
                    <Text style={styles.primaryBtnText}>{qr ? 'Generate Ulang' : 'Generate QR'}</Text>
                  </TouchableOpacity>
                ) : null}
              </View>
            )}
          </View>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.45)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: s(16),
  },
  dialog: {
    width: '100%',
    maxWidth: 420,
    maxHeight: '92%',
    backgroundColor: '#FFFFFF',
    borderRadius: s(20),
    overflow: 'hidden',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.15,
    shadowRadius: 12,
    elevation: 6,
  },
  body: {
    padding: s(18),
    paddingBottom: s(8),
    gap: s(12),
  },
  header: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: s(12),
  },
  headerText: {
    flex: 1,
  },
  title: {
    fontSize: s(17),
    fontWeight: '700',
    color: COLOR_TEXT_DARK,
  },
  subtitle: {
    fontSize: s(12.5),
    color: COLOR_TEXT_MUTED,
    marginTop: s(2),
  },
  closeBtn: {
    padding: s(4),
  },

  /* Area QR */
  qrFrame: {
    alignSelf: 'center',
    padding: s(14),
    backgroundColor: '#FFFFFF',
    borderRadius: s(16),
    borderWidth: 1,
    borderColor: COLOR_CARD_BORDER,
  },
  qrPlaceholder: {
    width: QR_SIZE,
    height: QR_SIZE,
    alignItems: 'center',
    justifyContent: 'center',
    padding: s(16),
    backgroundColor: '#FBF9F9',
    borderRadius: s(12),
    gap: s(6),
  },
  placeholderIcon: {
    width: s(56),
    height: s(56),
    borderRadius: s(28),
    backgroundColor: COLOR_MAROON_SOFT,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: s(4),
  },
  placeholderTitle: {
    fontSize: s(14),
    fontWeight: '700',
    color: COLOR_TEXT_DARK,
    textAlign: 'center',
  },
  placeholderSub: {
    fontSize: s(12),
    lineHeight: s(17),
    color: COLOR_TEXT_MUTED,
    textAlign: 'center',
  },
  issuedChip: {
    alignSelf: 'center',
    flexDirection: 'row',
    alignItems: 'center',
    gap: s(6),
    paddingHorizontal: s(12),
    paddingVertical: s(5),
    borderRadius: s(12),
    backgroundColor: COLOR_MAROON_SOFT,
  },
  issuedText: {
    fontSize: s(12),
    fontWeight: '700',
    color: COLOR_MAROON,
  },
  errorBox: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: s(8),
    padding: s(10),
    borderRadius: s(12),
    backgroundColor: '#FEF2F2',
  },
  errorText: {
    flex: 1,
    fontSize: s(12.5),
    color: '#B91C1C',
  },

  /* Aksi (gaya tombol sama dengan modal konfirmasi) */
  footer: {
    paddingHorizontal: s(18),
    paddingTop: s(10),
    paddingBottom: s(18),
  },
  confirmTitle: {
    fontSize: s(15),
    fontWeight: '700',
    color: COLOR_TEXT_DARK,
    textAlign: 'center',
  },
  confirmSub: {
    fontSize: s(12.5),
    lineHeight: s(18),
    color: COLOR_TEXT_MUTED,
    textAlign: 'center',
    marginTop: s(4),
    marginBottom: s(14),
  },
  btnRow: {
    flexDirection: 'row',
    gap: s(12),
  },
  secondaryBtn: {
    flex: 1,
    paddingVertical: s(11),
    borderRadius: s(12),
    borderWidth: 1,
    borderColor: '#E2E8F0',
    backgroundColor: '#F8FAFC',
    alignItems: 'center',
    justifyContent: 'center',
  },
  secondaryBtnText: {
    fontSize: s(13.5),
    fontWeight: '600',
    color: '#334155',
  },
  primaryBtn: {
    flex: 1,
    flexDirection: 'row',
    gap: s(6),
    paddingVertical: s(11),
    borderRadius: s(12),
    backgroundColor: COLOR_BUTTON,
    alignItems: 'center',
    justifyContent: 'center',
  },
  primaryBtnText: {
    fontSize: s(13.5),
    fontWeight: '700',
    color: '#FFFFFF',
  },
  btnDisabled: {
    opacity: 0.6,
  },
});
