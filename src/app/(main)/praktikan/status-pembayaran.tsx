import { Ionicons } from '@expo/vector-icons';
import {
  collection,
  doc,
  getDoc,
  getDocs,
  onSnapshot,
  query,
  where,
} from '@react-native-firebase/firestore';
import { Stack, useLocalSearchParams, useRouter, type Href } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Dimensions,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { BatikBackground } from '@/components/common/batik-background';
import { useAuth } from '@/context/auth-context';
import { chargeFinePayment, openMidtransSnap } from '@/features/payment/payment-api';
import type { FineDoc, PaymentDoc } from '@/features/payment/types';
import { EMPTY_VALUE, getMeetingLabel } from '@/features/praktikan/session-display';
import { firestore } from '@/services/firebase';
import { formatClassTitle } from '@/utils/class-title';

const { width: SCREEN_WIDTH } = Dimensions.get('window');
const SCALE = Math.min(Math.max(SCREEN_WIDTH / 402, 0.85), 1.25);
const s = (val: number) => Math.round(val * SCALE);

// Token warna mengikuti halaman praktikan (Tagihan)
const COLOR_BG = '#FFFFFF';
const COLOR_MAROON = '#64102A';
const COLOR_TEXT_DARK = '#1E293B';
const COLOR_TEXT_MUTED = '#64748B';
const COLOR_CARD_BORDER = '#F1E9E9';
const COLOR_DIVIDER = '#EFE7E8';

type ViewState = 'pending' | 'success' | 'failed';

const STATE_META: Record<
  ViewState,
  { icon: keyof typeof Ionicons.glyphMap; color: string; soft: string; title: string; subtitle: string }
> = {
  pending: {
    icon: 'time-outline',
    color: '#D97706',
    soft: '#FEF3C7',
    title: 'Menunggu pembayaran',
    subtitle: 'Pembayaran kamu belum terverifikasi.',
  },
  success: {
    icon: 'checkmark',
    color: '#16A34A',
    soft: '#DCFCE7',
    title: 'Pembayaran berhasil',
    subtitle: 'Pembayaran tagihan praktikum telah terverifikasi.',
  },
  failed: {
    icon: 'close',
    color: '#DC2626',
    soft: '#FEE2E2',
    title: 'Pembayaran gagal',
    subtitle: 'Transaksi dibatalkan, ditolak, atau melewati batas waktu.',
  },
};

interface SummaryInfo {
  courseName: string;
  meetingLabel: string;
}

function formatRupiah(amount: number) {
  return `Rp${Math.round(amount)
    .toString()
    .replace(/\B(?=(\d{3})+(?!\d))/g, '.')}`;
}

function formatDateTime(iso?: string) {
  if (!iso) return '-';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '-';
  const date = d.toLocaleDateString('id-ID', { day: 'numeric', month: 'short', year: 'numeric' });
  const time = `${String(d.getHours()).padStart(2, '0')}.${String(d.getMinutes()).padStart(2, '0')}`;
  return `${date}, ${time}`;
}

/** Pembayaran terbaru untuk tagihan ini (berdasarkan waktu dibuat). */
function pickLatest(payments: PaymentDoc[]): PaymentDoc | null {
  if (payments.length === 0) return null;
  return [...payments].sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0];
}

/**
 * Keadaan halaman dari data Firestore:
 * - Berhasil : tagihan `paid` (atau `waived`) / pembayaran terakhir `success`
 * - Menunggu : tagihan `pending` / pembayaran terakhir `pending`
 * - Gagal    : pembayaran terakhir `failed`, atau tagihan kembali `unpaid`
 */
function resolveState(fine: FineDoc | null, latest: PaymentDoc | null): ViewState {
  if (fine?.status === 'paid' || fine?.status === 'waived' || latest?.status === 'success') {
    return 'success';
  }
  if (fine?.status === 'pending' || latest?.status === 'pending') return 'pending';
  return 'failed';
}

// ================= PRATINJAU (hanya development) =================
// Buka /praktikan/status-pembayaran?preview=pending|success|failed untuk menguji tampilan
// tanpa server pembayaran & data Firestore.
const PREVIEW_FINE: FineDoc = {
  id: 'preview-fine',
  studentId: 'preview',
  sessionId: 'preview-session',
  labId: 'preview-lab',
  amount: 10000,
  reason: 'Terlambat 18 menit dari batas toleransi presensi.',
  status: 'pending',
  createdAt: '2026-11-24T08:18:00.000Z',
};
const PREVIEW_SUMMARY: SummaryInfo = { courseName: 'Basis Data A1', meetingLabel: 'Pertemuan 3' };

