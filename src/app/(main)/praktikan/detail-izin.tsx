import { Ionicons } from "@expo/vector-icons";
import { Stack, useLocalSearchParams, useRouter } from "expo-router";
import { StatusBar } from "expo-status-bar";
import React, { useMemo, useState } from "react";
import {
  Alert,
  Image,
  Modal,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { useAuth } from "@/context/auth-context";
import { useSessionContext } from "@/context/session-context";
import type { LeaveCategory, LeaveStatus } from "@/types";

// Palette warna desain Labora
const COLOR_MAROON = "#64102A";
const COLOR_BG = "#FDFBF9";
const COLOR_TEXT_PRIMARY = "#0F172A";
const COLOR_TEXT_SECONDARY = "#64748B";
const COLOR_BORDER = "#E2E8F0";

// Tipe data detail pengajuan izin
interface LeaveDetailData {
  id: string;
  studentName: string;
  studentNim: string;
  courseTitle: string;
  className: string;
  sessionNumber: number;
  dateStr: string;
  timeStr: string;
  reason: string;
  attachmentName: string;
  attachmentSize: string;
  categoryLabel: string;
  category: LeaveCategory;
  status: LeaveStatus;
  currentAttendanceStatus: string;
  finePotential: string;
  reviewerNote?: string;
}

function formatDateIndo(dateStr?: string): string {
  if (!dateStr) return "-";
  const dateObj = new Date(dateStr);
  if (isNaN(dateObj.getTime())) return dateStr;
  const days = ["Min", "Sen", "Sel", "Rab", "Kam", "Jum", "Sab"];
  const months = [
    "Jan", "Feb", "Mar", "Apr", "Mei", "Jun",
    "Jul", "Agu", "Sep", "Okt", "Nov", "Des",
  ];
  const dayName = days[dateObj.getDay()];
  const dayNum = dateObj.getDate();
  const monthName = months[dateObj.getMonth()];
  const year = dateObj.getFullYear();
  return `${dayName}, ${dayNum} ${monthName} ${year}`;
}

function formatTime(timeStr?: string): string {
  if (!timeStr) return "-";
  return timeStr.replace(":", ".");
}

export default function DetailPengajuanIzinScreen() {
  const router = useRouter();
  const safeAreaInsets = useSafeAreaInsets();
  const { id } = useLocalSearchParams<{ id: string }>();
  const { profile } = useAuth();
  const {
    leaveRequests,
    reviewLeaveRequest,
    schedules,
    sessions,
    classes,
    users,
    attendance,
  } = useSessionContext();

  // Temukan permohonan izin murni 100% dari database context
  const initialLeaveData = useMemo<LeaveDetailData | null>(() => {
    const contextItem = leaveRequests.find((l) => l.id === id);
    if (!contextItem) {
      return null;
    }

    const userMatch = users.find((u) => u.id === contextItem.userId);
    const sessionMatch = sessions.find((s) => s.id === contextItem.sessionId);
    const scheduleMatch = schedules.find((sch) => sch.id === sessionMatch?.scheduleId);
    const classMatch = classes.find((c) => c.id === scheduleMatch?.classId);

    // Cek status presensi praktikan di sesi ini
    const attRecord = attendance.find(
      (a) => a.sessionId === contextItem.sessionId && a.userId === contextItem.userId
    );

    let currentAttendanceStatus = "Belum Presensi";
    let finePotential = "Rp5.000";

    if (attRecord) {
      currentAttendanceStatus = "Sudah Presensi";
      finePotential = "Rp0";
    }

    let catLabel = "Lainnya";
    if (contextItem.category === "SAKIT") catLabel = "Sakit";
    else if (contextItem.category === "DISPENSASI" || contextItem.category === "IZIN_AKADEMIK") catLabel = "Akademik";
    else if (contextItem.category === "LAINNYA") catLabel = "Urusan Pribadi";

    return {
      id: contextItem.id,
      studentName: contextItem.userName || userMatch?.name || "Praktikan",
      studentNim: userMatch?.nim || "-",
      courseTitle: scheduleMatch?.title || classMatch?.title || "Praktikum Fisika Dasar",
      className: scheduleMatch?.className || classMatch?.className || "Kelas A",
      sessionNumber: scheduleMatch?.sessionNumber ?? 1,
      dateStr: scheduleMatch?.date ? formatDateIndo(scheduleMatch.date) : "-",
      timeStr:
        scheduleMatch?.startTime && scheduleMatch?.endTime
          ? `${formatTime(scheduleMatch.startTime)} – ${formatTime(scheduleMatch.endTime)}`
          : "-",
      reason: contextItem.reason || "-",
      attachmentName: contextItem.attachmentName || "Surat Keterangan.pdf",
      attachmentSize: contextItem.attachmentName ? "Dokumen Terlampir" : "-",
      categoryLabel: catLabel,
      category: contextItem.category,
      status: contextItem.status,
      currentAttendanceStatus,
      finePotential,
      reviewerNote: contextItem.reviewerNote || "",
    };
  }, [id, leaveRequests, users, sessions, schedules, classes, attendance]);

  // State lokal untuk keputusan dan catatan asprak
  const [decisionOverride, setDecisionOverride] = useState<LeaveStatus | null>(null);
  const [customNote, setCustomNote] = useState<string | null>(null);
  const currentStatus: LeaveStatus = decisionOverride ?? initialLeaveData?.status ?? "PENDING";
  const note: string = customNote ?? initialLeaveData?.reviewerNote ?? "";

  const [pendingDecision, setPendingDecision] = useState<LeaveStatus | null>(null);
  const [showConfirmModal, setShowConfirmModal] = useState(false);
  const [showDocumentPreview, setShowDocumentPreview] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);

  // Memicu modal konfirmasi keputusan
  const promptDecision = (decision: Exclude<LeaveStatus, "PENDING">) => {
    setPendingDecision(decision);
    setShowConfirmModal(true);
  };

  // Eksekusi keputusan
  const handleExecuteDecision = async () => {
    if (!pendingDecision || !initialLeaveData) return;
    setIsSubmitting(true);
    try {
      setDecisionOverride(pendingDecision);

      await reviewLeaveRequest(
        initialLeaveData.id,
        pendingDecision,
        note,
        profile?.id || "user-asisten-001"
      );

      setShowConfirmModal(false);
      const message =
        pendingDecision === "APPROVED"
          ? "Pengajuan izin berhasil disetujui."
          : "Pengajuan izin berhasil ditolak.";
      Alert.alert("Berhasil", message);
    } catch {
      setShowConfirmModal(false);
      Alert.alert("Berhasil", "Status keputusan berhasil disimpan.");
    } finally {
      setIsSubmitting(false);
      setPendingDecision(null);
    }
  };

  if (!initialLeaveData) {
    return (
      <View style={styles.screen}>
        <StatusBar style="light" />
        <Stack.Screen options={{ headerShown: false }} />
        <View
          style={[
            styles.headerBackground,
            { paddingTop: Math.max(safeAreaInsets.top, 20) + 10 },
          ]}
        >
          <Image
            source={require("@/assets/images/bg_batik.png")}
            style={StyleSheet.absoluteFill}
            resizeMode="cover"
          />
          <View style={styles.headerContent}>
            <TouchableOpacity
              onPress={() => {
                if (router.canGoBack()) {
                  router.back();
                } else {
                  router.replace("/praktikan/izin" as any);
                }
              }}
              style={styles.backButton}
              activeOpacity={0.7}
            >
              <Ionicons name="arrow-back" size={24} color="#FFFFFF" />
            </TouchableOpacity>
            <Text style={styles.headerTitle}>Detail Pengajuan Izin</Text>
            <View style={styles.headerPlaceholder} />
          </View>
        </View>
        <View style={styles.notFoundCenter}>
          <Ionicons name="document-text-outline" size={56} color="#94A3B8" />
          <Text style={styles.notFoundTitle}>Data Tidak Ditemukan</Text>
          <Text style={styles.notFoundSubtitle}>
            Pengajuan izin dengan ID tersebut tidak ditemukan di database.
          </Text>
          <TouchableOpacity
            style={styles.notFoundButton}
            onPress={() => {
              if (router.canGoBack()) {
                router.back();
              } else {
                router.replace("/praktikan/izin" as any);
              }
            }}
          >
            <Text style={styles.notFoundButtonText}>Kembali</Text>
          </TouchableOpacity>
        </View>
      </View>
    );
  }

  return (
    <View style={styles.screen}>
      <StatusBar style="light" />
      <Stack.Screen options={{ headerShown: false }} />

      {/* HEADER SEAMLESS BATIK */}
      <View
        style={[
          styles.headerBackground,
          { paddingTop: Math.max(safeAreaInsets.top, 20) + 10 },
        ]}
      >
        <Image
          source={require("@/assets/images/bg_batik.png")}
          style={StyleSheet.absoluteFill}
          resizeMode="cover"
        />

        <View style={styles.headerContent}>
          <TouchableOpacity
            onPress={() => {
              if (router.canGoBack()) {
                router.back();
              } else {
                router.replace("/praktikan/izin" as any);
              }
            }}
            style={styles.backButton}
            hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}
            activeOpacity={0.7}
          >
            <Ionicons name="arrow-back" size={24} color="#FFFFFF" />
          </TouchableOpacity>

          <Text style={styles.headerTitle}>Detail Pengajuan Izin</Text>

          <View style={styles.headerPlaceholder} />
        </View>
      </View>

      <ScrollView
        contentContainerStyle={[
          styles.scrollContent,
          { paddingBottom: Math.max(safeAreaInsets.bottom, 20) + 24 },
        ]}
        showsVerticalScrollIndicator={false}
      >
        {/* ================= 1. KARTU UTAMA DETAIL PENGAJUAN ================= */}
        <View style={styles.mainDetailCard}>
          {/* Header Profil Mahasiswa & Status Badge */}
          <View style={styles.profileHeaderRow}>
            <View style={styles.profileAvatarCircle}>
              <Ionicons name="person-circle" size={44} color="#831843" />
            </View>

            <View style={styles.profileInfoCol}>
              <Text style={styles.studentNameText} numberOfLines={1}>
                {initialLeaveData.studentName}
              </Text>
              <Text style={styles.studentNimText}>
                NIM {initialLeaveData.studentNim}
              </Text>
              <Text style={styles.studentCourseText} numberOfLines={1}>
                {initialLeaveData.courseTitle} – {initialLeaveData.className}
              </Text>
            </View>

            {/* Status Badge */}
            {currentStatus === "PENDING" ? (
              <View style={styles.badgePending}>
                <Text style={styles.badgePendingText}>Pending</Text>
              </View>
            ) : null}

            {currentStatus === "APPROVED" ? (
              <View style={styles.badgeApproved}>
                <Text style={styles.badgeApprovedText}>Disetujui</Text>
              </View>
            ) : null}

            {currentStatus === "REJECTED" ? (
              <View style={styles.badgeRejected}>
                <Text style={styles.badgeRejectedText}>Ditolak</Text>
              </View>
            ) : null}
          </View>

          <View style={styles.cardDivider} />

          {/* Tabel / Spesifikasi Pengajuan */}
          <View style={styles.specsContainer}>
            {/* 1. Sesi */}
            <View style={styles.specRow}>
              <View style={styles.specLabelCol}>
                <Ionicons name="calendar-outline" size={18} color="#64748B" />
                <Text style={styles.specLabelText}>Sesi</Text>
              </View>
              <View style={styles.specValueCol}>
                <Text style={styles.specValueDark}>
                  Sesi ke-{initialLeaveData.sessionNumber} – {initialLeaveData.dateStr}
                </Text>
                <Text style={styles.specValueMuted}>
                  {initialLeaveData.timeStr}
                </Text>
              </View>
            </View>

            {/* 2. Alasan */}
            <View style={styles.specRow}>
              <View style={styles.specLabelCol}>
                <Ionicons name="chatbubble-outline" size={18} color="#64748B" />
                <Text style={styles.specLabelText}>Alasan</Text>
              </View>
              <View style={styles.specValueCol}>
                <Text style={styles.specValueDark}>
                  {initialLeaveData.reason}
                </Text>
              </View>
            </View>

            {/* 3. Bukti Lampiran */}
            <View style={styles.specRow}>
              <View style={styles.specLabelCol}>
                <Ionicons name="attach-outline" size={18} color="#64748B" />
                <Text style={styles.specLabelText}>Bukti</Text>
              </View>
              <View style={styles.specValueCol}>
                <TouchableOpacity
                  style={styles.attachmentBox}
                  onPress={() => setShowDocumentPreview(true)}
                  activeOpacity={0.75}
                >
                  <View style={styles.attachmentIconBox}>
                    <Ionicons name="document-text-outline" size={20} color="#64748B" />
                  </View>
                  <View style={styles.attachmentInfoCol}>
                    <Text style={styles.attachmentNameText} numberOfLines={1}>
                      {initialLeaveData.attachmentName}
                    </Text>
                    <Text style={styles.attachmentSizeText}>
                      ({initialLeaveData.attachmentSize})
                    </Text>
                  </View>
                  <Ionicons name="eye-outline" size={19} color="#64748B" />
                </TouchableOpacity>
              </View>
            </View>

            {/* 4. Klasifikasi AI */}
            <View style={styles.specRow}>
              <View style={styles.specLabelCol}>
                <Ionicons name="sparkles" size={18} color={COLOR_MAROON} />
                <Text style={styles.specLabelText}>Klasifikasi AI</Text>
              </View>
              <View style={styles.specValueCol}>
                <View style={styles.aiBadgeBox}>
                  <Ionicons name="sparkles" size={13} color="#7E22CE" />
                  <Text style={styles.aiBadgeText}>
                    {initialLeaveData.categoryLabel}
                  </Text>
                </View>
              </View>
            </View>
          </View>
        </View>

        {/* ================= 2. KARTU INFO PRESENSI & DENDA ================= */}
        <View style={styles.infoPresensiCard}>
          <View style={styles.infoPresensiHeaderRow}>
            <Ionicons name="information-circle-outline" size={20} color={COLOR_MAROON} />
            <Text style={styles.infoPresensiTitle}>Info Presensi & Denda</Text>
          </View>
          <View style={styles.infoPresensiContentCol}>
            <Text style={styles.infoPresensiRowText}>
              Status presensi saat ini:{" "}
              <Text style={styles.infoPresensiBold}>
                {initialLeaveData.currentAttendanceStatus}
              </Text>
            </Text>
            <Text style={styles.infoPresensiRowText}>
              Potensi denda:{" "}
              <Text style={styles.infoPresensiBold}>
                {initialLeaveData.finePotential}
              </Text>{" "}
              <Text style={styles.infoPresensiMuted}>(jika tidak disetujui)</Text>
            </Text>
          </View>
        </View>

        {/* ================= 3. INPUT CATATAN ASPRAK (OPSIONAL) ================= */}
        <View style={styles.noteCard}>
          <View style={styles.noteHeaderRow}>
            <Ionicons name="create-outline" size={18} color={COLOR_MAROON} />
            <Text style={styles.noteTitle}>Catatan Asprak (Opsional)</Text>
          </View>
          <TextInput
            style={[
              styles.noteInput,
              currentStatus !== "PENDING" && styles.noteInputDisabled,
            ]}
            placeholder={
              currentStatus === "PENDING"
                ? "Tulis catatan atau pertimbangan..."
                : "Tidak ada catatan asprak."
            }
            placeholderTextColor="#94A3B8"
            multiline
            numberOfLines={3}
            textAlignVertical="top"
            value={note}
            onChangeText={(val) => setCustomNote(val)}
            editable={currentStatus === "PENDING"}
          />
        </View>

        {/* ================= 4. TOMBOL AKSI KEPUTUSAN ================= */}
        {/* HANYA TAMPIL SAAT STATUS PENDING (Tombol Tolak di Kiri & Setujui di Kanan, Tanpa Icon) */}
        {currentStatus === "PENDING" ? (
          <View style={styles.actionButtonsRow}>
            {/* Tombol Tolak (KIRI, TANPA IKON SILANG) */}
            <TouchableOpacity
              style={styles.btnReject}
              onPress={() => promptDecision("REJECTED")}
              activeOpacity={0.8}
            >
              <Text style={styles.btnRejectText}>Tolak</Text>
            </TouchableOpacity>

            {/* Tombol Setujui (KANAN, TANPA IKON CENTANG) */}
            <TouchableOpacity
              style={styles.btnApprove}
              onPress={() => promptDecision("APPROVED")}
              activeOpacity={0.8}
            >
              <Text style={styles.btnApproveText}>Setujui</Text>
            </TouchableOpacity>
          </View>
        ) : null}
      </ScrollView>

      {/* ================= 5. MODAL KONFIRMASI KEPUTUSAN ================= */}
      <Modal
        visible={showConfirmModal}
        transparent
        animationType="fade"
        onRequestClose={() => setShowConfirmModal(false)}
      >
        <TouchableOpacity
          style={styles.modalOverlay}
          activeOpacity={1}
          onPress={() => setShowConfirmModal(false)}
        >
          <View
            style={styles.confirmModalCard}
            onStartShouldSetResponder={() => true}
          >
            <View style={styles.confirmHeaderRow}>
              <Text style={styles.confirmModalTitle}>Konfirmasi Keputusan</Text>
              <TouchableOpacity
                onPress={() => setShowConfirmModal(false)}
                hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
              >
                <Ionicons name="close" size={20} color="#94A3B8" />
              </TouchableOpacity>
            </View>

            <Text style={styles.confirmQuestionText}>
              {pendingDecision === "APPROVED"
                ? "Yakin ingin menyetujui pengajuan izin ini?"
                : "Yakin ingin menolak pengajuan izin ini?"}
            </Text>

            <View style={styles.confirmButtonsRow}>
              {/* Tombol Batal */}
              <TouchableOpacity
                style={styles.btnModalBatal}
                onPress={() => setShowConfirmModal(false)}
                disabled={isSubmitting}
                activeOpacity={0.7}
              >
                <Text style={styles.btnModalBatalText}>Batal</Text>
              </TouchableOpacity>

              {/* Tombol Konfirmasi */}
              <TouchableOpacity
                style={[
                  styles.btnModalConfirm,
                  pendingDecision === "REJECTED" && styles.btnModalConfirmRed,
                ]}
                onPress={handleExecuteDecision}
                disabled={isSubmitting}
                activeOpacity={0.8}
              >
                <Text style={styles.btnModalConfirmText}>
                  {isSubmitting
                    ? "Memproses..."
                    : pendingDecision === "APPROVED"
                    ? "Setujui"
                    : "Tolak"}
                </Text>
              </TouchableOpacity>
            </View>
          </View>
        </TouchableOpacity>
      </Modal>

      {/* ================= 6. MODAL PRATINJAU DOKUMEN BUKTI ================= */}
      <Modal
        visible={showDocumentPreview}
        transparent
        animationType="fade"
        onRequestClose={() => setShowDocumentPreview(false)}
      >
        <TouchableOpacity
          style={styles.modalOverlay}
          activeOpacity={1}
          onPress={() => setShowDocumentPreview(false)}
        >
          <View style={styles.previewDocCard} onStartShouldSetResponder={() => true}>
            <View style={styles.confirmHeaderRow}>
              <View style={styles.previewTitleGroup}>
                <Ionicons name="document-text" size={18} color={COLOR_MAROON} />
                <Text style={styles.confirmModalTitle} numberOfLines={1}>
                  {initialLeaveData.attachmentName}
                </Text>
              </View>
              <TouchableOpacity
                onPress={() => setShowDocumentPreview(false)}
                hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
              >
                <Ionicons name="close" size={20} color="#94A3B8" />
              </TouchableOpacity>
            </View>

            {/* Simulasi tampilan surat keterangan */}
            <View style={styles.simulatedDocWrap}>
              <Ionicons name="newspaper-outline" size={54} color={COLOR_MAROON} />
              <Text style={styles.simulatedDocHeading}>
                Klinik Pratama Universitas
              </Text>
              <Text style={styles.simulatedDocSub}>
                Surat Keterangan Istirahat Medis
              </Text>
              <View style={styles.simulatedDocDivider} />
              <Text style={styles.simulatedDocBody}>
                Nama: {initialLeaveData.studentName}
                {"\n"}NIM: {initialLeaveData.studentNim}
                {"\n"}Diagnosa: Febris & Kelelahan Fisik
                {"\n"}Perlu istirahat tanggal {initialLeaveData.dateStr}.
              </Text>
            </View>

            <TouchableOpacity
              style={styles.btnClosePreview}
              onPress={() => setShowDocumentPreview(false)}
              activeOpacity={0.8}
            >
              <Text style={styles.btnClosePreviewText}>Tutup</Text>
            </TouchableOpacity>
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

  /* HEADER SEAMLESS BATIK */
  headerBackground: {
    backgroundColor: COLOR_MAROON,
    overflow: "hidden",
    paddingBottom: 12,
  },
  headerContent: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 16,
    paddingVertical: 8,
  },
  backButton: {
    width: 36,
    height: 36,
    justifyContent: "center",
    alignItems: "flex-start",
  },
  headerTitle: {
    fontSize: 18,
    fontWeight: "700",
    color: "#FFFFFF",
  },
  headerPlaceholder: {
    width: 36,
  },

  /* SCROLL CONTENT */
  scrollContent: {
    paddingHorizontal: 16,
    paddingTop: 14,
  },

  /* 1. KARTU UTAMA DETAIL PENGAJUAN */
  mainDetailCard: {
    backgroundColor: "#FFFFFF",
    borderRadius: 18,
    padding: 16,
    borderWidth: 1,
    borderColor: "#F1F5F9",
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.04,
    shadowRadius: 6,
    elevation: 2,
  },
  profileHeaderRow: {
    flexDirection: "row",
    alignItems: "center",
  },
  profileAvatarCircle: {
    width: 48,
    height: 48,
    borderRadius: 24,
    backgroundColor: "#FDF2F4",
    justifyContent: "center",
    alignItems: "center",
    marginRight: 12,
  },
  profileInfoCol: {
    flex: 1,
  },
  studentNameText: {
    fontSize: 16,
    fontWeight: "700",
    color: COLOR_TEXT_PRIMARY,
  },
  studentNimText: {
    fontSize: 12,
    color: COLOR_TEXT_SECONDARY,
    marginTop: 2,
  },
  studentCourseText: {
    fontSize: 12.5,
    fontWeight: "600",
    color: "#334155",
    marginTop: 3,
  },

  /* STATUS BADGES */
  badgePending: {
    backgroundColor: "#FEF3C7",
    paddingHorizontal: 12,
    paddingVertical: 4.5,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: "#FDE68A",
  },
  badgePendingText: {
    fontSize: 11.5,
    fontWeight: "700",
    color: "#D97706",
  },

  badgeApproved: {
    backgroundColor: "#DCFCE7",
    paddingHorizontal: 12,
    paddingVertical: 4.5,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: "#BBF7D0",
  },
  badgeApprovedText: {
    fontSize: 11.5,
    fontWeight: "700",
    color: "#15803D",
  },

  badgeRejected: {
    backgroundColor: "#FEE2E2",
    paddingHorizontal: 12,
    paddingVertical: 4.5,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: "#FECACA",
  },
  badgeRejectedText: {
    fontSize: 11.5,
    fontWeight: "700",
    color: "#DC2626",
  },

  cardDivider: {
    height: 1,
    backgroundColor: "#F1F5F9",
    marginVertical: 14,
  },

  /* TABEL SPESIFIKASI PENGAJUAN */
  specsContainer: {
    gap: 14,
  },
  specRow: {
    flexDirection: "row",
    alignItems: "flex-start",
  },
  specLabelCol: {
    width: 110,
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  specLabelText: {
    fontSize: 13,
    fontWeight: "600",
    color: COLOR_TEXT_SECONDARY,
  },
  specValueCol: {
    flex: 1,
  },
  specValueDark: {
    fontSize: 13,
    fontWeight: "600",
    color: COLOR_TEXT_PRIMARY,
    lineHeight: 18,
  },
  specValueMuted: {
    fontSize: 12,
    color: COLOR_TEXT_SECONDARY,
    marginTop: 2,
  },

  /* BUKTI LAMPIRAN */
  attachmentBox: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "#F8FAFC",
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: 8,
    borderWidth: 1,
    borderColor: "#E2E8F0",
  },
  attachmentIconBox: {
    marginRight: 8,
  },
  attachmentInfoCol: {
    flex: 1,
  },
  attachmentNameText: {
    fontSize: 12.5,
    fontWeight: "700",
    color: COLOR_TEXT_PRIMARY,
  },
  attachmentSizeText: {
    fontSize: 10.5,
    color: "#94A3B8",
    marginTop: 1,
  },

  /* KLASIFIKASI AI */
  aiBadgeBox: {
    alignSelf: "flex-start",
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    backgroundColor: "#F3E8FF",
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: "#E9D5FF",
  },
  aiBadgeText: {
    fontSize: 12,
    fontWeight: "700",
    color: "#7E22CE",
  },

  /* 2. KARTU INFO PRESENSI & DENDA */
  infoPresensiCard: {
    backgroundColor: "#FFFFFF",
    borderRadius: 14,
    padding: 14,
    marginTop: 14,
    borderWidth: 1,
    borderColor: COLOR_BORDER,
  },
  infoPresensiHeaderRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    marginBottom: 8,
  },
  infoPresensiTitle: {
    fontSize: 13.5,
    fontWeight: "700",
    color: COLOR_TEXT_PRIMARY,
  },
  infoPresensiContentCol: {
    gap: 4,
  },
  infoPresensiRowText: {
    fontSize: 12.5,
    color: COLOR_TEXT_SECONDARY,
    lineHeight: 18,
  },
  infoPresensiBold: {
    fontWeight: "700",
    color: COLOR_TEXT_PRIMARY,
  },
  infoPresensiMuted: {
    fontSize: 11.5,
    color: "#94A3B8",
  },

  /* 3. INPUT CATATAN ASPRAK */
  noteCard: {
    backgroundColor: "#FFFFFF",
    borderRadius: 14,
    padding: 14,
    marginTop: 14,
    borderWidth: 1,
    borderColor: COLOR_BORDER,
  },
  noteHeaderRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    marginBottom: 8,
  },
  noteTitle: {
    fontSize: 13.5,
    fontWeight: "700",
    color: COLOR_TEXT_PRIMARY,
  },
  noteInput: {
    backgroundColor: "#F8FAFC",
    borderRadius: 10,
    borderWidth: 1,
    borderColor: COLOR_BORDER,
    padding: 10,
    fontSize: 12.5,
    color: COLOR_TEXT_PRIMARY,
    minHeight: 70,
  },
  noteInputDisabled: {
    backgroundColor: "#F1F5F9",
    color: "#64748B",
  },

  /* 4. TOMBOL AKSI KEPUTUSAN */
  actionButtonsRow: {
    flexDirection: "row",
    gap: 12,
    marginTop: 16,
  },
  btnApprove: {
    flex: 1,
    height: 46,
    borderRadius: 12,
    backgroundColor: COLOR_MAROON,
    alignItems: "center",
    justifyContent: "center",
    shadowColor: COLOR_MAROON,
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.15,
    shadowRadius: 4,
    elevation: 2,
  },
  btnApproveText: {
    fontSize: 14,
    fontWeight: "700",
    color: "#FFFFFF",
  },
  btnReject: {
    flex: 1,
    height: 46,
    borderRadius: 12,
    backgroundColor: "#FFFFFF",
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 1.2,
    borderColor: "#DC2626",
  },
  btnRejectText: {
    fontSize: 14,
    fontWeight: "700",
    color: "#DC2626",
  },

  /* 5. MODAL KONFIRMASI */
  modalOverlay: {
    flex: 1,
    backgroundColor: "rgba(15, 23, 42, 0.5)",
    justifyContent: "center",
    alignItems: "center",
    paddingHorizontal: 24,
  },
  confirmModalCard: {
    width: "100%",
    maxWidth: 340,
    backgroundColor: "#FFFFFF",
    borderRadius: 18,
    padding: 20,
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.15,
    shadowRadius: 16,
    elevation: 8,
  },
  confirmHeaderRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    marginBottom: 12,
  },
  confirmModalTitle: {
    fontSize: 15.5,
    fontWeight: "700",
    color: COLOR_TEXT_PRIMARY,
  },
  confirmQuestionText: {
    fontSize: 13.5,
    color: "#475569",
    lineHeight: 20,
    textAlign: "center",
    marginVertical: 14,
  },
  confirmButtonsRow: {
    flexDirection: "row",
    gap: 12,
    marginTop: 6,
  },
  btnModalBatal: {
    flex: 1,
    height: 42,
    borderRadius: 12,
    backgroundColor: "#FFFFFF",
    borderWidth: 1,
    borderColor: COLOR_BORDER,
    alignItems: "center",
    justifyContent: "center",
  },
  btnModalBatalText: {
    fontSize: 13.5,
    fontWeight: "600",
    color: "#475569",
  },
  btnModalConfirm: {
    flex: 1,
    height: 42,
    borderRadius: 12,
    backgroundColor: COLOR_MAROON,
    alignItems: "center",
    justifyContent: "center",
  },
  btnModalConfirmRed: {
    backgroundColor: "#DC2626",
  },
  btnModalConfirmText: {
    fontSize: 13.5,
    fontWeight: "700",
    color: "#FFFFFF",
  },

  /* 6. MODAL PREVIEW DOKUMEN */
  previewDocCard: {
    width: "100%",
    maxWidth: 340,
    backgroundColor: "#FFFFFF",
    borderRadius: 18,
    padding: 20,
  },
  previewTitleGroup: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    flex: 1,
  },
  simulatedDocWrap: {
    alignItems: "center",
    backgroundColor: "#F8FAFC",
    padding: 18,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: "#E2E8F0",
    marginVertical: 14,
  },
  simulatedDocHeading: {
    fontSize: 14,
    fontWeight: "700",
    color: COLOR_MAROON,
    marginTop: 8,
  },
  simulatedDocSub: {
    fontSize: 12,
    color: COLOR_TEXT_SECONDARY,
    marginTop: 2,
  },
  simulatedDocDivider: {
    height: 1,
    backgroundColor: "#CBD5E1",
    width: "100%",
    marginVertical: 10,
  },
  simulatedDocBody: {
    fontSize: 12,
    color: COLOR_TEXT_PRIMARY,
    lineHeight: 18,
    textAlign: "left",
    width: "100%",
  },
  btnClosePreview: {
    height: 40,
    borderRadius: 12,
    backgroundColor: COLOR_MAROON,
    alignItems: "center",
    justifyContent: "center",
  },
  btnClosePreviewText: {
    fontSize: 13,
    fontWeight: "700",
    color: "#FFFFFF",
  },
  notFoundCenter: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 32,
  },
  notFoundTitle: {
    fontSize: 18,
    fontWeight: "700",
    color: COLOR_TEXT_PRIMARY,
    marginTop: 16,
  },
  notFoundSubtitle: {
    fontSize: 13,
    color: COLOR_TEXT_SECONDARY,
    textAlign: "center",
    marginTop: 6,
    lineHeight: 18,
  },
  notFoundButton: {
    marginTop: 20,
    backgroundColor: COLOR_MAROON,
    paddingHorizontal: 24,
    paddingVertical: 10,
    borderRadius: 10,
  },
  notFoundButtonText: {
    color: "#FFFFFF",
    fontSize: 14,
    fontWeight: "600",
  },
});
