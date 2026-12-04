import { BatikBackground } from "@/components/common/batik-background";
import { useAuth } from "@/context/auth-context";
import { useSessionContext } from "@/context/session-context";
import {
  getDisplayedFineTotal,
  resolveSinglePayableFine,
  toggleSingleFineSelection,
} from "@/features/payment/fine-selection";
import {
  chargeFinePayment,
  openMidtransSnap,
} from "@/features/payment/payment-api";
import type { PaymentDoc } from "@/features/payment/types";
import { subscribeToCollection } from "@/services/firestore-service";
import {
  EMPTY_VALUE,
  findMyAttendance,
  getClassTitle,
  getMeetingLabel,
  getOnTimeDeadline,
} from "@/features/praktikan/session-display";
import { pickCourseIcon } from "@/utils/course-icon";
import type { FineItem } from "@/types";
import { Ionicons } from "@expo/vector-icons";
import { Stack, useLocalSearchParams, useRouter, type Href } from "expo-router";
import { StatusBar } from "expo-status-bar";
import React, { useEffect, useMemo, useState } from "react";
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
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

const { width: SCREEN_WIDTH } = Dimensions.get("window");
const SCALE = Math.min(Math.max(SCREEN_WIDTH / 402, 0.85), 1.25);
const s = (val: number) => Math.round(val * SCALE);

// Color tokens matching modern brand system
const COLOR_BG = "#FFFFFF";
const COLOR_MAROON = "#64102A";
const COLOR_BUTTON = "#791636";
const COLOR_TEXT_DARK = "#1E293B";
const COLOR_TEXT_MUTED = "#64748B";

type TabType = "tagihan" | "riwayat";

const isFineUnpaid = (status: FineItem["status"]) =>
  status === "unpaid" || status === "BELUM_DIBAYAR";
const isFinePending = (status: FineItem["status"]) =>
  status === "pending" || status === "MENUNGGU";
const isFinePaid = (status: FineItem["status"]) =>
  status === "paid" || status === "LUNAS";
const isFineWaived = (status: FineItem["status"]) =>
  status === "waived" || status === "DIBEBASKAN";

function formatRupiah(amount: number) {
  return `Rp${amount.toLocaleString("id-ID")}`;
}

const MONTH_SHORT_INDO = ["Jan", "Feb", "Mar", "Apr", "Mei", "Jun", "Jul", "Agu", "Sep", "Okt", "Nov", "Des"];
const WIB_OFFSET_MS = 7 * 60 * 60 * 1000;

/** "4 Des 2026, 10:05 WIB" dari timestamp ISO; kosong bila tidak valid. */
function formatDateTimeWib(value?: string | null) {
  if (!value) return "";
  const ms = new Date(value).getTime();
  if (!Number.isFinite(ms)) return "";
  const iso = new Date(ms + WIB_OFFSET_MS).toISOString();
  const [year, month, day] = iso.slice(0, 10).split("-").map(Number);
  return `${day} ${MONTH_SHORT_INDO[month - 1]} ${year}, ${iso.slice(11, 16)} WIB`;
}

/** "Sen, 4 Des 2026" dari "YYYY-MM-DD" (schedule.date, WIB). */
function formatDateKey(dateKey?: string) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateKey ?? "");
  if (!match) return "";
  const date = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])));
  const day = ["Min", "Sen", "Sel", "Rab", "Kam", "Jum", "Sab"][date.getUTCDay()];
  return `${day}, ${Number(match[3])} ${MONTH_SHORT_INDO[Number(match[2]) - 1]} ${match[1]}`;
}

/** Field yang memang ada di dokumen fines tetapi belum tercantum di tipe FineDoc. */
type FineWithSettlement = FineItem & { waivedAt?: string };

/** Data tampilan denda hasil gabungan fine + sesi + schedule + attendance + payment. */
interface FineDisplay {
  title: string;
  meetingText: string;
  sessionText: string;
  toleranceText: string;
  checkInText: string;
  settledText: string;
}

