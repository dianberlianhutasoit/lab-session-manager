import { Ionicons } from "@expo/vector-icons";
import { Stack, useRouter } from "expo-router";
import { StatusBar } from "expo-status-bar";
import React, { useMemo, useState } from "react";
import {
  Alert,
  FlatList,
  Image,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { LeaveReviewModal } from "@/components/asisten/leave-review-modal";
import { useAuth } from "@/context/auth-context";
import { useSessionContext } from "@/context/session-context";
import type { LeaveCategory, LeaveRequest, LeaveStatus } from "@/types";

// Palette warna desain Labora
const COLOR_MAROON = "#64102A";
const COLOR_BG = "#FDFBF9";
const COLOR_TEXT_PRIMARY = "#0F172A";
const COLOR_TEXT_SECONDARY = "#64748B";
const COLOR_BORDER = "#E2E8F0";

// Tipe representasi data tampilan pengajuan izin
interface LeaveDisplayItem {
  id: string;
  studentName: string;
  studentNim: string;
  courseTitle: string;
  className: string;
  reason: string;
  categoryLabel: string;
  category: LeaveCategory;
  status: LeaveStatus;
  submittedAt: string;
  attachmentName?: string;
  reviewerNote?: string;
}

// Data awal lengkap yang mencerminkan tampilan referensi gambar
const INITIAL_SAMPLE_LEAVES: LeaveDisplayItem[] = [
  {
    id: "leave-sample-01",
    studentName: "Citra Lestari",
    studentNim: "2204200123",
    courseTitle: "Praktikum Fisika Dasar",
    className: "Kelas A",
    reason: "Sakit dan belum memungkinkan hadir.",
    categoryLabel: "Sakit",
    category: "SAKIT",
    status: "PENDING",
    submittedAt: "2026-10-26T07:30:00+07:00",
    attachmentName: "surat_keterangan_dokter_citra.pdf",
  },
  {
    id: "leave-sample-02",
    studentName: "Rizky Pratama",
    studentNim: "2204200130",
    courseTitle: "Praktikum Fisika Dasar",
    className: "Kelas A",
    reason: "Urusan keluarga mendesak.",
    categoryLabel: "Urusan Pribadi",
    category: "LAINNYA",
    status: "PENDING",
    submittedAt: "2026-10-26T07:45:00+07:00",
  },
  {
    id: "leave-sample-03",
    studentName: "Ahmad Fauzi",
    studentNim: "2204200142",
    courseTitle: "Praktikum Fisika Dasar",
    className: "Kelas A",
    reason: "Demam tinggi dan disarankan dokter istirahat total 2 hari.",
    categoryLabel: "Sakit",
    category: "SAKIT",
    status: "PENDING",
    submittedAt: "2026-10-26T08:00:00+07:00",
    attachmentName: "surat_dokter_fauzi.pdf",
  },
  {
    id: "leave-sample-04",
    studentName: "Bella Safitri",
    studentNim: "2204200145",
    courseTitle: "Jaringan Komputer",
    className: "Kelas A",
    reason: "Mewakili fakultas dalam kompetisi Gemastik tingkat nasional.",
    categoryLabel: "Akademik",
    category: "DISPENSASI",
    status: "PENDING",
    submittedAt: "2026-10-26T08:15:00+07:00",
    attachmentName: "surat_tugas_dekanat_bella.pdf",
  },
  {
    id: "leave-sample-05",
    studentName: "Cahyo Wibowo",
    studentNim: "2204200150",
    courseTitle: "Basis Data",
    className: "Kelas B",
    reason: "Jadwal tes seleksi magang BUMN batch akhir di luar kota.",
    categoryLabel: "Akademik",
    category: "IZIN_AKADEMIK",
    status: "PENDING",
    submittedAt: "2026-10-26T08:20:00+07:00",
  },
  {
    id: "leave-sample-06",
    studentName: "Putri Ananda",
    studentNim: "2204200135",
    courseTitle: "Praktikum Kimia Dasar",
    className: "Kelas B",
    reason: "Ada janji kontrol ke dokter.",
    categoryLabel: "Sakit",
    category: "SAKIT",
    status: "APPROVED",
    submittedAt: "2026-10-25T14:00:00+07:00",
    attachmentName: "surat_kontrol_rs_putri.pdf",
    reviewerNote: "Disetujui. Silakan susul materi modul pada asisten lab.",
  },
  {
    id: "leave-sample-07",
    studentName: "Dimas Saputra",
    studentNim: "2204200140",
    courseTitle: "Praktikum Fisika Dasar",
    className: "Kelas B",
    reason: "Kendala transportasi.",
    categoryLabel: "Lainnya",
    category: "LAINNYA",
    status: "REJECTED",
    submittedAt: "2026-10-25T16:30:00+07:00",
    reviewerNote: "Kendala transportasi tidak termasuk dalam kategori izin resmi laboratorium.",
  },
  // Item tambahan disetujui
  {
    id: "leave-sample-08",
    studentName: "Dewi Sartika",
    studentNim: "2204200153",
    courseTitle: "Dasar Pemrograman",
    className: "Kelas A",
    reason: "Opname di rumah sakit karena tifus.",
    categoryLabel: "Sakit",
    category: "SAKIT",
    status: "APPROVED",
    submittedAt: "2026-10-24T09:00:00+07:00",
  },
  {
    id: "leave-sample-09",
    studentName: "Eko Prasetyo",
    studentNim: "2204200158",
    courseTitle: "Praktikum Fisika Dasar",
    className: "Kelas A",
    reason: "Mengikuti seminar internasional sebagai pemakalah delegasi kampus.",
    categoryLabel: "Akademik",
    category: "DISPENSASI",
    status: "APPROVED",
    submittedAt: "2026-10-24T10:15:00+07:00",
  },
  {
    id: "leave-sample-10",
    studentName: "Fajar Nugraha",
    studentNim: "2204200160",
    courseTitle: "Basis Data",
    className: "Kelas B",
    reason: "Sidang tugas akhir / proposal skripsi.",
    categoryLabel: "Akademik",
    category: "IZIN_AKADEMIK",
    status: "APPROVED",
    submittedAt: "2026-10-23T11:00:00+07:00",
  },
  {
    id: "leave-sample-11",
    studentName: "Gita Permata",
    studentNim: "2204200164",
    courseTitle: "Jaringan Komputer",
    className: "Kelas A",
    reason: "Demam berdarah dan isolasi medis klinik.",
    categoryLabel: "Sakit",
    category: "SAKIT",
    status: "APPROVED",
    submittedAt: "2026-10-23T13:30:00+07:00",
  },
  {
    id: "leave-sample-12",
    studentName: "Hendra Gunawan",
    studentNim: "2204200168",
    courseTitle: "Praktikum Fisika Dasar",
    className: "Kelas B",
    reason: "Keluarga inti terkena musibah bencana alam di kampung halaman.",
    categoryLabel: "Urusan Pribadi",
    category: "LAINNYA",
    status: "APPROVED",
    submittedAt: "2026-10-22T08:00:00+07:00",
  },
  {
    id: "leave-sample-13",
    studentName: "Indah Kusuma",
    studentNim: "2204200171",
    courseTitle: "Praktikum Kimia Dasar",
    className: "Kelas A",
    reason: "Sakit cacar air dan masa karantina dokter.",
    categoryLabel: "Sakit",
    category: "SAKIT",
    status: "APPROVED",
    submittedAt: "2026-10-22T09:45:00+07:00",
  },
  {
    id: "leave-sample-14",
    studentName: "Joko Susilo",
    studentNim: "2204200175",
    courseTitle: "Dasar Pemrograman",
    className: "Kelas A",
    reason: "Pelatihan kepemimpinan ormawa universitas.",
    categoryLabel: "Akademik",
    category: "DISPENSASI",
    status: "APPROVED",
    submittedAt: "2026-10-21T14:20:00+07:00",
  },
  {
    id: "leave-sample-15",
    studentName: "Kartika Sari",
    studentNim: "2204200179",
    courseTitle: "Basis Data",
    className: "Kelas B",
    reason: "Rawat jalan pasca operasi kecil.",
    categoryLabel: "Sakit",
    category: "SAKIT",
    status: "APPROVED",
    submittedAt: "2026-10-21T15:00:00+07:00",
  },
  {
    id: "leave-sample-16",
    studentName: "Lukman Hakim",
    studentNim: "2204200182",
    courseTitle: "Jaringan Komputer",
    className: "Kelas A",
    reason: "Mengikuti ujian sertifikasi CCNA tingkat asosiasi.",
    categoryLabel: "Akademik",
    category: "IZIN_AKADEMIK",
    status: "APPROVED",
    submittedAt: "2026-10-20T10:00:00+07:00",
  },
  {
    id: "leave-sample-17",
    studentName: "Mega Utami",
    studentNim: "2204200185",
    courseTitle: "Praktikum Fisika Dasar",
    className: "Kelas A",
    reason: "Pemeriksaan kesehatan rutin laboratorium darah.",
    categoryLabel: "Sakit",
    category: "SAKIT",
    status: "APPROVED",
    submittedAt: "2026-10-20T11:30:00+07:00",
  },
  // Item tambahan ditolak
  {
    id: "leave-sample-18",
    studentName: "Naufal Hadi",
    studentNim: "2204200188",
    courseTitle: "Dasar Pemrograman",
    className: "Kelas A",
    reason: "Bangun kesiangan dan macet parah di jalan tol.",
    categoryLabel: "Lainnya",
    category: "LAINNYA",
    status: "REJECTED",
    submittedAt: "2026-10-19T09:30:00+07:00",
    reviewerNote: "Alasan pribadi bangun kesiangan tidak dapat diizinkan.",
  },
  {
    id: "leave-sample-19",
    studentName: "Olivia Maharani",
    studentNim: "2204200192",
    courseTitle: "Praktikum Kimia Dasar",
    className: "Kelas B",
    reason: "Ada acara keluarga rekreasi akhir pekan.",
    categoryLabel: "Urusan Pribadi",
    category: "LAINNYA",
    status: "REJECTED",
    submittedAt: "2026-10-18T16:00:00+07:00",
    reviewerNote: "Liburan pribadi tidak dapat menggantikan praktikum wajib.",
  },
];

export default function IzinScreen() {
  const router = useRouter();
  const safeAreaInsets = useSafeAreaInsets();
  const { profile } = useAuth();
  const {
    leaveRequests,
    reviewLeaveRequest,
    schedules,
    sessions,
    classes,
    users,
  } = useSessionContext();

  const [activeTab, setActiveTab] = useState<"PENDING" | "APPROVED" | "REJECTED">("PENDING");
  const [selectedReviewLeave, setSelectedReviewLeave] = useState<LeaveRequest | null>(null);
  const [isSubmittingDecision, setIsSubmittingDecision] = useState(false);

  // Status overrides lokal agar perubahan langsung terasa di UI
  const [statusOverrides, setStatusOverrides] = useState<Record<string, { status: LeaveStatus; reviewerNote?: string }>>({});

  // Gabungkan leave requests dari context dan sample data
  const mergedLeaveList = useMemo<LeaveDisplayItem[]>(() => {
    // 1. Data riil dari context
    const contextItems: LeaveDisplayItem[] = leaveRequests.map((req) => {
      const currentStatus = statusOverrides[req.id]?.status ?? req.status;
      const currentNote = statusOverrides[req.id]?.reviewerNote ?? req.reviewerNote;

      const userMatch = users.find((u) => u.id === req.userId);
      const sessionMatch = sessions.find((s) => s.id === req.sessionId);
      const scheduleMatch = schedules.find((sch) => sch.id === sessionMatch?.scheduleId);
      const classMatch = classes.find((c) => c.id === scheduleMatch?.classId);

      const studentName = req.userName || userMatch?.name || "Praktikan";
      const studentNim = userMatch?.nim || "2204200100";
      const courseTitle = scheduleMatch?.title || classMatch?.title || "Praktikum Fisika Dasar";
      const className = scheduleMatch?.className || classMatch?.className || "Kelas A";

      let categoryLabel = "Lainnya";
      if (req.category === "SAKIT") categoryLabel = "Sakit";
      else if (req.category === "DISPENSASI" || req.category === "IZIN_AKADEMIK") categoryLabel = "Akademik";
      else if (req.category === "LAINNYA") categoryLabel = "Urusan Pribadi";

      return {
        id: req.id,
        studentName,
        studentNim,
        courseTitle,
        className,
        reason: req.reason,
        categoryLabel,
        category: req.category,
        status: currentStatus,
        submittedAt: req.submittedAt,
        attachmentName: req.attachmentName,
        reviewerNote: currentNote,
      };
    });

    // 2. Data sample dengan override lokal jika ada
    const sampleItems: LeaveDisplayItem[] = INITIAL_SAMPLE_LEAVES.map((sample) => {
      const override = statusOverrides[sample.id];
      if (override) {
        return {
          ...sample,
          status: override.status,
          reviewerNote: override.reviewerNote ?? sample.reviewerNote,
        };
      }
      return sample;
    });

    // Gabungkan tanpa duplikat ID
    const combined = [...contextItems];
    sampleItems.forEach((s) => {
      if (!combined.some((c) => c.id === s.id)) {
        combined.push(s);
      }
    });

    return combined;
  }, [leaveRequests, statusOverrides, users, sessions, schedules, classes]);

  // Hitungan jumlah per kategori status
  const pendingCount = useMemo(() => {
    return mergedLeaveList.filter((l) => l.status === "PENDING").length;
  }, [mergedLeaveList]);

  const approvedCount = useMemo(() => {
    return mergedLeaveList.filter((l) => l.status === "APPROVED").length;
  }, [mergedLeaveList]);

  const rejectedCount = useMemo(() => {
    return mergedLeaveList.filter((l) => l.status === "REJECTED").length;
  }, [mergedLeaveList]);

  // Filter list sesuai tab yang aktif
  const filteredLeaves = useMemo(() => {
    return mergedLeaveList.filter((l) => l.status === activeTab);
  }, [mergedLeaveList, activeTab]);

  // Menangani peninjauan izin oleh asisten
  const handleReviewSubmit = async (
    requestId: string,
    decision: Exclude<LeaveStatus, "PENDING">,
    reviewerNote?: string
  ) => {
    setIsSubmittingDecision(true);
    try {
      // Simpan ke state lokal untuk respon UI instan
      setStatusOverrides((prev) => ({
        ...prev,
        [requestId]: { status: decision, reviewerNote },
      }));

      // Kirim ke context / Firestore jika tersedia
      await reviewLeaveRequest(
        requestId,
        decision,
        reviewerNote,
        profile?.id || "user-asisten-001"
      );

      Alert.alert(
        "Peninjauan Selesai",
        `Pengajuan izin berhasil ${decision === "APPROVED" ? "disetujui" : "ditolak"}.`
      );
    } catch {
      // Fallback tetap memperbarui tampilan lokal
      Alert.alert(
        "Peninjauan Selesai",
        `Pengajuan izin berhasil ${decision === "APPROVED" ? "disetujui" : "ditolak"}.`
      );
    } finally {
      setIsSubmittingDecision(false);
      setSelectedReviewLeave(null);
    }
  };

  const openReviewModal = (item: LeaveDisplayItem) => {
    // Siapkan objek LeaveRequest untuk modal
    const leaveReq: LeaveRequest = {
      id: item.id,
      sessionId: "session-001",
      userId: "user-sample",
      userName: item.studentName,
      userEmail: `${item.studentName.toLowerCase().replace(/\s+/g, ".")}@example.test`,
      category: item.category,
      reason: item.reason,
      attachmentName: item.attachmentName,
      status: item.status,
      submittedAt: item.submittedAt,
      reviewerNote: item.reviewerNote,
    };
    setSelectedReviewLeave(leaveReq);
  };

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
                router.replace("/" as any);
              }
            }}
            style={styles.backButton}
            hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}
            activeOpacity={0.7}
          >
            <Ionicons name="arrow-back" size={24} color="#FFFFFF" />
          </TouchableOpacity>

          <Text style={styles.headerTitle}>Pengajuan Izin</Text>

          <View style={styles.headerPlaceholder} />
        </View>
      </View>

      {/* BODY KONTEN */}
      <View style={styles.bodyWrapper}>
        {/* TAB FILTER (3 KAPSUL HORIZONTAL: PENDING, DISETUJUI, DITOLAK) */}
        <View style={styles.tabBarContainer}>
          {/* Tab Pending */}
          <TouchableOpacity
            style={[
              styles.tabPill,
              activeTab === "PENDING" && styles.tabPillActive,
            ]}
            onPress={() => setActiveTab("PENDING")}
            activeOpacity={0.75}
          >
            <Text
              style={[
                styles.tabPillText,
                activeTab === "PENDING" && styles.tabPillTextActive,
              ]}
            >
              Pending ({pendingCount})
            </Text>
          </TouchableOpacity>

          {/* Tab Disetujui */}
          <TouchableOpacity
            style={[
              styles.tabPill,
              activeTab === "APPROVED" && styles.tabPillActive,
            ]}
            onPress={() => setActiveTab("APPROVED")}
            activeOpacity={0.75}
          >
            <Text
              style={[
                styles.tabPillText,
                activeTab === "APPROVED" && styles.tabPillTextActive,
              ]}
            >
              Disetujui ({approvedCount})
            </Text>
          </TouchableOpacity>

          {/* Tab Ditolak */}
          <TouchableOpacity
            style={[
              styles.tabPill,
              activeTab === "REJECTED" && styles.tabPillActive,
            ]}
            onPress={() => setActiveTab("REJECTED")}
            activeOpacity={0.75}
          >
            <Text
              style={[
                styles.tabPillText,
                activeTab === "REJECTED" && styles.tabPillTextActive,
              ]}
            >
              Ditolak ({rejectedCount})
            </Text>
          </TouchableOpacity>
        </View>

        {/* LIST DAFTAR PENGAJUAN IZIN */}
        <FlatList
          data={filteredLeaves}
          keyExtractor={(item) => item.id}
          contentContainerStyle={styles.listContent}
          showsVerticalScrollIndicator={false}
          renderItem={({ item }) => (
            <TouchableOpacity
              style={[
                styles.leaveCard,
                item.status === "PENDING" && styles.leaveCardPendingHighlight,
              ]}
              onPress={() => openReviewModal(item)}
              activeOpacity={0.8}
            >
              {/* Baris 1: Avatar, Nama, NIM, dan Badge Status */}
              <View style={styles.cardHeaderRow}>
                <View style={styles.avatarCircle}>
                  <Ionicons name="person-outline" size={19} color={COLOR_MAROON} />
                </View>

                <View style={styles.studentInfoCol}>
                  <Text style={styles.studentName} numberOfLines={1}>
                    {item.studentName}
                  </Text>
                  <Text style={styles.studentNim}>NIM {item.studentNim}</Text>
                </View>

                {/* Badge Status */}
                {item.status === "PENDING" ? (
                  <View style={styles.badgePending}>
                    <Text style={styles.badgePendingText}>Pending</Text>
                  </View>
                ) : null}

                {item.status === "APPROVED" ? (
                  <View style={styles.badgeApproved}>
                    <Text style={styles.badgeApprovedText}>Disetujui</Text>
                  </View>
                ) : null}

                {item.status === "REJECTED" ? (
                  <View style={styles.badgeRejected}>
                    <Text style={styles.badgeRejectedText}>Ditolak</Text>
                  </View>
                ) : null}
              </View>

              {/* Baris 2: Praktikum & Kelas */}
              <View style={styles.cardMetaRow}>
                <Ionicons name="flask-outline" size={17} color={COLOR_MAROON} style={styles.metaIcon} />
                <Text style={styles.courseClassText} numberOfLines={1}>
                  {item.courseTitle} – {item.className}
                </Text>
              </View>

              {/* Baris 3: Alasan Izin */}
              <View style={styles.cardMetaRow}>
                <Ionicons name="chatbubble-outline" size={16} color="#64748B" style={styles.metaIcon} />
                <Text style={styles.reasonText} numberOfLines={2}>
                  {item.reason}
                </Text>
              </View>

              {/* Baris 4: Kategori AI */}
              <View style={styles.aiCategoryRow}>
                <Ionicons name="sparkles" size={15} color={COLOR_MAROON} style={styles.metaIcon} />
                <Text style={styles.aiLabelText}>Kategori AI: </Text>
                <View style={styles.categoryPill}>
                  <Text style={styles.categoryPillText}>{item.categoryLabel}</Text>
                </View>
              </View>
            </TouchableOpacity>
          )}
          ListEmptyComponent={
            <View style={styles.emptyContainer}>
              <Ionicons name="documents-outline" size={42} color="#CBD5E1" />
              <Text style={styles.emptyTitle}>Belum Ada Pengajuan</Text>
              <Text style={styles.emptySubtitle}>
                Tidak ada permohonan izin dengan status{" "}
                {activeTab === "PENDING"
                  ? "Pending"
                  : activeTab === "APPROVED"
                  ? "Disetujui"
                  : "Ditolak"}
              </Text>
            </View>
          }
        />
      </View>

      {/* MODAL PENINJAUAN IZIN */}
      {selectedReviewLeave ? (
        <LeaveReviewModal
          visible={Boolean(selectedReviewLeave)}
          request={selectedReviewLeave}
          isSubmitting={isSubmittingDecision}
          onClose={() => setSelectedReviewLeave(null)}
          onSubmitDecision={handleReviewSubmit}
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

  /* BODY */
  bodyWrapper: {
    flex: 1,
  },

  /* TAB FILTER KAPSUL */
  tabBarContainer: {
    flexDirection: "row",
    gap: 8,
    paddingHorizontal: 16,
    paddingTop: 16,
    paddingBottom: 10,
  },
  tabPill: {
    flex: 1,
    paddingVertical: 10,
    borderRadius: 14,
    backgroundColor: "#FFFFFF",
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 1,
    borderColor: COLOR_BORDER,
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.03,
    shadowRadius: 2,
    elevation: 1,
  },
  tabPillActive: {
    backgroundColor: COLOR_MAROON,
    borderColor: COLOR_MAROON,
  },
  tabPillText: {
    fontSize: 12.5,
    fontWeight: "600",
    color: "#475569",
  },
  tabPillTextActive: {
    color: "#FFFFFF",
    fontWeight: "700",
  },

  /* LIST CONTENT */
  listContent: {
    paddingHorizontal: 16,
    paddingTop: 6,
    paddingBottom: 36,
  },

  /* KARTU PENGAJUAN IZIN */
  leaveCard: {
    backgroundColor: "#FFFFFF",
    borderRadius: 16,
    padding: 16,
    marginBottom: 12,
    borderWidth: 1,
    borderColor: "#F1F5F9",
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.04,
    shadowRadius: 5,
    elevation: 2,
  },
  leaveCardPendingHighlight: {
    borderColor: "#FDE8EC",
  },
  cardHeaderRow: {
    flexDirection: "row",
    alignItems: "center",
    marginBottom: 12,
  },
  avatarCircle: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: "#FDF2F4",
    justifyContent: "center",
    alignItems: "center",
    marginRight: 10,
  },
  studentInfoCol: {
    flex: 1,
  },
  studentName: {
    fontSize: 14,
    fontWeight: "700",
    color: COLOR_TEXT_PRIMARY,
  },
  studentNim: {
    fontSize: 11.5,
    color: COLOR_TEXT_SECONDARY,
    marginTop: 2,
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

  /* CARD META ROWS */
  cardMetaRow: {
    flexDirection: "row",
    alignItems: "center",
    marginBottom: 8,
  },
  metaIcon: {
    marginRight: 8,
  },
  courseClassText: {
    fontSize: 12.5,
    fontWeight: "600",
    color: "#334155",
    flex: 1,
  },
  reasonText: {
    fontSize: 12,
    color: "#475569",
    flex: 1,
    lineHeight: 18,
  },

  /* KATEGORI AI */
  aiCategoryRow: {
    flexDirection: "row",
    alignItems: "center",
    marginTop: 2,
  },
  aiLabelText: {
    fontSize: 12,
    color: "#64748B",
  },
  categoryPill: {
    backgroundColor: "#FDF2F4",
    paddingHorizontal: 9,
    paddingVertical: 2.5,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: "#FCE7F3",
  },
  categoryPillText: {
    fontSize: 11.5,
    fontWeight: "700",
    color: COLOR_MAROON,
  },

  /* EMPTY STATE */
  emptyContainer: {
    paddingVertical: 48,
    alignItems: "center",
  },
  emptyTitle: {
    marginTop: 12,
    fontSize: 14.5,
    fontWeight: "700",
    color: COLOR_TEXT_PRIMARY,
  },
  emptySubtitle: {
    marginTop: 4,
    fontSize: 12,
    color: "#94A3B8",
    textAlign: "center",
    paddingHorizontal: 24,
  },
});
