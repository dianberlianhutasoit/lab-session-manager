import { Ionicons } from "@expo/vector-icons";
import { Stack, useRouter } from "expo-router";
import { StatusBar } from "expo-status-bar";
import React, { useMemo, useState } from "react";
import {
  FlatList,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { useSessionContext } from "@/context/session-context";
import type { LeaveCategory, LeaveStatus } from "@/types";
import { BatikBackground } from "@/components/common/batik-background";
import { pickCourseIcon } from "@/utils/course-icon";

// Palette warna desain Labora
const COLOR_MAROON = "#64102A";
const COLOR_BG = "#FDFBF9";
const COLOR_TEXT_PRIMARY = "#0F172A";
const COLOR_TEXT_SECONDARY = "#64748B";
const COLOR_BORDER = "#E2E8F0";

// Tipe representasi data tampilan kelola izin asisten
interface LeaveDisplayItem {
  id: string;
  studentName: string;
  studentNim: string;
  courseTitle: string;
  /** Nama mata praktikum dari schedule, hanya untuk memilih ikon (tidak ditampilkan). */
  courseName?: string;
  className: string;
  reason: string;
  categoryLabel: string;
  category: LeaveCategory;
  status: LeaveStatus;
  submittedAt: string;
  attachmentName?: string;
  reviewerNote?: string;
}

export default function AsistenIzinScreen() {
  const router = useRouter();
  const safeAreaInsets = useSafeAreaInsets();
  const {
    leaveRequests,
    schedules,
    getLeaveSession,
    classes,
    users,
  } = useSessionContext();

  const [activeTab, setActiveTab] = useState<"PENDING" | "APPROVED" | "REJECTED">("PENDING");

  // Data pengajuan izin murni 100% dari database context
  const leaveList = useMemo<LeaveDisplayItem[]>(() => {
    return leaveRequests.map((req) => {
      const userMatch = users.find((u) => u.id === req.userId);
      const sessionMatch = getLeaveSession(req.sessionId);
      const scheduleMatch = schedules.find((sch) => sch.id === sessionMatch?.scheduleId);
      const classMatch = classes.find((c) => c.id === (scheduleMatch?.classId ?? sessionMatch?.labId ?? req.labId));

      const studentName = req.userName || userMatch?.name || "Praktikan";
      const studentNim = userMatch?.nim || "-";
      const courseTitle = scheduleMatch?.courseName || classMatch?.title || "Praktikum";
      const className = scheduleMatch?.className || classMatch?.className || "-";

      let categoryLabel = "Lainnya";
      if (req.category === "SAKIT") categoryLabel = "Sakit";
      else if (req.category === "DISPENSASI" || req.category === "IZIN_AKADEMIK") categoryLabel = "Akademik";
      else if (req.category === "LAINNYA") categoryLabel = "Urusan Pribadi";

      return {
        id: req.id,
        studentName,
        studentNim,
        courseTitle,
        courseName: scheduleMatch?.courseName,
        className,
        reason: req.reason,
        categoryLabel,
        category: req.category,
        status: req.status,
        submittedAt: req.submittedAt,
        attachmentName: req.attachmentName,
        reviewerNote: req.reviewerNote,
      };
    });
  }, [leaveRequests, users, getLeaveSession, schedules, classes]);

  // Hitungan jumlah per kategori status
  const pendingCount = useMemo(() => {
    return leaveList.filter((l) => l.status === "PENDING").length;
  }, [leaveList]);

  const approvedCount = useMemo(() => {
    return leaveList.filter((l) => l.status === "APPROVED").length;
  }, [leaveList]);

  const rejectedCount = useMemo(() => {
    return leaveList.filter((l) => l.status === "REJECTED").length;
  }, [leaveList]);

  // Filter list sesuai tab yang aktif
  const filteredLeaves = useMemo(() => {
    return leaveList.filter((l) => l.status === activeTab);
  }, [leaveList, activeTab]);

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

          <Text style={styles.headerTitle}>Kelola Izin</Text>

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
              onPress={() => router.push(`/praktikan/detail-izin?id=${item.id}` as any)}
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
                <Ionicons name={pickCourseIcon(item.courseName || item.courseTitle)} size={17} color={COLOR_MAROON} style={styles.metaIcon} />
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