export default function PraktikanTagihanScreen() {
  const router = useRouter();
  const safeAreaInsets = useSafeAreaInsets();
  const { fines, sessions, schedules, attendances } = useSessionContext();
  const { profile } = useAuth();
  // ?tab=riwayat membuka tab Riwayat langsung (mis. dari halaman Status Pembayaran)
  const { tab } = useLocalSearchParams<{ tab?: string }>();
  // Tab aktif disimpan di parameter URL agar halaman lain (Status Pembayaran) bisa
  // kembali ke halaman ini sekaligus memilih tabnya lewat router.dismissTo.
  const activeTab: TabType = tab === "riwayat" ? "riwayat" : "tagihan";
  const setActiveTab = (next: TabType) => router.setParams({ tab: next });
  // 1 transaksi Midtrans hanya membayar 1 tagihan
  const [selectedFineId, setSelectedFineId] = useState<string | null>(null);
  const [selectedDetailFine, setSelectedDetailFine] = useState<FineItem | null>(
    null,
  );
  const [refreshing, setRefreshing] = useState(false);
  const [payingFineId, setPayingFineId] = useState<string | null>(null);
  const [paymentHistory, setPaymentHistory] = useState<{
    uid: string;
    items: PaymentDoc[];
    error?: boolean;
  }>();
  const studentId = profile?.id;
  const transactions = useMemo(
    () =>
      paymentHistory?.uid === studentId ? (paymentHistory?.items ?? []) : [],
    [paymentHistory, studentId],
  );
  const historyError =
    paymentHistory?.uid === studentId && paymentHistory?.error;

  useEffect(() => {
    if (!studentId) return;
    return (
      subscribeToCollection<PaymentDoc>(
        "payments",
        (items) => {
          setPaymentHistory({
            uid: studentId,
            items: items.sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
          });
        },
        () => setPaymentHistory({ uid: studentId, items: [], error: true }),
        { field: "studentId", value: studentId },
      ) ?? undefined
    );
  }, [studentId]);

  // Ambil denda milik praktikan yang sedang login dari database (field pemilik: studentId)
  const myFines = useMemo(() => {
    if (!profile) return [];
    return fines.filter((f) => f.studentId === profile.id);
  }, [fines, profile]);

  // Dokumen fines tidak menyimpan judul/sesi/jam check-in: gabungkan dengan sesi,
  // schedule, attendance, dan payment agar tampilan sama dengan data asprak.
  const getFineDisplay = useMemo(() => {
    return (fine: FineItem): FineDisplay => {
      const session = sessions.find((item) => item.id === fine.sessionId);
      const schedule = session
        ? schedules.find((item) => item.id === session.scheduleId)
        : undefined;
      const title = getClassTitle(schedule, "Denda praktikum");
      const meetingText = getMeetingLabel(
        schedule?.sessionNumber ?? session?.sessionNumber,
      );
      const dateText = formatDateKey(schedule?.date);
      const timeText = schedule?.startTime
        ? `${schedule.startTime}${schedule.endTime ? `–${schedule.endTime}` : ""}`
        : "";
      const sessionText =
        [meetingText !== EMPTY_VALUE ? meetingText : "", dateText, timeText]
          .filter(Boolean)
          .join(" • ") || EMPTY_VALUE;

      const grace = session?.snapshot?.gracePeriodMinutes;
      const deadline = getOnTimeDeadline(schedule?.startTime, grace ?? 0);
      const toleranceText =
        typeof grace === "number" && deadline !== EMPTY_VALUE
          ? `${deadline} WIB (${grace} menit)`
          : EMPTY_VALUE;

      const attendance = findMyAttendance(attendances, fine.sessionId, fine.studentId);
      const checkInTime = formatDateTimeWib(attendance?.checkedInAt);
      const lateMinutes = Math.max(0, Math.round(attendance?.lateMinutes ?? 0));
      const checkInText = checkInTime
        ? `${checkInTime}${lateMinutes > 0 ? ` (terlambat ${lateMinutes} menit)` : ""}`
        : EMPTY_VALUE;

      const settlement = fine as FineWithSettlement;
      const successPayment = transactions.find(
        (p) => p.fineId === fine.id && p.status === "success",
      );
      const settledText = formatDateTimeWib(
        isFineWaived(fine.status)
          ? settlement.waivedAt
          : fine.paidAt ?? successPayment?.settledAt,
      );

      return { title, meetingText, sessionText, toleranceText, checkInText, settledText };
    };
  }, [sessions, schedules, attendances, transactions]);

  const selectedDetailDisplay = selectedDetailFine
    ? getFineDisplay(selectedDetailFine)
    : null;

  // Filter tagihan aktif (Belum dibayar & Menunggu)
  const activeFines = useMemo(() => {
    return myFines.filter(
      (f) => isFineUnpaid(f.status) || isFinePending(f.status),
    );
  }, [myFines]);

  // Filter riwayat tagihan (Lunas & Dibebaskan)
  const historyFines = useMemo(() => {
    const paidFineIds = new Set(
      transactions.filter((p) => p.status === "success").map((p) => p.fineId),
    );
    return myFines.filter(
      (f) =>
        isFineWaived(f.status) ||
        (isFinePaid(f.status) && !paidFineIds.has(f.id)),
    );
  }, [myFines, transactions]);

  // Tagihan yang murni BELUM_DIBAYAR (bisa dipilih untuk dibayar)
  const payableFines = useMemo(() => {
    return myFines.filter((f) => isFineUnpaid(f.status));
  }, [myFines]);

  // Total tagihan belum dibayar (jika ada 1 tagihan terpilih, tampilkan nominalnya; jika belum ada, tampilkan total)
  const { selectedFine, totalAmount: totalUnpaidAmount } = useMemo(
    () => getDisplayedFineTotal(payableFines, selectedFineId),
    [payableFines, selectedFineId],
  );

  const onRefresh = () => {
    setRefreshing(true);
    setTimeout(() => {
      setRefreshing(false);
    }, 600);
  };

  // Toggle pemilihan tunggal (1 transaksi hanya membayar 1 tagihan)
  const handleToggleSelectFine = (id: string) => {
    setSelectedFineId((prev) => toggleSingleFineSelection(prev, id));
  };

  /** Buka halaman Status Pembayaran untuk satu tagihan (status diperbarui real-time di sana). */
  const openPaymentStatus = (fineId: string) => {
    setSelectedDetailFine(null);
    router.push(`/praktikan/status-pembayaran?fineId=${encodeURIComponent(fineId)}` as Href);
  };

  const startFinePayment = async (item: FineItem) => {
    if (payingFineId) return;
    setPayingFineId(item.id);
    try {
      const payment = await chargeFinePayment({ fineId: item.id });
      await openMidtransSnap(payment.redirectUrl);
      // Setelah halaman Midtrans ditutup, tampilkan status pembayaran tagihan ini
      openPaymentStatus(item.id);
    } catch (error) {
      Alert.alert(
        "Pembayaran gagal dibuka",
        error instanceof Error
          ? error.message
          : "Terjadi kesalahan saat memulai pembayaran.",
      );
    } finally {
      setPayingFineId(null);
    }
  };

  /**
   * Lanjutkan transaksi yang masih menunggu: buka lagi halaman Midtrans dari transaksi
   * yang sudah ada (bukan membuat transaksi baru, yang akan ditolak server selama masih pending),
   * lalu tampilkan halaman Status Pembayaran.
   */
  const continuePendingPayment = async (item: FineItem) => {
    const pending = transactions.find(
      (p) => p.fineId === item.id && p.status === "pending",
    );
    if (pending?.redirectUrl) {
      try {
        await openMidtransSnap(pending.redirectUrl);
      } catch (error) {
        Alert.alert(
          "Halaman pembayaran gagal dibuka",
          error instanceof Error ? error.message : "Coba lagi beberapa saat.",
        );
        return;
      }
    }
    openPaymentStatus(item.id);
  };

  // 1. Bayar Tagihan Terpilih (1 transaksi = 1 fine)
  const handleBayarTerpilih = () => {
    if (payableFines.length === 0) {
      Alert.alert(
        "Informasi Tagihan",
        "Tidak ada tagihan yang perlu dibayar saat ini",
      );
      return;
    }

    const targetFine = resolveSinglePayableFine(payableFines, selectedFineId);
    if (!targetFine) {
      Alert.alert(
        "Pilih satu tagihan",
        "Pembayaran Midtrans dilakukan per satu tagihan. Pilih satu denda terlebih dahulu, lalu tekan Bayar.",
      );
      return;
    }

    const targetDisplay = getFineDisplay(targetFine);
    Alert.alert(
      "Konfirmasi Pembayaran Denda",
      `Lakukan pembayaran untuk ${targetDisplay.title} (${targetDisplay.meetingText}) sebesar ${formatRupiah(targetFine.amount)}?`,
      [
        { text: "Batal", style: "cancel" },
        {
          text: "Bayar Sekarang",
          style: "default",
          onPress: async () => {
            await startFinePayment(targetFine);
          },
        },
      ],
    );
  };

  // 2. Bayar Satu-satu (di Dalam Detail Box)
  const handleBayarSingle = (item: FineItem) => {
    const display = getFineDisplay(item);
    Alert.alert(
      "Konfirmasi Pembayaran",
      `Bayar denda ${display.title} (${display.meetingText}) sebesar ${formatRupiah(item.amount)}?`,
      [
        { text: "Batal", style: "cancel" },
        {
          text: "Bayar",
          style: "default",
          onPress: async () => {
            await startFinePayment(item);
          },
        },
      ],
    );
  };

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
            activeTab === "tagihan" && styles.tabButtonActive,
          ]}
          onPress={() => setActiveTab("tagihan")}
          activeOpacity={0.8}
        >
          <Text
            style={[
              styles.tabButtonText,
              activeTab === "tagihan" && styles.tabButtonTextActive,
            ]}
          >
            Tagihan
          </Text>
        </TouchableOpacity>

        <TouchableOpacity
          style={[
            styles.tabButton,
            activeTab === "riwayat" && styles.tabButtonActive,
          ]}
          onPress={() => setActiveTab("riwayat")}
          activeOpacity={0.8}
        >
          <Text
            style={[
              styles.tabButtonText,
              activeTab === "riwayat" && styles.tabButtonTextActive,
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
        {/* ================= 3. TAB 1: TAGIHAN AKTIF ================= */}
        {activeTab === "tagihan" && (
          <View style={styles.contentContainer}>
            {/* Banner Card: Total Tagihan Belum Dibayar + Tombol Bayar Semua */}
            <View style={styles.summaryBannerCard}>
              <View style={styles.summaryLeftCol}>
                <View style={styles.coinsIconWrap}>
                  <Ionicons name="wallet" size={24} color={COLOR_MAROON} />
                </View>
                <View style={styles.summaryTextWrap}>
                  <Text style={styles.summaryLabel}>
                    {selectedFine ? "Tagihan Terpilih" : "Total Tagihan"}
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
                onPress={handleBayarTerpilih}
                activeOpacity={0.85}
                disabled={payableFines.length === 0}
              >
                <Text style={styles.bayarSemuaBtnText}>Bayar</Text>
              </TouchableOpacity>
            </View>

            {/* Section Header: Daftar Denda (Pemilihan Tunggal) */}
            <View style={styles.sectionHeaderRow}>
              <View style={styles.sectionTitleLeft}>
                <Ionicons
                  name="receipt-outline"
                  size={18}
                  color={COLOR_MAROON}
                />
                <Text style={styles.sectionTitle}>Daftar Denda</Text>
              </View>

              {payableFines.length > 1 && (
                <Text style={styles.selectAllBtnText}>Pilih 1 tagihan</Text>
              )}
            </View>

            {/* List Denda Aktif (Divided List tanpa border) */}
            {activeFines.length === 0 ? (
              <View style={styles.emptyContainer}>
                <Ionicons
                  name="checkmark-circle-outline"
                  size={48}
                  color="#16A34A"
                />
                <Text style={styles.emptyTitle}>Semua Tagihan Lunas</Text>
                <Text style={styles.emptySubtitle}>
                  Tidak ada tagihan denda keterlambatan yang aktif saat ini.
                </Text>
              </View>
            ) : (
              <View style={styles.groupedListContainer}>
                {activeFines.map((item, index) => {
                  const isPayable = isFineUnpaid(item.status);
                  const isSelected = selectedFine?.id === item.id;
                  const isLast = index === activeFines.length - 1;
                  const display = getFineDisplay(item);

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
                        {/* Radio Pemilihan Tunggal */}
                        {isPayable && (
                          <TouchableOpacity
                            style={styles.checkboxTouch}
                            onPress={() => handleToggleSelectFine(item.id)}
                            hitSlop={{
                              top: 12,
                              bottom: 12,
                              left: 12,
                              right: 12,
                            }}
                          >
                            <Ionicons
                              name={
                                isSelected
                                  ? "radio-button-on"
                                  : "radio-button-off"
                              }
                              size={20}
                              color={isSelected ? COLOR_MAROON : "#CBD5E1"}
                            />
                          </TouchableOpacity>
                        )}

                        {/* Flask Avatar */}
                        <View style={styles.flaskAvatar}>
                          <Ionicons
                            name={pickCourseIcon(display.title)}
                            size={19}
                            color={COLOR_MAROON}
                          />
                        </View>

                        {/* Info Tengah */}
                        <View style={styles.cardInfoCol}>
                          <Text style={styles.cardTitle} numberOfLines={1}>
                            {display.title}
                          </Text>
                          <Text style={styles.cardSubtitle} numberOfLines={1}>
                            {display.meetingText}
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
                              {isFineUnpaid(item.status)
                                ? "Belum Dibayar"
                                : "Menunggu"}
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
        {activeTab === "riwayat" && (
          <View style={styles.contentContainer}>
            {/* Section Header */}
            <View style={styles.sectionHeaderRow}>
              <View style={styles.sectionTitleLeft}>
                <Ionicons
                  name="calendar-outline"
                  size={18}
                  color={COLOR_MAROON}
                />
                <Text style={styles.sectionTitle}>Riwayat Pembayaran</Text>
              </View>

              <Text style={styles.historyCountText}>
                {historyFines.length + transactions.length} Riwayat
              </Text>
            </View>

            {/* List Riwayat (Divided List tanpa border dan tanpa icon) */}
            {historyError && (
              <Text style={styles.emptySubtitle}>
                Riwayat transaksi belum bisa dimuat.
              </Text>
            )}
            {transactions.length > 0 && (
              <View style={styles.groupedListContainer}>
                {transactions.map((payment) => (
                  <TouchableOpacity
                    key={payment.id}
                    style={styles.listItemRow}
                    onPress={() => openPaymentStatus(payment.fineId)}
                    activeOpacity={0.7}
                  >
                    <View style={styles.cardInfoCol}>
                      <Text style={styles.cardTitle}>
                        {(() => {
                          const fine = myFines.find((item) => item.id === payment.fineId);
                          return fine ? getFineDisplay(fine).title : "Pembayaran denda";
                        })()}
                      </Text>
                      <Text style={styles.cardSubtitle} numberOfLines={1}>
                        {payment.orderId}
                      </Text>
                      <Text style={styles.cardDateText}>
                        {new Date(
                          payment.settledAt ?? payment.createdAt,
                        ).toLocaleString("id-ID")}
                      </Text>
                    </View>
                    <View style={styles.cardRightCol}>
                      <Text style={styles.cardAmount}>
                        {formatRupiah(payment.amount)}
                      </Text>
                      <Text style={styles.cardSubtitle}>
                        {payment.status === "success"
                          ? "Lunas"
                          : payment.status === "failed"
                            ? "Gagal atau kedaluwarsa"
                            : "Menunggu"}
                      </Text>
                    </View>
                  </TouchableOpacity>
                ))}
              </View>
            )}
            {!historyError &&
            transactions.length === 0 &&
            historyFines.length === 0 ? (
              <View style={styles.emptyContainer}>
                <Ionicons name="time-outline" size={48} color="#94A3B8" />
                <Text style={styles.emptyTitle}>
                  Belum Ada Riwayat Pembayaran
                </Text>
                <Text style={styles.emptySubtitle}>
                  Transaksi Midtrans dan tagihan yang dibebaskan akan tersimpan
                  di sini.
                </Text>
              </View>
            ) : historyFines.length > 0 ? (
              <View style={styles.groupedListContainer}>
                {historyFines.map((item, index) => {
                  const isLast = index === historyFines.length - 1;
                  const display = getFineDisplay(item);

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
                            {display.title}
                          </Text>
                          <Text style={styles.cardSubtitle} numberOfLines={1}>
                            {display.meetingText}
                          </Text>
                          {display.settledText ? (
                            <Text style={styles.cardDateText}>
                              {display.settledText}
                            </Text>
                          ) : null}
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
                              {isFinePaid(item.status) ? "Lunas" : "Dibebaskan"}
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
          <View style={styles.modalCard} onStartShouldSetResponder={() => true}>
            {/* Header Modal */}
            <View style={styles.modalHeaderRow}>
              <View style={styles.modalTitleWrap}>
                <Ionicons
                  name="information-circle-outline"
                  size={20}
                  color={COLOR_MAROON}
                />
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
            {selectedDetailFine && selectedDetailDisplay && (
              <View style={styles.modalContent}>
                {/* Row Kelas */}
                <View style={styles.detailRow}>
                  <View style={styles.detailLabelCol}>
                    <Ionicons
                      name="school-outline"
                      size={16}
                      color={COLOR_TEXT_MUTED}
                    />
                    <Text style={styles.detailLabel}>Kelas</Text>
                  </View>
                  <Text style={styles.detailValue} numberOfLines={2}>
                    {selectedDetailDisplay.title}
                  </Text>
                </View>

                {/* Row Sesi */}
                <View style={styles.detailRow}>
                  <View style={styles.detailLabelCol}>
                    <Ionicons
                      name="flask-outline"
                      size={16}
                      color={COLOR_TEXT_MUTED}
                    />
                    <Text style={styles.detailLabel}>Sesi</Text>
                  </View>
                  <Text style={styles.detailValue} numberOfLines={2}>
                    {selectedDetailDisplay.sessionText}
                  </Text>
                </View>

                {/* Row Batas Toleransi */}
                <View style={styles.detailRow}>
                  <View style={styles.detailLabelCol}>
                    <Ionicons
                      name="time-outline"
                      size={16}
                      color={COLOR_TEXT_MUTED}
                    />
                    <Text style={styles.detailLabel}>Batas Toleransi</Text>
                  </View>
                  <Text style={styles.detailValue}>
                    {selectedDetailDisplay.toleranceText}
                  </Text>
                </View>

                {/* Row Waktu Check-in */}
                <View style={styles.detailRow}>
                  <View style={styles.detailLabelCol}>
                    <Ionicons
                      name="calendar-outline"
                      size={16}
                      color={COLOR_TEXT_MUTED}
                    />
                    <Text style={styles.detailLabel}>Waktu Check-in</Text>
                  </View>
                  <Text style={[styles.detailValue, { color: "#DC2626" }]}>
                    {selectedDetailDisplay.checkInText}
                  </Text>
                </View>

                {/* Row Alasan */}
                <View style={styles.detailRow}>
                  <View style={styles.detailLabelCol}>
                    <Ionicons
                      name="document-text-outline"
                      size={16}
                      color={COLOR_TEXT_MUTED}
                    />
                    <Text style={styles.detailLabel}>Alasan</Text>
                  </View>
                  <Text style={styles.detailValue}>
                    {selectedDetailFine.reason || EMPTY_VALUE}
                  </Text>
                </View>

                {/* Row Nominal Denda */}
                <View style={[styles.detailRow, styles.detailRowBorder]}>
                  <View style={styles.detailLabelCol}>
                    <Ionicons
                      name="cash-outline"
                      size={16}
                      color={COLOR_TEXT_MUTED}
                    />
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
                        ? "Belum Dibayar"
                        : isFinePending(selectedDetailFine.status)
                          ? "Menunggu Verifikasi"
                          : isFinePaid(selectedDetailFine.status)
                            ? "Lunas"
                            : "Dibebaskan"}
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
                      <Text style={styles.modalPendingInfoText}>
                        Menunggu konfirmasi Midtrans
                      </Text>
                    </View>
                    <TouchableOpacity
                      style={styles.modalBayarSingleBtn}
                      onPress={() => void continuePendingPayment(selectedDetailFine)}
                      disabled={Boolean(payingFineId)}
                    >
                      <Text style={styles.modalBayarSingleBtnText}>
                        Lanjutkan pembayaran
                      </Text>
                    </TouchableOpacity>
                  </>
                ) : (
                  <View style={styles.modalSettledInfoBox}>
                    <Ionicons
                      name="checkmark-circle"
                      size={16}
                      color={
                        isFinePaid(selectedDetailFine.status)
                          ? "#16A34A"
                          : "#9333EA"
                      }
                    />
                    <Text
                      style={[
                        styles.modalSettledInfoText,
                        {
                          color: isFinePaid(selectedDetailFine.status)
                            ? "#16A34A"
                            : "#9333EA",
                        },
                      ]}
                    >
                      {isFinePaid(selectedDetailFine.status)
                        ? selectedDetailDisplay.settledText
                          ? `Telah dibayar pada ${selectedDetailDisplay.settledText}`
                          : "Denda telah dibayar."
                        : selectedDetailDisplay.settledText
                          ? `Denda dibebaskan pada ${selectedDetailDisplay.settledText}.`
                          : "Denda telah dibebaskan oleh otoritas laboratorium."}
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
    width: "100%",
    backgroundColor: COLOR_MAROON,
    paddingHorizontal: s(16),
    paddingBottom: s(18),
    position: "relative",
    overflow: "hidden",
  },
  headerContentRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  backButton: {
    padding: s(6),
    borderRadius: s(12),
  },
  headerTitle: {
    fontSize: s(17),
    fontWeight: "700",
    color: "#FFFFFF",
    textAlign: "center",
    includeFontPadding: false,
  },
  headerRightPlaceholder: {
    width: s(36),
  },

  /* ================= 2. TAB SWITCHER ================= */
  tabSwitcherContainer: {
    flexDirection: "row",
    marginHorizontal: s(16),
    marginTop: s(14),
    marginBottom: s(6),
    backgroundColor: "#F8FAFC",
    borderRadius: s(24),
    padding: s(4),
    borderWidth: 1,
    borderColor: "#E2E8F0",
  },
  tabButton: {
    flex: 1,
    paddingVertical: s(8),
    borderRadius: s(20),
    alignItems: "center",
    justifyContent: "center",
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
    fontWeight: "600",
    color: COLOR_MAROON,
    includeFontPadding: false,
  },
  tabButtonTextActive: {
    color: "#FFFFFF",
    fontWeight: "700",
  },

  /* ================= 3. CONTENT CONTAINER ================= */
  contentContainer: {
    marginTop: s(8),
    paddingHorizontal: s(16),
  },

  /* ================= BANNER CARD: TOTAL TAGIHAN ================= */
  summaryBannerCard: {
    backgroundColor: "#FDF2F4",
    borderWidth: 1,
    borderColor: "#F7D7DC",
    borderRadius: s(16),
    padding: s(14),
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: s(14),
    shadowColor: COLOR_MAROON,
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.05,
    shadowRadius: 6,
    elevation: 1,
  },
  summaryLeftCol: {
    flexDirection: "row",
    alignItems: "center",
    flex: 1,
    gap: s(10),
  },
  coinsIconWrap: {
    width: s(40),
    height: s(40),
    borderRadius: s(20),
    backgroundColor: "#FCE7EA",
    alignItems: "center",
    justifyContent: "center",
  },
  summaryTextWrap: {
    flex: 1,
  },
  summaryLabel: {
    fontSize: s(11.5),
    fontWeight: "600",
    color: COLOR_TEXT_MUTED,
    marginBottom: s(2),
    includeFontPadding: false,
  },
  summaryAmount: {
    fontSize: s(17),
    fontWeight: "800",
    color: COLOR_TEXT_DARK,
    includeFontPadding: false,
  },
  bayarSemuaBtn: {
    backgroundColor: COLOR_BUTTON,
    paddingVertical: s(8),
    paddingHorizontal: s(14),
    borderRadius: s(12),
    alignItems: "center",
    justifyContent: "center",
  },
  bayarSemuaBtnDisabled: {
    backgroundColor: "#CBD5E1",
  },
  bayarSemuaBtnText: {
    color: "#FFFFFF",
    fontSize: s(12.5),
    fontWeight: "700",
    includeFontPadding: false,
  },

  /* ================= SECTION HEADER ================= */
  sectionHeaderRow: {
    height: s(36),
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: s(10),
    paddingHorizontal: s(2),
  },
  sectionTitleLeft: {
    flexDirection: "row",
    alignItems: "center",
    gap: s(6),
  },
  sectionTitle: {
    fontSize: s(15),
    fontWeight: "700",
    color: COLOR_MAROON,
    includeFontPadding: false,
  },
  selectAllBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: s(5),
    paddingVertical: s(4),
    paddingHorizontal: s(8),
  },
  selectAllBtnText: {
    fontSize: s(12),
    fontWeight: "600",
    color: COLOR_TEXT_MUTED,
    includeFontPadding: false,
  },
  selectAllBtnTextActive: {
    color: COLOR_MAROON,
    fontWeight: "700",
  },
  historyCountText: {
    fontSize: s(12),
    color: COLOR_TEXT_MUTED,
    fontWeight: "500",
    includeFontPadding: false,
  },

  /* ================= GROUPED LIST / INSET GROUPED LIST ================= */
  groupedListContainer: {
    backgroundColor: "#FFFFFF",
    borderRadius: s(16),
    paddingVertical: s(4),
    paddingHorizontal: s(6),
    borderWidth: 1,
    borderColor: "#F1F5F9",
    shadowColor: "#64748B",
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.05,
    shadowRadius: 8,
    elevation: 2,
  },
  listItemRow: {
    flexDirection: "row",
    alignItems: "center",
    paddingVertical: s(12),
    paddingHorizontal: s(10),
    borderRadius: s(10),
  },
  listItemRowSelected: {
    backgroundColor: "#FFF7F8",
  },
  listDivider: {
    height: 1,
    backgroundColor: "#F1F5F9",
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
    backgroundColor: "#FDE8EC",
    alignItems: "center",
    justifyContent: "center",
    marginRight: s(10),
  },
  avatarLunas: {
    backgroundColor: "#EAF8EC",
  },
  avatarDibebaskan: {
    backgroundColor: "#F3E8FF",
  },
  cardInfoCol: {
    flex: 1,
    paddingRight: s(8),
  },
  cardTitle: {
    fontSize: s(13),
    fontWeight: "700",
    color: COLOR_TEXT_DARK,
    marginBottom: s(2),
    includeFontPadding: false,
  },
  cardSubtitle: {
    fontSize: s(11.5),
    color: COLOR_TEXT_MUTED,
    fontWeight: "500",
    includeFontPadding: false,
  },
  cardDateText: {
    fontSize: s(11),
    color: "#94A3B8",
    marginTop: s(2),
    includeFontPadding: false,
  },
  cardRightCol: {
    alignItems: "flex-end",
    justifyContent: "center",
  },
  cardAmount: {
    fontSize: s(13.5),
    fontWeight: "700",
    color: COLOR_TEXT_DARK,
    marginBottom: s(4),
    includeFontPadding: false,
  },

  /* ================= STATUS BADGES ================= */
  statusBadge: {
    paddingVertical: s(3),
    paddingHorizontal: s(8),
    borderRadius: s(10),
    alignItems: "center",
    justifyContent: "center",
  },
  statusBadgeText: {
    fontSize: s(10.5),
    fontWeight: "700",
    includeFontPadding: false,
  },
  statusBadgeUnpaid: {
    backgroundColor: "#FEE2E2",
  },
  statusBadgeTextUnpaid: {
    color: "#DC2626",
  },
  statusBadgePending: {
    backgroundColor: "#FEF5E7",
  },
  statusBadgeTextPending: {
    color: "#D97706",
  },
  statusBadgeLunas: {
    backgroundColor: "#EAF8EC",
  },
  statusBadgeTextLunas: {
    color: "#16A34A",
  },
  statusBadgeDibebaskan: {
    backgroundColor: "#F3E8FF",
  },
  statusBadgeTextDibebaskan: {
    color: "#9333EA",
  },

  /* ================= EMPTY STATE ================= */
  emptyContainer: {
    backgroundColor: "#FFFFFF",
    borderRadius: s(16),
    padding: s(24),
    alignItems: "center",
    justifyContent: "center",
    marginTop: s(12),
    borderWidth: 1,
    borderColor: "#F1F5F9",
    shadowColor: "#64748B",
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.05,
    shadowRadius: 8,
    elevation: 2,
  },
  emptyTitle: {
    fontSize: s(15.5),
    fontWeight: "700",
    color: COLOR_TEXT_DARK,
    marginTop: s(10),
    marginBottom: s(4),
    includeFontPadding: false,
  },
  emptySubtitle: {
    fontSize: s(12),
    color: COLOR_TEXT_MUTED,
    textAlign: "center",
    lineHeight: s(17),
    includeFontPadding: false,
  },

  /* ================= MODAL DETAIL DENDA ================= */
  modalOverlay: {
    flex: 1,
    backgroundColor: "rgba(0, 0, 0, 0.45)",
    justifyContent: "center",
    alignItems: "center",
    paddingHorizontal: s(20),
  },
  modalCard: {
    width: "100%",
    backgroundColor: "#FFFFFF",
    borderRadius: s(18),
    padding: s(18),
    shadowColor: "#000000",
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.16,
    shadowRadius: 14,
    elevation: 8,
  },
  modalHeaderRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingBottom: s(12),
    borderBottomWidth: 1,
    borderBottomColor: "#F1F5F9",
    marginBottom: s(12),
  },
  modalTitleWrap: {
    flexDirection: "row",
    alignItems: "center",
    gap: s(6),
  },
  modalTitle: {
    fontSize: s(15.5),
    fontWeight: "700",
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
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "flex-start",
    gap: s(10),
  },
  detailRowBorder: {
    paddingTop: s(8),
    borderTopWidth: 1,
    borderTopColor: "#F1F5F9",
  },
  detailLabelCol: {
    flexDirection: "row",
    alignItems: "center",
    gap: s(6),
    width: s(120),
  },
  detailLabel: {
    fontSize: s(12),
    color: COLOR_TEXT_MUTED,
    fontWeight: "500",
    includeFontPadding: false,
  },
  detailValue: {
    flex: 1,
    fontSize: s(12.5),
    fontWeight: "600",
    color: COLOR_TEXT_DARK,
    textAlign: "right",
    includeFontPadding: false,
  },
  detailValueAmount: {
    flex: 1,
    fontSize: s(15),
    fontWeight: "800",
    color: COLOR_MAROON,
    textAlign: "right",
    includeFontPadding: false,
  },
  detailRowStatus: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingVertical: s(4),
  },
  modalBayarSingleBtn: {
    backgroundColor: COLOR_MAROON,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: s(6),
    paddingVertical: s(10),
    borderRadius: s(12),
    marginTop: s(10),
  },
  modalBayarSingleBtnText: {
    color: "#FFFFFF",
    fontSize: s(13.5),
    fontWeight: "700",
    includeFontPadding: false,
  },
  modalPendingInfoBox: {
    backgroundColor: "#FEF5E7",
    borderRadius: s(10),
    padding: s(10),
    flexDirection: "row",
    alignItems: "center",
    gap: s(8),
    marginTop: s(6),
  },
  modalPendingInfoText: {
    flex: 1,
    fontSize: s(11.5),
    color: "#B45309",
    fontWeight: "500",
  },
  modalSettledInfoBox: {
    backgroundColor: "#F8FAFC",
    borderRadius: s(10),
    padding: s(10),
    flexDirection: "row",
    alignItems: "center",
    gap: s(8),
    marginTop: s(6),
  },
  modalSettledInfoText: {
    flex: 1,
    fontSize: s(11.5),
    fontWeight: "600",
  },
});
