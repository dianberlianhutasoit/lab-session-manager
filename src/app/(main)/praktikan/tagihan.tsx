import React, { useEffect, useMemo, useState } from 'react';
import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import {
  Alert,
  Dimensions,
  Modal,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { StatusBar } from 'expo-status-bar';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useSessionContext } from '@/context/session-context';
import { useAuth } from '@/context/auth-context';
import type { FineItem } from '@/types';
import { chargeFinePayment, openMidtransSnap } from '@/features/payment/payment-api';
import type { PaymentDoc } from '@/features/payment/types';
import { subscribeToCollection } from '@/services/firestore-service';
import { BatikBackground } from '@/components/common/batik-background';
import { DUMMY_TAGIHAN, DUMMY_TAGIHAN_PREFIX } from '@/features/payment/dummy-tagihan';

const { width: SCREEN_WIDTH } = Dimensions.get('window');
const SCALE = Math.min(Math.max(SCREEN_WIDTH / 402, 0.85), 1.25);
const s = (val: number) => Math.round(val * SCALE);

// Color tokens matching modern brand system
const COLOR_BG = '#FFFFFF';
const COLOR_MAROON = '#64102A';
const COLOR_BUTTON = '#791636';
const COLOR_TEXT_DARK = '#1E293B';
const COLOR_TEXT_MUTED = '#64748B';

type TabType = 'tagihan' | 'riwayat';

const isFineUnpaid = (status: FineItem['status']) => status === 'unpaid' || status === 'BELUM_DIBAYAR';
const isFinePending = (status: FineItem['status']) => status === 'pending' || status === 'MENUNGGU';
const isFinePaid = (status: FineItem['status']) => status === 'paid' || status === 'LUNAS';
const isFineWaived = (status: FineItem['status']) => status === 'waived' || status === 'DIBEBASKAN';

function formatRupiah(amount: number) {
  return `Rp${amount.toLocaleString('id-ID')}`;
}

