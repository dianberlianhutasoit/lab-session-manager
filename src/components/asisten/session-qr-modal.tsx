import { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Modal,
  Platform,
  StyleSheet,
  View,
  Pressable,
} from 'react-native';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { QRDisplay } from '@/components/common/qr-display';
import { Spacing } from '@/constants/theme';
import type { SessionWithDetails } from '@/context/session-context';
import { getSessionQr, regenerateSessionQr } from '@/features/asprak/services/session-api';
import type { SessionQr } from '@/types';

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

function confirmRegenerate(onConfirm: () => void) {
  const title = 'Generate Ulang QR?';
  const message = 'QR yang sedang ditampilkan akan langsung tidak berlaku. Praktikan yang belum presensi harus memindai QR baru.';
  if (Platform.OS === 'web') {
    if (window.confirm(`${title}\n\n${message}`)) onConfirm();
    return;
  }
  Alert.alert(title, message, [
    { text: 'Batal', style: 'cancel' },
    { text: 'Generate Ulang', style: 'destructive', onPress: onConfirm },
  ]);
}

/**
 * QR presensi sesi. Token dibuat dan disimpan server (session_qr/{sessionId}):
 * - buka modal  -> GET token aktif (tidak membatalkan QR yang sedang dipindai)
 * - Generate QR -> regenerate: selalu token baru, QR lama langsung batal
 * - sesi ditutup -> server menghapus token, QR mati
 */
