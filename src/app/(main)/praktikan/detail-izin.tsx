import { Ionicons } from "@expo/vector-icons";
import { Stack, useLocalSearchParams, useRouter } from "expo-router";
import { StatusBar } from "expo-status-bar";
import React, { useMemo, useState } from "react";
import {
  Alert,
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
import { BatikBackground } from "@/components/common/batik-background";
import { isAsprakAssignedToSession } from "@/features/asprak/asprak-dashboard-helpers";
import { formatClassTitle } from "@/utils/class-title";
import { formatLeaveAttachmentSize, openLeaveAttachment } from "@/features/presensi/services/leave-api";

// Palette warna desain Labora
const COLOR_MAROON = "#64102A";
const COLOR_BG = "#FDFBF9";
const COLOR_TEXT_PRIMARY = "#0F172A";
const COLOR_TEXT_SECONDARY = "#64748B";
const COLOR_BORDER = "#E2E8F0";

// Tipe data detail pengajuan izin (seluruhnya dari data asli, tanpa nilai dummy)
interface LeaveDetailData {
  id: string;
  sessionId: string;
  studentName: string;
  studentNim: string;
  classTitle: string;
  sessionLabel: string;
  sessionDate: string;
  submittedLabel: string;
  reason: string;
  attachmentName?: string;
  categoryLabel: string;
  status: LeaveStatus;
  reviewerNote: string;
  reviewedLabel?: string;
}

const CATEGORY_LABEL: Partial<Record<LeaveCategory, string>> = {
  SAKIT: "Sakit",
  DISPENSASI: "Dispensasi",
  IZIN_AKADEMIK: "Izin Akademik",
  LAINNYA: "Lainnya",
};

// Keterangan mode baca untuk asprak yang bukan pengampu sesi
const READ_ONLY_MESSAGE = "Anda tidak memiliki kewenangan untuk meninjau izin pada sesi milik Asprak lain.";

// "Sen, 12 Mei 2026 · 09.15"
function formatDateTime(iso?: string): string {
  if (!iso) return "-";
  const date = new Date(iso);
  if (isNaN(date.getTime())) return "-";
  const time = `${String(date.getHours()).padStart(2, "0")}.${String(date.getMinutes()).padStart(2, "0")}`;
  return `${formatDateIndo(iso)} · ${time}`;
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
    users,
    actionError,
  } = useSessionContext();

  const leave = leaveRequests.find((l) => l.id === id);
  const session = leave ? sessions.find((s) => s.id === leave.sessionId) : undefined;

  const initialLeaveData = useMemo<LeaveDetailData | null>(() => {
    if (!leave) return null;

    const userMatch = users.find((u) => u.id === leave.userId);
    const schedule = schedules.find((sch) => sch.id === session?.scheduleId);
    const sessionNumber = schedule?.sessionNumber ?? session?.sessionNumber;

    return {
      id: leave.id,
      sessionId: leave.sessionId,
      studentName: leave.userName || userMatch?.name || "-",
      studentNim: userMatch?.nim || "-",
      classTitle: schedule ? formatClassTitle(schedule.courseName, schedule.className, schedule.title) : "-",
      // Baris 1: "Pertemuan N", baris 2: tanggal sesi
      sessionLabel: sessionNumber != null ? `Pertemuan ${sessionNumber}` : "-",
      sessionDate: schedule?.date ? formatDateIndo(schedule.date) : "-",
      submittedLabel: formatDateTime(leave.submittedAt),
      reason: leave.reason || "-",
      attachmentName: leave.attachmentName?.trim() || undefined,
      categoryLabel: CATEGORY_LABEL[leave.category] ?? "Lainnya",
      status: leave.status,
      reviewerNote: leave.reviewNote || leave.reviewerNote || "",
      reviewedLabel: leave.status !== "PENDING" && leave.reviewedAt
        ? `${leave.reviewedByName || "Asisten"} · ${formatDateTime(leave.reviewedAt)}`
        : undefined,
    };
  }, [leave, session, users, schedules]);

  // Status mengikuti data realtime; catatan diedit lokal sampai keputusan dikirim
  const currentStatus: LeaveStatus = initialLeaveData?.status ?? "PENDING";
  const [customNote, setCustomNote] = useState<string | null>(null);
  const note: string = customNote ?? initialLeaveData?.reviewerNote ?? "";

  const [pendingDecision, setPendingDecision] = useState<LeaveStatus | null>(null);
  const [showConfirmModal, setShowConfirmModal] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [openingAttachment, setOpeningAttachment] = useState(false);
  const handleOpenAttachment = async () => {
    if (!leave) return;
    setOpeningAttachment(true);
    try {
      await openLeaveAttachment(leave);
    } catch (error) {
      Alert.alert('Gagal Membuka Lampiran', error instanceof Error ? error.message : 'Lampiran tidak dapat dibuka.');
    } finally {
      setOpeningAttachment(false);
    }
  };
  // Pesan gagal dibaca dari actionError render terbaru (bukan closure lama setelah await)
  const [decisionFailed, setDecisionFailed] = useState(false);
  const [thrownError, setThrownError] = useState<string | null>(null);

  // Hanya asprak/pengganti sesi ini yang boleh memutuskan
  const isAuthorized = Boolean(session && profile && isAsprakAssignedToSession(session, profile.id));

  const canEditNote = currentStatus === "PENDING" && isAuthorized;

  // Memicu modal konfirmasi keputusan
  const promptDecision = (decision: Exclude<LeaveStatus, "PENDING">) => {
    setPendingDecision(decision);
    setShowConfirmModal(true);
  };

  // Eksekusi keputusan: status hanya berubah bila server menyimpan
  const handleExecuteDecision = async () => {
    if (!pendingDecision || !initialLeaveData) return;
    setIsSubmitting(true);
    setDecisionFailed(false);
    setThrownError(null);
    try {
      const saved = await reviewLeaveRequest(initialLeaveData.id, pendingDecision, note);
      setShowConfirmModal(false);
      if (saved) {
        Alert.alert(
          "Berhasil",
          pendingDecision === "APPROVED"
            ? "Pengajuan izin berhasil disetujui."
            : "Pengajuan izin berhasil ditolak."
        );
      } else {
        setDecisionFailed(true);
      }
    } catch (error) {
      setShowConfirmModal(false);
      setDecisionFailed(true);
      setThrownError(error instanceof Error && error.message ? error.message : null);
    } finally {
      setIsSubmitting(false);
      setPendingDecision(null);
    }
  };

  const goBack = () => {
    if (router.canGoBack()) router.back();
    else router.replace("/izin" as any);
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
          <BatikBackground />
          <View style={styles.headerContent}>
            <TouchableOpacity
              onPress={goBack}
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
            onPress={goBack}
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
        <BatikBackground />

        <View style={styles.headerContent}>
          <TouchableOpacity
            onPress={goBack}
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
                {initialLeaveData.classTitle}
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
                  {initialLeaveData.sessionLabel}
                </Text>
                <Text style={styles.specValueMuted}>
                  {initialLeaveData.sessionDate}
                </Text>
              </View>
            </View>

            {/* Waktu pengajuan */}
            <View style={styles.specRow}>
              <View style={styles.specLabelCol}>
                <Ionicons name="time-outline" size={18} color="#64748B" />
                <Text style={styles.specLabelText}>Diajukan</Text>
              </View>
              <View style={styles.specValueCol}>
                <Text style={styles.specValueDark}>
                  {initialLeaveData.submittedLabel}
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

            {/* 3. Bukti Lampiran: selalu tampil; kosong ditandai "Tidak ada lampiran" */}
            <View style={styles.specRow}>
              <View style={styles.specLabelCol}>
                <Ionicons name="attach-outline" size={18} color="#64748B" />
                <Text style={styles.specLabelText}>Bukti</Text>
              </View>
              <View style={styles.specValueCol}>
                {initialLeaveData.attachmentName ? (
                  <TouchableOpacity style={styles.attachmentBox} onPress={handleOpenAttachment}
                    disabled={!leave?.attachmentPath || openingAttachment}>
                    <View style={styles.attachmentIconBox}>
                      <Ionicons name="document-text-outline" size={20} color="#64748B" />
                    </View>
                    <View style={styles.attachmentInfoCol}>
                      <Text style={styles.attachmentNameText} numberOfLines={1}>
                        {initialLeaveData.attachmentName}
                      </Text>
                      <Text style={styles.attachmentSizeText}>
                        {openingAttachment ? 'Membuka...' : leave?.attachmentPath
                          ? `Buka lampiran${leave.attachmentSize ? ` · ${formatLeaveAttachmentSize(leave.attachmentSize)}` : ''}`
                          : 'File asli tidak tersedia'}
                      </Text>
                    </View>
                  </TouchableOpacity>
                ) : (
                  <Text style={styles.attachmentEmptyText}>Tidak ada lampiran</Text>
                )}
              </View>
            </View>

            {/* 4. Kategori (hasil klasifikasi AI saat pengajuan) */}
            <View style={styles.specRow}>
              <View style={styles.specLabelCol}>
                <Ionicons name="sparkles" size={18} color={COLOR_MAROON} />
                <Text style={styles.specLabelText}>Kategori</Text>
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

        {/* Info peninjau bila sudah diputuskan */}
        {initialLeaveData.reviewedLabel ? (
          <View style={styles.reviewedInfoRow}>
            <Ionicons name="checkmark-done-outline" size={16} color={COLOR_TEXT_SECONDARY} />
            <Text style={styles.reviewedInfoText}>
              Ditinjau oleh {initialLeaveData.reviewedLabel}
            </Text>
          </View>
        ) : null}

        {/* ================= 3. CATATAN ASPRAK ================= */}
        {/* Bisa diisi hanya oleh asprak sesi saat masih PENDING; setelah diputuskan hanya dibaca */}
        {canEditNote || note ? (
          <View style={styles.noteCard}>
            <View style={styles.noteHeaderRow}>
              <Ionicons name="create-outline" size={18} color={COLOR_MAROON} />
              <Text style={styles.noteTitle}>
                {canEditNote ? "Catatan Asprak (Opsional)" : "Catatan Asprak"}
              </Text>
            </View>
            <TextInput
              style={[styles.noteInput, !canEditNote && styles.noteInputDisabled]}
              placeholder="Tulis catatan atau pertimbangan..."
              placeholderTextColor="#94A3B8"
              multiline
              numberOfLines={3}
              textAlignVertical="top"
              value={note}
              onChangeText={(val) => setCustomNote(val)}
              editable={canEditNote}
            />
          </View>
        ) : null}

        {/* Mode baca untuk asprak yang bukan pengampu sesi ini */}
        {currentStatus === "PENDING" && !isAuthorized ? (
          <View style={styles.readOnlyBanner}>
            <Ionicons name="lock-closed-outline" size={16} color={COLOR_TEXT_SECONDARY} />
            <Text style={styles.readOnlyBannerText}>{READ_ONLY_MESSAGE}</Text>
          </View>
        ) : null}

        {/* Keputusan gagal disimpan: status tidak berubah */}
        {decisionFailed && currentStatus === "PENDING" ? (
          <View style={styles.decisionErrorBox}>
            <Ionicons name="close-circle-outline" size={16} color="#B91C1C" />
            <Text style={styles.decisionErrorText}>
              {thrownError || actionError || "Keputusan izin gagal disimpan. Silakan coba lagi."}
            </Text>
          </View>
        ) : null}

        {/* ================= 4. TOMBOL AKSI KEPUTUSAN ================= */}
        {/* Hanya untuk asprak/pengganti sesi ini selama status PENDING */}
        {canEditNote ? (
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
  attachmentEmptyText: {
    fontSize: 13,
    fontStyle: "italic",
    color: "#94A3B8",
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
    lineHeight: 16,
    marginTop: 4,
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

  /* PERINGATAN DENDA, INFO PENINJAU, MODE BACA */
  fineWarningBox: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 6,
    backgroundColor: "#FFFBEB",
    borderWidth: 1,
    borderColor: "#FDE68A",
    borderRadius: 10,
    padding: 10,
    marginTop: 10,
  },
  fineWarningText: {
    flex: 1,
    fontSize: 11.5,
    lineHeight: 16,
    color: "#92400E",
  },
  reviewedInfoRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    marginTop: 12,
    paddingHorizontal: 4,
  },
  reviewedInfoText: {
    flex: 1,
    fontSize: 12,
    color: COLOR_TEXT_SECONDARY,
  },
  readOnlyBanner: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 8,
    backgroundColor: "#F8FAFC",
    borderWidth: 1,
    borderColor: COLOR_BORDER,
    borderRadius: 12,
    padding: 12,
    marginTop: 14,
  },
  decisionErrorBox: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 8,
    backgroundColor: "#FEF2F2",
    borderWidth: 1,
    borderColor: "#FECACA",
    borderRadius: 12,
    padding: 12,
    marginTop: 14,
  },
  decisionErrorText: {
    flex: 1,
    fontSize: 12,
    lineHeight: 17,
    color: "#B91C1C",
  },
  readOnlyBannerText: {
    flex: 1,
    fontSize: 12,
    lineHeight: 17,
    color: COLOR_TEXT_SECONDARY,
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