export default function PraktikanTagihanScreen() {
  const router = useRouter();
  const safeAreaInsets = useSafeAreaInsets();
  const { fines } = useSessionContext();
  const { profile } = useAuth();
  // ?tab=riwayat membuka tab Riwayat langsung (mis. dari halaman Status Pembayaran)
  const { tab } = useLocalSearchParams<{ tab?: string }>();
  const [activeTab, setActiveTab] = useState<TabType>(tab === 'riwayat' ? 'riwayat' : 'tagihan');
  const [selectedFineIds, setSelectedFineIds] = useState<string[]>([]);
  const [selectedDetailFine, setSelectedDetailFine] = useState<FineItem | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [payingFineId, setPayingFineId] = useState<string | null>(null);
  const [paymentHistory, setPaymentHistory] = useState<{ uid: string; items: PaymentDoc[]; error?: boolean }>();
  const studentId = profile?.id;
  const transactions = useMemo(
    () => paymentHistory?.uid === studentId ? paymentHistory?.items ?? [] : [],
    [paymentHistory, studentId],
  );
  const historyError = paymentHistory?.uid === studentId && paymentHistory?.error;

  useEffect(() => {
    if (!studentId) return;
    return subscribeToCollection<PaymentDoc>('payments', (items) => {
      setPaymentHistory({ uid: studentId, items: items.sort((a, b) => b.createdAt.localeCompare(a.createdAt)) });
    }, () => setPaymentHistory({ uid: studentId, items: [], error: true }),
    { field: 'studentId', value: studentId }) ?? undefined;
  }, [studentId]);

  // DATA CONTOH (hanya development): dipakai bila praktikan belum punya tagihan asli
  const [dummyFines, setDummyFines] = useState<FineItem[]>(DUMMY_TAGIHAN);

  // Ambil denda milik praktikan yang sedang login dari database
  const realFines = useMemo(() => {
    if (!profile) return [];
    return fines.filter((f) => f.studentId === profile.id || f.userId === profile.id);
  }, [fines, profile]);
  const isUsingDummy = __DEV__ && realFines.length === 0;
  const myFines = isUsingDummy ? dummyFines : realFines;

  /**
   * Bayar data contoh: cukup diubah di state lokal (tidak ke Firestore/server).
   * Tagihan asli dibayar lewat Midtrans (startFinePayment).
   */
  const payOne = async (fineId: string, paymentMethod: string) => {
    if (!fineId.startsWith(DUMMY_TAGIHAN_PREFIX)) return false;
    const today = new Date().toLocaleDateString('id-ID', {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
    });
    setDummyFines((prev) =>
      prev.map((f) =>
        f.id === fineId ? { ...f, status: 'LUNAS', paymentDate: today, paymentMethod } : f
      )
    );
    return true;
  };

  // Filter tagihan aktif (Belum dibayar & Menunggu)
  const activeFines = useMemo(() => {
    return myFines.filter((f) => isFineUnpaid(f.status) || isFinePending(f.status));
  }, [myFines]);

  // Filter riwayat tagihan (Lunas & Dibebaskan)
  const historyFines = useMemo(() => {
    const paidFineIds = new Set(transactions.filter((p) => p.status === 'success').map((p) => p.fineId));
    return myFines.filter((f) => isFineWaived(f.status) || (isFinePaid(f.status) && !paidFineIds.has(f.id)));
  }, [myFines, transactions]);

  // Tagihan yang murni BELUM_DIBAYAR (bisa dipilih untuk dibayar)
  const payableFines = useMemo(() => {
    return myFines.filter((f) => isFineUnpaid(f.status));
  }, [myFines]);

  // Total tagihan belum dibayar (jika ada yang dipilih, total yang dipilih; jika tidak, total semua yang belum dibayar)
  const totalUnpaidAmount = useMemo(() => {
    if (selectedFineIds.length > 0) {
      return payableFines
        .filter((f) => selectedFineIds.includes(f.id))
        .reduce((sum, f) => sum + f.amount, 0);
    }
    return payableFines.reduce((sum, f) => sum + f.amount, 0);
  }, [payableFines, selectedFineIds]);

  const onRefresh = () => {
    setRefreshing(true);
    setTimeout(() => {
      setRefreshing(false);
    }, 600);
  };

  // Toggle checklist satu-satu
  const handleToggleSelectFine = (id: string) => {
    setSelectedFineIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  // Toggle Pilih Semua
  const handleToggleSelectAll = () => {
    if (selectedFineIds.length === payableFines.length) {
      setSelectedFineIds([]);
    } else {
      setSelectedFineIds(payableFines.map((f) => f.id));
    }
  };

  const startFinePayment = async (item: FineItem) => {
    if (payingFineId) return;
    setPayingFineId(item.id);
    try {
      const payment = await chargeFinePayment({ fineId: item.id });
      await openMidtransSnap(payment.redirectUrl);
      Alert.alert(
        'Pembayaran diproses',
        'Selesaikan pembayaran pada halaman Midtrans. Status tagihan akan diperbarui setelah server menerima konfirmasi pembayaran.',
      );
    } catch (error) {
      Alert.alert(
        'Pembayaran gagal dibuka',
        error instanceof Error ? error.message : 'Terjadi kesalahan saat memulai pembayaran.',
      );
    } finally {
      setPayingFineId(null);
    }
  };

  // 1. Bayar Semua (di Banner Halaman Utama)
  const handleBayarSemua = () => {
    const targetIds =
      selectedFineIds.length > 0
        ? selectedFineIds
        : payableFines.map((f) => f.id);

    if (targetIds.length === 0) {
      Alert.alert('Informasi Tagihan', 'Tidak ada tagihan yang perlu dibayar saat ini');
      return;
    }

    if (targetIds.length > 1) {
      Alert.alert(
        'Pilih satu tagihan',
        'Pembayaran Midtrans saat ini dibuat per tagihan. Pilih satu denda terlebih dahulu, lalu mulai pembayaran.',
      );
      return;
    }

    const totalToPay = payableFines
      .filter((f) => targetIds.includes(f.id))
      .reduce((sum, f) => sum + f.amount, 0);

    const count = targetIds.length;
    const labelTagihan = count === payableFines.length ? 'Semua Tagihan' : `${count} Tagihan Terpilih`;

    Alert.alert(
      'Konfirmasi Pembayaran Denda',
      `Lakukan pembayaran untuk ${labelTagihan} dengan total ${formatRupiah(totalToPay)}?`,
      [
        { text: 'Batal', style: 'cancel' },
        {
          text: 'Bayar Sekarang',
          style: 'default',
          onPress: async () => {
            const item = payableFines.find((fine) => fine.id === targetIds[0]);
            if (!item) return;
            if (item.id.startsWith(DUMMY_TAGIHAN_PREFIX)) {
              // Data contoh (development): hanya diubah lokal, tidak dikirim ke server
              await payOne(item.id, 'QRIS Laboratorium');
              setSelectedFineIds([]);
              Alert.alert(
                'Pembayaran Berhasil',
                `Pembayaran ${formatRupiah(totalToPay)} berhasil diverifikasi. Bukti pembayaran tersimpan di tab Riwayat`
              );
              return;
            }
            await startFinePayment(item);
          },
        },
      ]
    );
  };

  // 2. Bayar Satu-satu (di Dalam Detail Box)
  const handleBayarSingle = (item: FineItem) => {
    Alert.alert(
      'Konfirmasi Pembayaran',
      `Bayar denda ${item.title} (${item.courseName}) sebesar ${formatRupiah(item.amount)}?`,
      [
        { text: 'Batal', style: 'cancel' },
        {
          text: 'Bayar',
          style: 'default',
          onPress: async () => {
            if (item.id.startsWith(DUMMY_TAGIHAN_PREFIX)) {
              // Data contoh (development): hanya diubah lokal, tidak dikirim ke server
              await payOne(item.id, 'QRIS Laboratorium');
              setSelectedFineIds((prev) => prev.filter((id) => id !== item.id));
              setSelectedDetailFine((prev) =>
                prev && prev.id === item.id
                  ? {
                      ...prev,
                      status: 'LUNAS',
                      paymentDate: new Date().toLocaleDateString('id-ID', {
                        day: 'numeric',
                        month: 'short',
                        year: 'numeric',
                      }),
                      paymentMethod: 'QRIS Laboratorium',
                    }
                  : prev
              );
              Alert.alert(
                'Pembayaran Diterima',
                `Denda ${item.courseName} berhasil dibayarkan dan telah berstatus Lunas`
              );
              return;
            }
            await startFinePayment(item);
          },
        },
      ]
    );
  };

  const isAllPayableSelected =
    payableFines.length > 0 && selectedFineIds.length === payableFines.length;

  return (
    <View style={styles.screen}>
      <StatusBar style="light" />
      <Stack.Screen options={{ headerShown: false }} />

      {/* ================= 1. HEADER BATIK DENGAN TOMBOL BACK ================= */}
      <View
        style={[
          styles.headerBackground,
          { paddingTop: Math.max(safeAreaInsets.top, s(20)) + s(10) },
        ]}
      >
        <BatikBackground />

        <View style={styles.headerContentRow}>
          <TouchableOpacity
            style={styles.backButton}
            onPress={() => router.back()}
            activeOpacity={0.7}
            hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}
          >
            <Ionicons name="arrow-back" size={24} color="#FFFFFF" />
          </TouchableOpacity>

          <Text style={styles.headerTitle}>Tagihan</Text>

          <View style={styles.headerRightPlaceholder} />
        </View>
      </View>

      {/* ================= 2. SEGMENTED TAB SWITCHER ================= */}
      <View style={styles.tabSwitcherContainer}>
        <TouchableOpacity
          style={[
            styles.tabButton,
            activeTab === 'tagihan' && styles.tabButtonActive,
          ]}
          onPress={() => setActiveTab('tagihan')}
          activeOpacity={0.8}
        >
          <Text
            style={[
              styles.tabButtonText,
              activeTab === 'tagihan' && styles.tabButtonTextActive,
            ]}
          >
            Tagihan
          </Text>
        </TouchableOpacity>

        <TouchableOpacity
          style={[
            styles.tabButton,
            activeTab === 'riwayat' && styles.tabButtonActive,
          ]}
          onPress={() => setActiveTab('riwayat')}
          activeOpacity={0.8}
        >
          <Text
            style={[
              styles.tabButtonText,
              activeTab === 'riwayat' && styles.tabButtonTextActive,
            ]}
          >
            Riwayat
          </Text>
        </TouchableOpacity>
      </View>

      <ScrollView
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={onRefresh}
            tintColor={COLOR_MAROON}
          />
        }
      >
        {isUsingDummy ? (
          <View style={styles.dummyNotice}>
            <Ionicons name="flask-outline" size={14} color="#B45309" />
            <Text style={styles.dummyNoticeText}>
              Menampilkan data contoh (mode development). Pembayaran tidak dikirim ke server.
            </Text>
          </View>
        ) : null}

        {/* ================= 3. TAB 1: TAGIHAN AKTIF ================= */}
        {activeTab === 'tagihan' && (
          <View style={styles.contentContainer}>
            {/* Banner Card: Total Tagihan Belum Dibayar + Tombol Bayar Semua */}
            <View style={styles.summaryBannerCard}>
              <View style={styles.summaryLeftCol}>
                <View style={styles.coinsIconWrap}>
                  <Ionicons name="wallet" size={24} color={COLOR_MAROON} />
                </View>
                <View style={styles.summaryTextWrap}>
                  <Text style={styles.summaryLabel}>
                    {selectedFineIds.length > 0
                      ? `Total ${selectedFineIds.length} Tagihan Terpilih`
                      : 'Total Tagihan'}
                  </Text>
                  <Text style={styles.summaryAmount}>
                    {formatRupiah(totalUnpaidAmount)}
                  </Text>
                </View>
              </View>

              <TouchableOpacity
                style={[
                  styles.bayarSemuaBtn,
                  payableFines.length === 0 && styles.bayarSemuaBtnDisabled,
                ]}
                onPress={handleBayarSemua}
                activeOpacity={0.85}
                disabled={payableFines.length === 0}
              >
                <Text style={styles.bayarSemuaBtnText}>Bayar</Text>
              </TouchableOpacity>
            </View>

            {/* Section Header: Daftar Denda + Opsi Pilih Semua */}
            <View style={styles.sectionHeaderRow}>
              <View style={styles.sectionTitleLeft}>
                <Ionicons name="receipt-outline" size={18} color={COLOR_MAROON} />
                <Text style={styles.sectionTitle}>Daftar Denda</Text>
              </View>

              {payableFines.length > 0 && (
                <TouchableOpacity
                  style={styles.selectAllBtn}
                  onPress={handleToggleSelectAll}
                  activeOpacity={0.7}
                >
                  <Ionicons
                    name={isAllPayableSelected ? 'checkbox' : 'square-outline'}
                    size={16}
                    color={isAllPayableSelected ? COLOR_MAROON : COLOR_TEXT_MUTED}
                  />
                  <Text
                    style={[
                      styles.selectAllBtnText,
                      isAllPayableSelected && styles.selectAllBtnTextActive,
                    ]}
                  >
                    {isAllPayableSelected ? 'Batal Pilih' : 'Pilih Semua'}
                  </Text>
                </TouchableOpacity>
              )}
            </View>

            {/* List Denda Aktif (Divided List tanpa border) */}
            {activeFines.length === 0 ? (
              <View style={styles.emptyContainer}>
                <Ionicons name="checkmark-circle-outline" size={48} color="#16A34A" />
                <Text style={styles.emptyTitle}>Semua Tagihan Lunas</Text>
                <Text style={styles.emptySubtitle}>
                  Tidak ada tagihan denda keterlambatan yang aktif saat ini.
                </Text>
              </View>
            ) : (
              <View style={styles.groupedListContainer}>
                {activeFines.map((item, index) => {
                  const isPayable = isFineUnpaid(item.status);
                  const isSelected = selectedFineIds.includes(item.id);
                  const isLast = index === activeFines.length - 1;

                  return (
                    <React.Fragment key={item.id}>
                      <TouchableOpacity
                        style={[
                          styles.listItemRow,
                          isSelected && styles.listItemRowSelected,
                        ]}
                        onPress={() => setSelectedDetailFine(item)}
                        activeOpacity={0.7}
                      >
                        {/* Checkbox Pemilihan Satu-satu */}
                        {isPayable && (
                          <TouchableOpacity
                            style={styles.checkboxTouch}
                            onPress={() => handleToggleSelectFine(item.id)}
                            hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}
                          >
                            <Ionicons
                              name={isSelected ? 'checkbox' : 'square-outline'}
                              size={20}
                              color={isSelected ? COLOR_MAROON : '#CBD5E1'}
                            />
                          </TouchableOpacity>
                        )}

                        {/* Flask Avatar */}
                        <View style={styles.flaskAvatar}>
                          <Ionicons name="flask-outline" size={19} color={COLOR_MAROON} />
                        </View>

                        {/* Info Tengah */}
                        <View style={styles.cardInfoCol}>
                          <Text style={styles.cardTitle} numberOfLines={1}>
                            {item.title}
                          </Text>
                          <Text style={styles.cardSubtitle} numberOfLines={1}>
                            {item.courseName}
                          </Text>
                        </View>

                        {/* Kolom Kanan: Nominal & Status Badge */}
                        <View style={styles.cardRightCol}>
                          <Text style={styles.cardAmount}>
                            {formatRupiah(item.amount)}
                          </Text>

                          <View
                            style={[
                              styles.statusBadge,
                              isFineUnpaid(item.status)
                                ? styles.statusBadgeUnpaid
                                : styles.statusBadgePending,
                            ]}
                          >
                            <Text
                              style={[
                                styles.statusBadgeText,
                                isFineUnpaid(item.status)
                                  ? styles.statusBadgeTextUnpaid
                                  : styles.statusBadgeTextPending,
                              ]}
                            >
                              {isFineUnpaid(item.status) ? 'Belum Dibayar' : 'Menunggu'}
                            </Text>
                          </View>
                        </View>
                      </TouchableOpacity>

                      {!isLast && <View style={styles.listDivider} />}
                    </React.Fragment>
                  );
                })}
              </View>
            )}
          </View>
        )}

        {/* ================= 4. TAB 2: RIWAYAT PEMBAYARAN ================= */}
        {activeTab === 'riwayat' && (
          <View style={styles.contentContainer}>
            {/* Section Header */}
            <View style={styles.sectionHeaderRow}>
              <View style={styles.sectionTitleLeft}>
                <Ionicons name="calendar-outline" size={18} color={COLOR_MAROON} />
                <Text style={styles.sectionTitle}>Riwayat Pembayaran</Text>
              </View>

              <Text style={styles.historyCountText}>
                {historyFines.length + transactions.length} Riwayat
              </Text>
            </View>

            {/* List Riwayat (Divided List tanpa border dan tanpa icon) */}
            {historyError && <Text style={styles.emptySubtitle}>Riwayat transaksi belum bisa dimuat.</Text>}
            {transactions.length > 0 && (
              <View style={styles.groupedListContainer}>
                {transactions.map((payment) => (
                  <View key={payment.id} style={styles.listItemRow}>
                    <View style={styles.cardInfoCol}>
                      <Text style={styles.cardTitle}>{myFines.find((fine) => fine.id === payment.fineId)?.title ?? 'Pembayaran denda'}</Text>
                      <Text style={styles.cardSubtitle} numberOfLines={1}>{payment.orderId}</Text>
                      <Text style={styles.cardDateText}>
                        {new Date(payment.settledAt ?? payment.createdAt).toLocaleString('id-ID')}
                      </Text>
                    </View>
                    <View style={styles.cardRightCol}>
                      <Text style={styles.cardAmount}>{formatRupiah(payment.amount)}</Text>
                      <Text style={styles.cardSubtitle}>
                        {payment.status === 'success' ? 'Lunas' : payment.status === 'failed' ? 'Gagal atau kedaluwarsa' : 'Menunggu'}
                      </Text>
                    </View>
                  </View>
                ))}
              </View>
            )}
            {!historyError && transactions.length === 0 && historyFines.length === 0 ? (
              <View style={styles.emptyContainer}>
                <Ionicons name="time-outline" size={48} color="#94A3B8" />
                <Text style={styles.emptyTitle}>Belum Ada Riwayat Pembayaran</Text>
                <Text style={styles.emptySubtitle}>
                  Transaksi Midtrans dan tagihan yang dibebaskan akan tersimpan di sini.
                </Text>
              </View>
            ) : historyFines.length > 0 ? (
              <View style={styles.groupedListContainer}>
                {historyFines.map((item, index) => {
                  const isLast = index === historyFines.length - 1;

                  return (
                    <React.Fragment key={item.id}>
                      <TouchableOpacity
                        style={styles.listItemRow}
                        onPress={() => setSelectedDetailFine(item)}
                        activeOpacity={0.7}
                      >
                        {/* Info Tengah (Tanpa Icon) */}
                        <View style={styles.cardInfoCol}>
                          <Text style={styles.cardTitle} numberOfLines={1}>
                            {item.title}
                          </Text>
                          <Text style={styles.cardSubtitle} numberOfLines={1}>
                            {item.courseName}
                          </Text>
                          {item.paymentDate && (
                            <Text style={styles.cardDateText}>
                              {item.paymentDate}
                            </Text>
                          )}
                        </View>

                        {/* Kolom Kanan: Nominal & Status Badge */}
                        <View style={styles.cardRightCol}>
                          <Text style={styles.cardAmount}>
                            {formatRupiah(item.amount)}
                          </Text>

                          <View
                            style={[
                              styles.statusBadge,
                              isFinePaid(item.status)
                                ? styles.statusBadgeLunas
                                : styles.statusBadgeDibebaskan,
                            ]}
                          >
                            <Text
                              style={[
                                styles.statusBadgeText,
                                isFinePaid(item.status)
                                  ? styles.statusBadgeTextLunas
                                  : styles.statusBadgeTextDibebaskan,
                              ]}
                            >
                              {isFinePaid(item.status) ? 'Lunas' : 'Dibebaskan'}
                            </Text>
                          </View>
                        </View>
                      </TouchableOpacity>

                      {!isLast && <View style={styles.listDivider} />}
                    </React.Fragment>
                  );
                })}
              </View>
            ) : null}
          </View>
        )}
      </ScrollView>

      {/* ================= 5. POPUP BOX DETAIL DENDA (MODAL) ================= */}
      <Modal
        visible={selectedDetailFine !== null}
        transparent
        animationType="fade"
        onRequestClose={() => setSelectedDetailFine(null)}
      >
        <TouchableOpacity
          style={styles.modalOverlay}
          activeOpacity={1}
          onPress={() => setSelectedDetailFine(null)}
        >
          <View
            style={styles.modalCard}
            onStartShouldSetResponder={() => true}
          >
            {/* Header Modal */}
            <View style={styles.modalHeaderRow}>
              <View style={styles.modalTitleWrap}>
                <Ionicons name="information-circle-outline" size={20} color={COLOR_MAROON} />
                <Text style={styles.modalTitle}>Detail Denda</Text>
              </View>

              <TouchableOpacity
                style={styles.modalCloseBtn}
                onPress={() => setSelectedDetailFine(null)}
                hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
              >
                <Ionicons name="close" size={20} color={COLOR_TEXT_MUTED} />
              </TouchableOpacity>
            </View>

            {/* Konten Rincian Detail Denda */}
            {selectedDetailFine && (
              <View style={styles.modalContent}>
                {/* Row Sesi */}
                <View style={styles.detailRow}>
                  <View style={styles.detailLabelCol}>
                    <Ionicons name="flask-outline" size={16} color={COLOR_TEXT_MUTED} />
                    <Text style={styles.detailLabel}>Sesi</Text>
                  </View>
                  <Text style={styles.detailValue} numberOfLines={2}>
                    {selectedDetailFine.sessionFull}
                  </Text>
                </View>

                {/* Row Batas Toleransi */}
                <View style={styles.detailRow}>
                  <View style={styles.detailLabelCol}>
                    <Ionicons name="time-outline" size={16} color={COLOR_TEXT_MUTED} />
                    <Text style={styles.detailLabel}>Batas Toleransi</Text>
                  </View>
                  <Text style={styles.detailValue}>
                    {selectedDetailFine.tolerance}
                  </Text>
                </View>

                {/* Row Waktu Check-in */}
                <View style={styles.detailRow}>
                  <View style={styles.detailLabelCol}>
                    <Ionicons name="calendar-outline" size={16} color={COLOR_TEXT_MUTED} />
                    <Text style={styles.detailLabel}>Waktu Check-in</Text>
                  </View>
                  <Text style={[styles.detailValue, { color: '#DC2626' }]}>
                    {selectedDetailFine.checkInTime}
                  </Text>
                </View>

                {/* Row Alasan */}
                <View style={styles.detailRow}>
                  <View style={styles.detailLabelCol}>
                    <Ionicons name="document-text-outline" size={16} color={COLOR_TEXT_MUTED} />
                    <Text style={styles.detailLabel}>Alasan</Text>
                  </View>
                  <Text style={styles.detailValue}>
                    {selectedDetailFine.reason}
                  </Text>
                </View>

                {/* Row Nominal Denda */}
                <View style={[styles.detailRow, styles.detailRowBorder]}>
                  <View style={styles.detailLabelCol}>
                    <Ionicons name="cash-outline" size={16} color={COLOR_TEXT_MUTED} />
                    <Text style={styles.detailLabel}>Nominal Denda</Text>
                  </View>
                  <Text style={styles.detailValueAmount}>
                    {formatRupiah(selectedDetailFine.amount)}
                  </Text>
                </View>

                {/* Row Status */}
                <View style={styles.detailRowStatus}>
                  <Text style={styles.detailLabel}>Status Saat Ini</Text>
                  <View
                    style={[
                      styles.statusBadge,
                      isFineUnpaid(selectedDetailFine.status)
                        ? styles.statusBadgeUnpaid
                        : isFinePending(selectedDetailFine.status)
                        ? styles.statusBadgePending
                        : isFinePaid(selectedDetailFine.status)
                        ? styles.statusBadgeLunas
                        : styles.statusBadgeDibebaskan,
                    ]}
                  >
                    <Text
                      style={[
                        styles.statusBadgeText,
                        isFineUnpaid(selectedDetailFine.status)
                          ? styles.statusBadgeTextUnpaid
                          : isFinePending(selectedDetailFine.status)
                          ? styles.statusBadgeTextPending
                          : isFinePaid(selectedDetailFine.status)
                          ? styles.statusBadgeTextLunas
                          : styles.statusBadgeTextDibebaskan,
                      ]}
                    >
                      {isFineUnpaid(selectedDetailFine.status)
                        ? 'Belum Dibayar'
                        : isFinePending(selectedDetailFine.status)
                        ? 'Menunggu Verifikasi'
                        : isFinePaid(selectedDetailFine.status)
                        ? 'Lunas'
                        : 'Dibebaskan'}
                    </Text>
                  </View>
                </View>

                {/* Tombol Bayar Satu-satu */}
                {isFineUnpaid(selectedDetailFine.status) ? (
                  <TouchableOpacity
                    style={styles.modalBayarSingleBtn}
                    onPress={() => handleBayarSingle(selectedDetailFine)}
                    activeOpacity={0.85}
                  >
                    <Ionicons name="card-outline" size={18} color="#FFFFFF" />
                    <Text style={styles.modalBayarSingleBtnText}>Bayar</Text>
                  </TouchableOpacity>
                ) : isFinePending(selectedDetailFine.status) ? (
                  <>
                    <View style={styles.modalPendingInfoBox}>
                      <Ionicons name="time" size={16} color="#D97706" />
                      <Text style={styles.modalPendingInfoText}>Menunggu konfirmasi Midtrans</Text>
                    </View>
                    <TouchableOpacity
                      style={styles.modalBayarSingleBtn}
                      onPress={() => void startFinePayment(selectedDetailFine)}
                      disabled={Boolean(payingFineId)}
                    >
                      <Text style={styles.modalBayarSingleBtnText}>Lanjutkan pembayaran</Text>
                    </TouchableOpacity>
                  </>
                ) : (
                  <View style={styles.modalSettledInfoBox}>
                    <Ionicons
                      name="checkmark-circle"
                      size={16}
                      color={isFinePaid(selectedDetailFine.status) ? '#16A34A' : '#9333EA'}
                    />
                    <Text
                      style={[
                        styles.modalSettledInfoText,
                        {
                          color:
                            isFinePaid(selectedDetailFine.status)
                              ? '#16A34A'
                              : '#9333EA',
                        },
                      ]}
                    >
                      {isFinePaid(selectedDetailFine.status)
                        ? `Telah diselesaikan pada ${selectedDetailFine.paymentDate || 'Semester Ini'}`
                        : 'Denda telah dibebaskan oleh otoritas laboratorium.'}
                    </Text>
                  </View>
                )}
              </View>
            )}
          </View>
        </TouchableOpacity>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  // Penanda mode data contoh (development)
  dummyNotice: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: s(6),
    marginHorizontal: s(16),
    marginTop: s(10),
    paddingHorizontal: s(10),
    paddingVertical: s(7),
    borderRadius: s(10),
    backgroundColor: '#FEF3C7',
  },
  dummyNoticeText: {
    flex: 1,
    fontSize: s(11.5),
    color: '#92400E',
  },
  screen: {
    flex: 1,
    backgroundColor: COLOR_BG,
  },
  scrollContent: {
    flexGrow: 1,
    paddingBottom: s(36),
  },

  /* ================= 1. HEADER ================= */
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

  /* ================= 2. TAB SWITCHER ================= */
  tabSwitcherContainer: {
    flexDirection: 'row',
    marginHorizontal: s(16),
    marginTop: s(14),
    marginBottom: s(6),
    backgroundColor: '#F8FAFC',
    borderRadius: s(24),
    padding: s(4),
    borderWidth: 1,
    borderColor: '#E2E8F0',
  },
  tabButton: {
    flex: 1,
    paddingVertical: s(8),
    borderRadius: s(20),
    alignItems: 'center',
    justifyContent: 'center',
  },
  tabButtonActive: {
    backgroundColor: COLOR_MAROON,
    shadowColor: COLOR_MAROON,
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.2,
    shadowRadius: 4,
    elevation: 3,
  },
  tabButtonText: {
    fontSize: s(13),
    fontWeight: '600',
    color: COLOR_MAROON,
    includeFontPadding: false,
  },
  tabButtonTextActive: {
    color: '#FFFFFF',
    fontWeight: '700',
  },

  /* ================= 3. CONTENT CONTAINER ================= */
  contentContainer: {
    marginTop: s(8),
    paddingHorizontal: s(16),
  },

  /* ================= BANNER CARD: TOTAL TAGIHAN ================= */
  summaryBannerCard: {
    backgroundColor: '#FDF2F4',
    borderWidth: 1,
    borderColor: '#F7D7DC',
    borderRadius: s(16),
    padding: s(14),
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: s(14),
    shadowColor: COLOR_MAROON,
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.05,
    shadowRadius: 6,
    elevation: 1,
  },
  summaryLeftCol: {
    flexDirection: 'row',
    alignItems: 'center',
    flex: 1,
    gap: s(10),
  },
  coinsIconWrap: {
    width: s(40),
    height: s(40),
    borderRadius: s(20),
    backgroundColor: '#FCE7EA',
    alignItems: 'center',
    justifyContent: 'center',
  },
  summaryTextWrap: {
    flex: 1,
  },
  summaryLabel: {
    fontSize: s(11.5),
    fontWeight: '600',
    color: COLOR_TEXT_MUTED,
    marginBottom: s(2),
    includeFontPadding: false,
  },
  summaryAmount: {
    fontSize: s(17),
    fontWeight: '800',
    color: COLOR_TEXT_DARK,
    includeFontPadding: false,
  },
  bayarSemuaBtn: {
    backgroundColor: COLOR_BUTTON,
    paddingVertical: s(8),
    paddingHorizontal: s(14),
    borderRadius: s(12),
    alignItems: 'center',
    justifyContent: 'center',
  },
  bayarSemuaBtnDisabled: {
    backgroundColor: '#CBD5E1',
  },
  bayarSemuaBtnText: {
    color: '#FFFFFF',
    fontSize: s(12.5),
    fontWeight: '700',
    includeFontPadding: false,
  },

  /* ================= SECTION HEADER ================= */
  sectionHeaderRow: {
    height: s(36),
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: s(10),
    paddingHorizontal: s(2),
  },
  sectionTitleLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: s(6),
  },
  sectionTitle: {
    fontSize: s(15),
    fontWeight: '700',
    color: COLOR_MAROON,
    includeFontPadding: false,
  },
  selectAllBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: s(5),
    paddingVertical: s(4),
    paddingHorizontal: s(8),
  },
  selectAllBtnText: {
    fontSize: s(12),
    fontWeight: '600',
    color: COLOR_TEXT_MUTED,
    includeFontPadding: false,
  },
  selectAllBtnTextActive: {
    color: COLOR_MAROON,
    fontWeight: '700',
  },
  historyCountText: {
    fontSize: s(12),
    color: COLOR_TEXT_MUTED,
    fontWeight: '500',
    includeFontPadding: false,
  },

  /* ================= GROUPED LIST / INSET GROUPED LIST ================= */
  groupedListContainer: {
    backgroundColor: '#FFFFFF',
    borderRadius: s(16),
    paddingVertical: s(4),
    paddingHorizontal: s(6),
    borderWidth: 1,
    borderColor: '#F1F5F9',
    shadowColor: '#64748B',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.05,
    shadowRadius: 8,
    elevation: 2,
  },
  listItemRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: s(12),
    paddingHorizontal: s(10),
    borderRadius: s(10),
  },
  listItemRowSelected: {
    backgroundColor: '#FFF7F8',
  },
  listDivider: {
    height: 1,
    backgroundColor: '#F1F5F9',
    marginHorizontal: s(8),
  },
  checkboxTouch: {
    marginRight: s(6),
    padding: s(2),
  },
  flaskAvatar: {
    width: s(36),
    height: s(36),
    borderRadius: s(18),
    backgroundColor: '#FDE8EC',
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: s(10),
  },
  avatarLunas: {
    backgroundColor: '#EAF8EC',
  },
  avatarDibebaskan: {
    backgroundColor: '#F3E8FF',
  },
  cardInfoCol: {
    flex: 1,
    paddingRight: s(8),
  },
  cardTitle: {
    fontSize: s(13),
    fontWeight: '700',
    color: COLOR_TEXT_DARK,
    marginBottom: s(2),
    includeFontPadding: false,
  },
  cardSubtitle: {
    fontSize: s(11.5),
    color: COLOR_TEXT_MUTED,
    fontWeight: '500',
    includeFontPadding: false,
  },
  cardDateText: {
    fontSize: s(11),
    color: '#94A3B8',
    marginTop: s(2),
    includeFontPadding: false,
  },
  cardRightCol: {
    alignItems: 'flex-end',
    justifyContent: 'center',
  },
  cardAmount: {
    fontSize: s(13.5),
    fontWeight: '700',
    color: COLOR_TEXT_DARK,
    marginBottom: s(4),
    includeFontPadding: false,
  },

  /* ================= STATUS BADGES ================= */
  statusBadge: {
    paddingVertical: s(3),
    paddingHorizontal: s(8),
    borderRadius: s(10),
    alignItems: 'center',
    justifyContent: 'center',
  },
  statusBadgeText: {
    fontSize: s(10.5),
    fontWeight: '700',
    includeFontPadding: false,
  },
  statusBadgeUnpaid: {
    backgroundColor: '#FEE2E2',
  },
  statusBadgeTextUnpaid: {
    color: '#DC2626',
  },
  statusBadgePending: {
    backgroundColor: '#FEF5E7',
  },
  statusBadgeTextPending: {
    color: '#D97706',
  },
  statusBadgeLunas: {
    backgroundColor: '#EAF8EC',
  },
  statusBadgeTextLunas: {
    color: '#16A34A',
  },
  statusBadgeDibebaskan: {
    backgroundColor: '#F3E8FF',
  },
  statusBadgeTextDibebaskan: {
    color: '#9333EA',
  },

  /* ================= EMPTY STATE ================= */
  emptyContainer: {
    backgroundColor: '#FFFFFF',
    borderRadius: s(16),
    padding: s(24),
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: s(12),
    borderWidth: 1,
    borderColor: '#F1F5F9',
    shadowColor: '#64748B',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.05,
    shadowRadius: 8,
    elevation: 2,
  },
  emptyTitle: {
    fontSize: s(15.5),
    fontWeight: '700',
    color: COLOR_TEXT_DARK,
    marginTop: s(10),
    marginBottom: s(4),
    includeFontPadding: false,
  },
  emptySubtitle: {
    fontSize: s(12),
    color: COLOR_TEXT_MUTED,
    textAlign: 'center',
    lineHeight: s(17),
    includeFontPadding: false,
  },

  /* ================= MODAL DETAIL DENDA ================= */
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.45)',
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: s(20),
  },
  modalCard: {
    width: '100%',
    backgroundColor: '#FFFFFF',
    borderRadius: s(18),
    padding: s(18),
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.16,
    shadowRadius: 14,
    elevation: 8,
  },
  modalHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingBottom: s(12),
    borderBottomWidth: 1,
    borderBottomColor: '#F1F5F9',
    marginBottom: s(12),
  },
  modalTitleWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: s(6),
  },
  modalTitle: {
    fontSize: s(15.5),
    fontWeight: '700',
    color: COLOR_MAROON,
    includeFontPadding: false,
  },
  modalCloseBtn: {
    padding: s(4),
  },
  modalContent: {
    gap: s(10),
  },
  detailRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    gap: s(10),
  },
  detailRowBorder: {
    paddingTop: s(8),
    borderTopWidth: 1,
    borderTopColor: '#F1F5F9',
  },
  detailLabelCol: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: s(6),
    width: s(120),
  },
  detailLabel: {
    fontSize: s(12),
    color: COLOR_TEXT_MUTED,
    fontWeight: '500',
    includeFontPadding: false,
  },
  detailValue: {
    flex: 1,
    fontSize: s(12.5),
    fontWeight: '600',
    color: COLOR_TEXT_DARK,
    textAlign: 'right',
    includeFontPadding: false,
  },
  detailValueAmount: {
    flex: 1,
    fontSize: s(15),
    fontWeight: '800',
    color: COLOR_MAROON,
    textAlign: 'right',
    includeFontPadding: false,
  },
  detailRowStatus: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: s(4),
  },
  modalBayarSingleBtn: {
    backgroundColor: COLOR_MAROON,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: s(6),
    paddingVertical: s(10),
    borderRadius: s(12),
    marginTop: s(10),
  },
  modalBayarSingleBtnText: {
    color: '#FFFFFF',
    fontSize: s(13.5),
    fontWeight: '700',
    includeFontPadding: false,
  },
  modalPendingInfoBox: {
    backgroundColor: '#FEF5E7',
    borderRadius: s(10),
    padding: s(10),
    flexDirection: 'row',
    alignItems: 'center',
    gap: s(8),
    marginTop: s(6),
  },
  modalPendingInfoText: {
    flex: 1,
    fontSize: s(11.5),
    color: '#B45309',
    fontWeight: '500',
  },
  modalSettledInfoBox: {
    backgroundColor: '#F8FAFC',
    borderRadius: s(10),
    padding: s(10),
    flexDirection: 'row',
    alignItems: 'center',
    gap: s(8),
    marginTop: s(6),
  },
  modalSettledInfoText: {
    flex: 1,
    fontSize: s(11.5),
    fontWeight: '600',
  },
});