export default function StatusPembayaranScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { profile } = useAuth();
  const { fineId, preview } = useLocalSearchParams<{ fineId?: string; preview?: string }>();
  const studentId = profile?.id;

  const previewState: ViewState | null =
    __DEV__ && (preview === 'pending' || preview === 'success' || preview === 'failed')
      ? preview
      : null;

  const [fine, setFine] = useState<FineDoc | null>(null);
  const [payments, setPayments] = useState<PaymentDoc[]>([]);
  const [summary, setSummary] = useState<SummaryInfo | null>(null);
  const [loadedFineId, setLoadedFineId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [checking, setChecking] = useState(false);

  // Real-time: dokumen tagihan
  useEffect(() => {
    if (previewState || !fineId) return;
    return onSnapshot(
      doc(firestore, 'fines', fineId),
      (snap) => {
        setFine(snap.exists() ? ({ id: snap.id, ...(snap.data() as Omit<FineDoc, 'id'>) }) : null);
        setLoadedFineId(fineId);
      },
      (err) => {
        console.warn('[StatusPembayaran] Gagal memuat tagihan:', err);
        setLoadedFineId(fineId);
      }
    );
  }, [fineId, previewState]);

  // Real-time: transaksi untuk tagihan ini (studentId wajib agar sesuai aturan Firestore)
  useEffect(() => {
    if (previewState || !fineId || !studentId) return;
    return onSnapshot(
      query(
        collection(firestore, 'payments'),
        where('studentId', '==', studentId),
        where('fineId', '==', fineId)
      ),
      (snap) => {
        setPayments(
          snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<PaymentDoc, 'id'>) }))
        );
      },
      (err) => console.warn('[StatusPembayaran] Gagal memuat transaksi:', err)
    );
  }, [fineId, studentId, previewState]);

  // Info ringkasan: judul kelas ("Sistem Operasi A1" = courses.name + labs.name) & pertemuan.
  // Tidak memakai `session.title` ("Pertemuan N") sebagai cadangan; data kosong → "-".
  const sessionId = fine?.sessionId;
  const fineLabId = fine?.labId;
  useEffect(() => {
    if (previewState || !sessionId) return;
    let active = true;
    (async () => {
      try {
        const sessionSnap = await getDoc(doc(firestore, 'sessions', sessionId));
        const session = sessionSnap.data() as
          | { sessionNumber?: number; courseId?: string; labId?: string }
          | undefined;
        const labId = session?.labId || fineLabId;
        // Gagal membaca satu dokumen tidak menggagalkan yang lain
        const labSnap = labId
          ? await getDoc(doc(firestore, 'labs', labId)).catch(() => null)
          : null;
        const labData = labSnap?.data() as { name?: string; courseId?: string } | undefined;
        const courseId = session?.courseId || labData?.courseId;
        const courseSnap = courseId
          ? await getDoc(doc(firestore, 'courses', courseId)).catch(() => null)
          : null;
        const courseName = courseSnap?.data()?.name as string | undefined;
        if (!active) return;
        setSummary({
          courseName: formatClassTitle(courseName, labData?.name, EMPTY_VALUE),
          meetingLabel: getMeetingLabel(session?.sessionNumber),
        });
      } catch (err) {
        console.warn('[StatusPembayaran] Gagal memuat info sesi:', err);
      }
    })();
    return () => {
      active = false;
    };
  }, [sessionId, fineLabId, previewState]);

  const latest = useMemo(() => pickLatest(payments), [payments]);
  const viewFine = previewState ? PREVIEW_FINE : fine;
  const viewSummary = previewState ? PREVIEW_SUMMARY : summary;
  const state: ViewState = previewState ?? resolveState(fine, latest);
  const meta = STATE_META[state];
  const loading = !previewState && Boolean(fineId) && loadedFineId !== fineId;

  /** Muat ulang data secara manual (cadangan bila pembaruan real-time terlambat). */
  const handleCheckStatus = useCallback(async () => {
    if (previewState || !fineId || !studentId) return;
    setChecking(true);
    try {
      const [fineSnap, paymentSnap] = await Promise.all([
        getDoc(doc(firestore, 'fines', fineId)),
        getDocs(
          query(
            collection(firestore, 'payments'),
            where('studentId', '==', studentId),
            where('fineId', '==', fineId)
          )
        ),
      ]);
      if (fineSnap.exists()) {
        setFine({ id: fineSnap.id, ...(fineSnap.data() as Omit<FineDoc, 'id'>) });
      }
      setPayments(paymentSnap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<PaymentDoc, 'id'>) })));
    } catch {
      Alert.alert('Gagal memeriksa status', 'Periksa koneksi internet lalu coba lagi.');
    } finally {
      setChecking(false);
    }
  }, [fineId, studentId, previewState]);

  /** Buka kembali halaman Midtrans untuk transaksi yang masih menunggu. */
  const handleContinue = async () => {
    if (previewState) {
      Alert.alert('Pratinjau', 'Di mode pratinjau, halaman Midtrans tidak dibuka.');
      return;
    }
    if (!latest?.redirectUrl) {
      Alert.alert('Halaman pembayaran tidak tersedia', 'Coba periksa status beberapa saat lagi.');
      return;
    }
    await openMidtransSnap(latest.redirectUrl);
    void handleCheckStatus();
  };

  /** Buat transaksi baru lalu buka halaman Midtrans. */
  const handleRetry = async () => {
    if (previewState) {
      Alert.alert('Pratinjau', 'Di mode pratinjau, transaksi baru tidak dibuat.');
      return;
    }
    if (!fineId) return;
    setBusy(true);
    try {
      const result = await chargeFinePayment({ fineId });
      await openMidtransSnap(result.redirectUrl);
      void handleCheckStatus();
    } catch (err) {
      Alert.alert(
        'Pembayaran gagal dimulai',
        err instanceof Error ? err.message : 'Coba lagi beberapa saat.'
      );
    } finally {
      setBusy(false);
    }
  };

  // Kembali ke halaman Tagihan yang sudah ada di tumpukan (tidak membuat salinan baru)
  // sekaligus memilih tabnya; bila belum ada, halaman ini diganti dengan halaman Tagihan.
  const goToTagihan = (tab: 'tagihan' | 'riwayat') =>
    router.dismissTo(`/praktikan/tagihan?tab=${tab}` as Href);

  const goBack = () => {
    if (router.canGoBack()) router.back();
    else goToTagihan('tagihan');
  };

  // Ringkasan tagihan: list per baris, dipisah garis tipis
  const rows: { label: string; value: string }[] = viewFine
    ? [
        { label: 'Mata praktikum', value: viewSummary?.courseName ?? '-' },
        { label: 'Pertemuan', value: viewSummary?.meetingLabel ?? '-' },
        { label: 'Nominal', value: formatRupiah(viewFine.amount) },
        ...(state === 'success'
          ? [
              { label: 'Order ID', value: previewState ? 'labora-contoh-0001' : latest?.orderId ?? '-' },
              {
                label: 'Waktu lunas',
                value: previewState
                  ? formatDateTime('2026-11-24T09:05:00.000Z')
                  : formatDateTime(latest?.settledAt ?? fine?.paidAt),
              },
            ]
          : []),
      ]
    : [];

  return (
    <View style={styles.screen}>
      <StatusBar style="light" />
      <Stack.Screen options={{ headerShown: false }} />

      {/* ================= HEADER BATIK ================= */}
      <View style={[styles.headerBackground, { paddingTop: Math.max(insets.top, s(20)) + s(10) }]}>
        <BatikBackground />
        <View style={styles.headerContentRow}>
          <TouchableOpacity
            style={styles.backButton}
            onPress={goBack}
            activeOpacity={0.7}
            hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}
          >
            <Ionicons name="arrow-back" size={24} color="#FFFFFF" />
          </TouchableOpacity>
          <Text style={styles.headerTitle}>Status Pembayaran</Text>
          <View style={styles.headerRightPlaceholder} />
        </View>
      </View>

      {loading ? (
        <View style={styles.centerBox}>
          <ActivityIndicator size="large" color={COLOR_MAROON} />
          <Text style={styles.centerText}>Memuat status pembayaran...</Text>
        </View>
      ) : !viewFine ? (
        <View style={styles.centerBox}>
          <Ionicons name="receipt-outline" size={44} color="#CBD5E1" />
          <Text style={styles.centerTitle}>Tagihan tidak ditemukan</Text>
          <TouchableOpacity onPress={() => goToTagihan('tagihan')} hitSlop={8}>
            <Text style={styles.linkText}>Kembali ke tagihan</Text>
          </TouchableOpacity>
        </View>
      ) : (
        <ScrollView
          contentContainerStyle={[styles.content, { paddingBottom: Math.max(insets.bottom, s(16)) + s(16) }]}
          showsVerticalScrollIndicator={false}
        >
          {previewState ? (
            <View style={styles.previewNotice}>
              <Ionicons name="flask-outline" size={13} color="#B45309" />
              <Text style={styles.previewNoticeText}>Mode pratinjau (development)</Text>
            </View>
          ) : null}

          {/* Ikon & judul keadaan */}
          <View style={[styles.stateIconOuter, { backgroundColor: meta.soft }]}>
            <View style={[styles.stateIconInner, { borderColor: meta.color }]}>
              <Ionicons name={meta.icon} size={s(34)} color={meta.color} />
            </View>
          </View>
          <Text style={styles.stateTitle}>{meta.title}</Text>
          <Text style={styles.stateSubtitle}>{meta.subtitle}</Text>

          {/* Info tambahan per keadaan */}
          {state === 'pending' ? (
            <View style={[styles.infoBox, styles.infoBoxPending]}>
              <Ionicons name="alert-circle-outline" size={18} color={COLOR_MAROON} />
              <Text style={styles.infoText}>
                Selesaikan pembayaran di halaman Midtrans untuk memverifikasi tagihan ini. Status
                akan berubah otomatis setelah pembayaran diterima.
              </Text>
            </View>
          ) : null}
          {state === 'failed' ? (
            <View style={[styles.infoBox, styles.infoBoxFailed]}>
              <Ionicons name="information-circle-outline" size={18} color="#B91C1C" />
              <Text style={[styles.infoText, { color: '#991B1B' }]}>
                Tagihan belum terbayar. Kamu bisa membuat transaksi baru dengan menekan Bayar ulang.
              </Text>
            </View>
          ) : null}

          {/* Ringkasan tagihan */}
          <View style={styles.summaryCard}>
            {rows.map((row, idx) => (
              <View key={row.label} style={[styles.summaryRow, idx > 0 && styles.summaryDivider]}>
                <Text style={styles.summaryLabel}>{row.label}</Text>
                <Text
                  style={[styles.summaryValue, row.label === 'Order ID' && styles.summaryValueSmall]}
                  numberOfLines={1}
                >
                  {row.value}
                </Text>
              </View>
            ))}
          </View>

          {state === 'success' ? (
            <View style={styles.paidChip}>
              <Ionicons name="checkmark" size={16} color="#15803D" />
              <Text style={styles.paidChipText}>
                {fine?.status === 'waived' ? 'Dibebaskan' : 'Lunas'}
              </Text>
            </View>
          ) : null}

          {/* Aksi */}
          <View style={styles.actions}>
            {state === 'pending' ? (
              <>
                <TouchableOpacity
                  style={styles.primaryBtn}
                  onPress={() => void handleContinue()}
                  activeOpacity={0.85}
                >
                  <Text style={styles.primaryBtnText}>Lanjutkan pembayaran</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={styles.linkBtn}
                  onPress={() => void handleCheckStatus()}
                  disabled={checking}
                  hitSlop={8}
                >
                  {checking ? (
                    <ActivityIndicator size="small" color={COLOR_MAROON} />
                  ) : (
                    <Text style={styles.linkText}>Periksa status</Text>
                  )}
                </TouchableOpacity>
              </>
            ) : null}

            {state === 'success' ? (
              <TouchableOpacity
                style={styles.primaryBtn}
                onPress={() => goToTagihan('riwayat')}
                activeOpacity={0.85}
              >
                <Text style={styles.primaryBtnText}>Lihat riwayat</Text>
              </TouchableOpacity>
            ) : null}

            {state === 'failed' ? (
              <>
                <TouchableOpacity
                  style={[styles.primaryBtn, busy && styles.primaryBtnDisabled]}
                  onPress={() => void handleRetry()}
                  disabled={busy}
                  activeOpacity={0.85}
                >
                  {busy ? (
                    <ActivityIndicator size="small" color="#FFFFFF" />
                  ) : (
                    <Text style={styles.primaryBtnText}>Bayar ulang</Text>
                  )}
                </TouchableOpacity>
                <TouchableOpacity
                  style={styles.linkBtn}
                  onPress={() => goToTagihan('tagihan')}
                  hitSlop={8}
                >
                  <Text style={styles.linkText}>Kembali ke tagihan</Text>
                </TouchableOpacity>
              </>
            ) : null}
          </View>
        </ScrollView>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  // Latar polos tanpa sekat agar header batik menyambung mulus ke konten
  screen: {
    flex: 1,
    backgroundColor: COLOR_BG,
  },

  /* Header (sama dengan halaman Tagihan) */
  headerBackground: {
    width: '100%',
    backgroundColor: COLOR_MAROON,
    paddingHorizontal: s(16),
    paddingBottom: s(18),
    position: 'relative',
    overflow: 'hidden',
  },
  headerContentRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  backButton: {
    padding: s(6),
    borderRadius: s(12),
  },
  headerTitle: {
    fontSize: s(17),
    fontWeight: '700',
    color: '#FFFFFF',
    textAlign: 'center',
    includeFontPadding: false,
  },
  headerRightPlaceholder: {
    width: s(36),
  },

  content: {
    alignItems: 'center',
    paddingHorizontal: s(20),
    paddingTop: s(28),
  },
  previewNotice: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: s(5),
    paddingHorizontal: s(10),
    paddingVertical: s(4),
    borderRadius: s(10),
    backgroundColor: '#FEF3C7',
    marginBottom: s(14),
  },
  previewNoticeText: {
    fontSize: s(11),
    fontWeight: '600',
    color: '#92400E',
  },

  /* Ikon keadaan */
  stateIconOuter: {
    width: s(96),
    height: s(96),
    borderRadius: s(48),
    alignItems: 'center',
    justifyContent: 'center',
  },
  stateIconInner: {
    width: s(62),
    height: s(62),
    borderRadius: s(31),
    borderWidth: 3,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stateTitle: {
    marginTop: s(16),
    fontSize: s(21),
    fontWeight: '800',
    color: COLOR_TEXT_DARK,
    textAlign: 'center',
  },
  stateSubtitle: {
    marginTop: s(6),
    fontSize: s(13.5),
    color: COLOR_TEXT_MUTED,
    textAlign: 'center',
    lineHeight: s(19),
  },

  /* Kotak info */
  infoBox: {
    alignSelf: 'stretch',
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: s(10),
    marginTop: s(18),
    padding: s(12),
    borderRadius: s(14),
    borderWidth: 1,
  },
  infoBoxPending: {
    backgroundColor: '#FDF2F4',
    borderColor: '#F5D0D8',
  },
  infoBoxFailed: {
    backgroundColor: '#FEF2F2',
    borderColor: '#FECACA',
  },
  infoText: {
    flex: 1,
    fontSize: s(12.5),
    lineHeight: s(18),
    color: COLOR_TEXT_DARK,
  },

  /* Ringkasan */
  summaryCard: {
    alignSelf: 'stretch',
    marginTop: s(16),
    paddingHorizontal: s(14),
    borderRadius: s(16),
    borderWidth: 1,
    borderColor: COLOR_CARD_BORDER,
    backgroundColor: '#FFFFFF',
  },
  summaryRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: s(12),
    paddingVertical: s(12),
  },
  summaryDivider: {
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: COLOR_DIVIDER,
  },
  summaryLabel: {
    fontSize: s(13),
    color: COLOR_TEXT_MUTED,
  },
  summaryValue: {
    flexShrink: 1,
    fontSize: s(13.5),
    fontWeight: '700',
    color: COLOR_TEXT_DARK,
    textAlign: 'right',
  },
  summaryValueSmall: {
    fontSize: s(12),
  },

  paidChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: s(6),
    marginTop: s(14),
    paddingHorizontal: s(14),
    paddingVertical: s(6),
    borderRadius: s(10),
    backgroundColor: '#DCFCE7',
  },
  paidChipText: {
    fontSize: s(13),
    fontWeight: '700',
    color: '#15803D',
  },

  /* Aksi */
  actions: {
    alignSelf: 'stretch',
    marginTop: s(22),
    gap: s(12),
    alignItems: 'center',
  },
  primaryBtn: {
    alignSelf: 'stretch',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: s(14),
    borderRadius: s(14),
    backgroundColor: COLOR_MAROON,
    shadowColor: COLOR_MAROON,
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.2,
    shadowRadius: 8,
    elevation: 4,
  },
  primaryBtnDisabled: {
    opacity: 0.6,
  },
  primaryBtnText: {
    fontSize: s(15),
    fontWeight: '700',
    color: '#FFFFFF',
  },
  linkBtn: {
    paddingVertical: s(4),
    minHeight: s(24),
    justifyContent: 'center',
  },
  linkText: {
    fontSize: s(14),
    fontWeight: '700',
    color: COLOR_MAROON,
  },

  /* Keadaan khusus */
  centerBox: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: s(32),
    gap: s(10),
  },
  centerText: {
    fontSize: s(13),
    color: COLOR_TEXT_MUTED,
  },
  centerTitle: {
    fontSize: s(16),
    fontWeight: '700',
    color: COLOR_TEXT_DARK,
  },
});