export function SessionQRModal({
  visible,
  session,
  onClose,
}: SessionQRModalProps) {
  // Hasil terakhir dari server, ditandai ID sesinya agar tidak tertukar antar sesi
  const [loaded, setLoaded] = useState<LoadedQr | null>(null);
  const [generating, setGenerating] = useState(false);

  const sessionId = session?.id;
  const isOpen = session?.status === 'OPEN';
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
    if (qr) confirmRegenerate(() => void generate());
    else void generate();
  };

  // Lupakan QR saat modal ditutup agar pembukaan berikutnya memuat ulang dari server
  const handleClose = () => {
    setLoaded(null);
    onClose();
  };

  if (!session) return null;

  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      onRequestClose={handleClose}>
      <View style={styles.overlay}>
        <ThemedView type="backgroundElement" style={styles.container}>
          {/* Header */}
          <View style={styles.header}>
            <View>
              <ThemedText type="subtitle" style={styles.title}>
                QR Code Presensi
              </ThemedText>
              <ThemedText type="small" themeColor="textSecondary">
                Tampilkan QR ini ke praktikan di laboratorium
              </ThemedText>
            </View>
            <Pressable onPress={handleClose} style={styles.closeButton}>
              <ThemedText style={styles.closeIcon}>✕</ThemedText>
            </Pressable>
          </View>

          {/* Sesi Info */}
          <View style={styles.sessionBox}>
            <ThemedText type="smallBold" style={styles.sessionTitle}>
              {session.schedule?.title ?? 'Sesi Praktikum'}
            </ThemedText>
            <ThemedText type="small" themeColor="textSecondary">
              {session.schedule?.courseCode} • Ruang: {session.schedule?.room}
            </ThemedText>
            <View style={[styles.statusBadge, isOpen ? styles.statusOpen : styles.statusClosed]}>
              <ThemedText style={[styles.statusText, isOpen ? styles.textOpen : styles.textClosed]}>
                {isOpen ? 'SESI AKTIF (OPEN)' : session.status === 'CLOSED' ? 'SESI DITUTUP (CLOSED)' : 'SESI BELUM DIBUKA'}
              </ThemedText>
            </View>
          </View>

          {/* QR Display */}
          <View style={styles.qrWrapper}>
            {!isOpen ? (
              <View style={styles.qrDisabled}>
                <ThemedText style={styles.lockIcon}>🔒</ThemedText>
                <ThemedText type="smallBold" style={styles.disabledText}>
                  {session.status === 'CLOSED' ? 'Sesi praktikum sudah ditutup.' : 'Sesi praktikum belum dibuka.'}
                </ThemedText>
                <ThemedText type="small" themeColor="textSecondary" style={styles.disabledSubText}>
                  QR presensi hanya bisa dibuat saat sesi berstatus OPEN.
                </ThemedText>
              </View>
            ) : loading ? (
              <View style={styles.qrDisabled}>
                <ActivityIndicator size="large" color="#4F8EF7" />
              </View>
            ) : qr ? (
              <QRDisplay value={qr.token} size={210} />
            ) : (
              <View style={styles.qrDisabled}>
                <ThemedText style={styles.lockIcon}>📷</ThemedText>
                <ThemedText type="smallBold" style={styles.disabledText}>
                  QR belum dibuat.
                </ThemedText>
                <ThemedText type="small" themeColor="textSecondary" style={styles.disabledSubText}>
                  Tekan Generate QR untuk membuat QR presensi sesi ini.
                </ThemedText>
              </View>
            )}
          </View>

          {error ? (
            <ThemedText type="small" style={styles.errorText}>
              {error}
            </ThemedText>
          ) : null}

          {isOpen && qr && !loading ? (
            <View style={styles.tokenBox}>
              <ThemedText type="small" themeColor="textSecondary">
                Dibuat pukul
              </ThemedText>
              <ThemedText type="smallBold" style={styles.tokenText}>
                {formatIssuedAt(qr.issuedAt)}
              </ThemedText>
            </View>
          ) : null}

          {/* Footer Action */}
          {isOpen ? (
            <Pressable
              onPress={handleGeneratePress}
              disabled={loading}
              style={[styles.generateButton, loading && styles.buttonDisabled]}>
              <ThemedText style={styles.generateButtonText}>
                {qr ? 'Generate Ulang QR' : 'Generate QR'}
              </ThemedText>
            </Pressable>
          ) : null}
          <Pressable onPress={handleClose} style={styles.dismissButton}>
            <ThemedText style={styles.dismissButtonText}>Tutup</ThemedText>
          </Pressable>
        </ThemedView>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.75)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: Spacing.four,
  },
  container: {
    width: '100%',
    maxWidth: 380,
    borderRadius: 20,
    padding: Spacing.four,
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.1)',
    alignItems: 'center',
    gap: Spacing.three,
  },
  header: {
    width: '100%',
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
  },
  title: {
    fontSize: 18,
    fontWeight: '700',
  },
  closeButton: {
    padding: Spacing.two,
  },
  closeIcon: {
    fontSize: 18,
    color: '#94A3B8',
  },
  sessionBox: {
    width: '100%',
    backgroundColor: 'rgba(255, 255, 255, 0.05)',
    padding: Spacing.three,
    borderRadius: 12,
    alignItems: 'center',
    gap: 4,
  },
  sessionTitle: {
    fontSize: 15,
    textAlign: 'center',
  },
  statusBadge: {
    marginTop: 4,
    paddingHorizontal: 10,
    paddingVertical: 3,
    borderRadius: 6,
  },
  statusOpen: {
    backgroundColor: 'rgba(16, 185, 129, 0.15)',
  },
  statusClosed: {
    backgroundColor: 'rgba(239, 68, 68, 0.15)',
  },
  statusText: {
    fontSize: 11,
    fontWeight: '700',
  },
  textOpen: {
    color: '#10B981',
  },
  textClosed: {
    color: '#EF4444',
  },
  qrWrapper: {
    padding: 16,
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    marginVertical: Spacing.two,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.15,
    shadowRadius: 10,
    elevation: 4,
  },
  qrDisabled: {
    width: 210,
    height: 210,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 16,
    backgroundColor: '#F1F5F9',
    borderRadius: 12,
  },
  lockIcon: {
    fontSize: 36,
    marginBottom: 8,
  },
  disabledText: {
    color: '#334155',
    textAlign: 'center',
  },
  disabledSubText: {
    textAlign: 'center',
    fontSize: 11,
    marginTop: 4,
  },
  tokenBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: 'rgba(0, 0, 0, 0.2)',
    paddingHorizontal: 14,
    paddingVertical: 6,
    borderRadius: 8,
  },
  tokenText: {
    color: '#8BE9FD',
    fontFamily: 'monospace',
  },
  dismissButton: {
    width: '100%',
    backgroundColor: '#4F8EF7',
    paddingVertical: 12,
    borderRadius: 10,
    alignItems: 'center',
    marginTop: Spacing.two,
  },
  dismissButtonText: {
    color: '#FFFFFF',
    fontWeight: '700',
    fontSize: 15,
  },
  generateButton: {
    width: '100%',
    backgroundColor: '#64102A',
    paddingVertical: 12,
    borderRadius: 10,
    alignItems: 'center',
  },
  generateButtonText: {
    color: '#FFFFFF',
    fontWeight: '700',
    fontSize: 15,
  },
  buttonDisabled: {
    opacity: 0.6,
  },
  errorText: {
    color: '#EF4444',
    textAlign: 'center',
  },
});
