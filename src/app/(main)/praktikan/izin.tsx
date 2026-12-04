import React, { useEffect, useState, useMemo } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  TextInput,
  ScrollView,
  Alert,
  Modal,
  KeyboardAvoidingView,
  Platform,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { Ionicons } from '@expo/vector-icons';

import { useSessionContext } from '@/context/session-context';
import type { PermissionCategory } from '@/types';
import { BatikBackground } from '@/components/common/batik-background';
import { getLeaveBlockReason } from '@/utils/leave-eligibility';
import { formatLeaveAttachmentSize, pickLeaveAttachment, type LeaveAttachmentInput } from '@/features/presensi/services/leave-api';
import { formatClassTitle } from '@/utils/class-title';
import { pickCourseIcon } from '@/utils/course-icon';

// Palette warna desain Labora
const COLOR_MAROON = '#64102A';
const COLOR_BUTTON = '#791636';
const COLOR_BG = '#FFFFFF';
const COLOR_TEXT_PRIMARY = '#1E293B';
const COLOR_TEXT_SECONDARY = '#64748B';
const COLOR_BORDER = '#E2E8F0';

interface SessionOption {
  id: string;
  courseTitle: string;
  sessionNumber: number;
  className: string;
  dateStr: string;
  timeStr: string;
  roomStr: string;
}

export default function IzinScreen() {
  const router = useRouter();
  const safeAreaInsets = useSafeAreaInsets();
  const { sessionId } = useLocalSearchParams<{ sessionId?: string }>();
  const { schedules, sessions, labMembers, currentStudentId, leaveRequests, attendance, addPermission } = useSessionContext();
  const requestedSessionIds = useMemo(
    () => new Set(leaveRequests.filter(item => item.userId === currentStudentId).map(item => item.sessionId)),
    [leaveRequests, currentStudentId]
  );
  // Waktu acuan syarat izin, diperbarui tiap menit agar sesi yang baru berakhir ikut hilang
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 60_000);
    return () => clearInterval(timer);
  }, []);
  const availableSessions = useMemo<SessionOption[]>(() => {
    const labIds = new Set(labMembers.filter(member => member.userId === currentStudentId &&
      member.role === 'praktikan' && member.isActive === true).map(member => member.labId));
    return sessions.flatMap(sess => {
      // Sesi kelas sendiri, belum pernah diajukan, belum presensi, belum berakhir, dan maksimal 7 hari ke depan
      if (!sess.labId || !labIds.has(sess.labId) || requestedSessionIds.has(sess.id) ||
          getLeaveBlockReason(sess, currentStudentId, attendance, now)) return [];
      const sch = schedules.find(item => item.id === sess.scheduleId);
      if (!sch) return [];
      // "Sistem Operasi A1": nama praktikum + nama kelas (tanpa dobel bila nama kelas sudah memuatnya)
      const labName = sch.className?.trim() ?? '';
      const classTitle = formatClassTitle(sch.courseName, sch.className, sch.title);
      const place = [sch.roomName, sch.building && sch.building !== sch.roomName ? sch.building : undefined]
        .filter(Boolean).join(' · ');
      return [{ id: sess.id, courseTitle: classTitle, sessionNumber: sch.sessionNumber ?? 0,
        className: labName || '–', dateStr: sch.date,
        timeStr: `${sch.startTime}–${sch.endTime} WIB`, roomStr: place || '-' }];
    });
  }, [sessions, schedules, labMembers, currentStudentId, requestedSessionIds, attendance, now]);
  const [selectedSessionId, setSelectedSessionId] = useState(sessionId ?? '');
  const selectedId = selectedSessionId;
  const selectedSession = availableSessions.find(item => item.id === selectedId);
  // Sesi dari parameter (mis. tombol izin di detail sesi) yang tidak memenuhi syarat: tampilkan alasannya
  const selectedBlockedMessage = useMemo(() => {
    if (!selectedId || selectedSession) return null;
    const sess = sessions.find(item => item.id === selectedId);
    if (!sess) return null;
    if (requestedSessionIds.has(sess.id)) return 'Anda sudah pernah mengajukan izin untuk sesi ini.';
    return getLeaveBlockReason(sess, currentStudentId, attendance, now);
  }, [selectedId, selectedSession, sessions, requestedSessionIds, currentStudentId, attendance, now]);
  const [isSessionModalVisible, setIsSessionModalVisible] = useState(false);

  // Form state
  const [reason, setReason] = useState('');
  const [attachment, setAttachment] = useState<LeaveAttachmentInput | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  // Deteksi Kategori AI secara otomatis berdasarkan teks alasan.
  // null = belum ada kata kunci yang cocok (termasuk saat alasan masih kosong).
  const detectedCategory = useMemo<{
    label: string;
    category: PermissionCategory;
    icon: keyof typeof Ionicons.glyphMap;
  } | null>(() => {
    const lower = reason.toLowerCase();
    if (!lower.trim()) return null;
    if (
      lower.includes('sakit') ||
      lower.includes('demam') ||
      lower.includes('dokter') ||
      lower.includes('flu') ||
      lower.includes('rawat') ||
      /\brs\b/.test(lower) ||
      lower.includes('opname') ||
      lower.includes('pusing')
    ) {
      return { label: 'Sakit', category: 'SAKIT', icon: 'heart' };
    }
    if (
      lower.includes('lomba') ||
      lower.includes('seminar') ||
      lower.includes('sidang') ||
      lower.includes('kuliah') ||
      lower.includes('konferensi') ||
      lower.includes('ujian')
    ) {
      return { label: 'Akademik', category: 'AKADEMIK', icon: 'school' };
    }
    if (
      lower.includes('keluarga') ||
      lower.includes('nikah') ||
      lower.includes('duka') ||
      lower.includes('acara') ||
      lower.includes('pulang')
    ) {
      return { label: 'Urusan Pribadi', category: 'LAINNYA', icon: 'people' };
    }
    return null;
  }, [reason]);

  const selectFile = async () => {
    try {
      const selected = await pickLeaveAttachment();
      if (selected) setAttachment(selected);
    } catch (error) {
      Alert.alert('Gagal Memilih Lampiran', error instanceof Error ? error.message : 'File tidak dapat dibuka.');
    }
  };

  const handleSelectFile = () => {
    if (attachment) {
      Alert.alert(
        'Kelola Lampiran',
        attachment.name,
        [
          { text: 'Batal', style: 'cancel' },
          { text: 'Ganti', onPress: () => void selectFile() },
          { text: 'Hapus', style: 'destructive', onPress: () => setAttachment(null) },
        ]
      );
      return;
    }

    void selectFile();
  };

  // Submit pengajuan izin
  const handleSubmit = async () => {
    if (!selectedSession) return;
    if (reason.trim().length < 5) {
      Alert.alert(
        'Alasan Belum Lengkap',
        'Harap tuliskan alasan izin Anda dengan jelas (minimal 5 karakter).'
      );
      return;
    }

    setIsSubmitting(true);

    try {
      await addPermission({
          sessionId: selectedSession.id,
          reason: reason.trim(),
          // Tidak terdeteksi dikirim sebagai LAINNYA (kategori yang diterima server)
          category: detectedCategory?.category ?? 'LAINNYA',
          sentiment: 'netral',
          aiAnalysis: `Kategori AI: ${detectedCategory?.label ?? 'Lainnya'}`,
          attachment: attachment ?? undefined,
      });

      Alert.alert(
        'Pengajuan Berhasil',
        'Permohonan izin Anda berhasil diajukan dan sedang menunggu verifikasi asisten.',
        [
          {
            text: 'OK',
            onPress: () => {
              setReason('');
              setAttachment(null);
              router.push('/praktikan/riwayat' as any);
            },
          },
        ]
      );
    } catch (error) {
      Alert.alert(
        'Gagal Mengajukan',
        error instanceof Error ? error.message : 'Terjadi kendala saat mengirimkan izin.'
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <View style={styles.screen}>
      <StatusBar style="light" />

      {/* ================= 1. HEADER SEAMLESS BATIK ================= */}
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
                router.replace('/praktikan' as any);
              }
            }}
            style={styles.backButton}
            hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}
            activeOpacity={0.7}
          >
            <Ionicons name="arrow-back" size={24} color="#FFFFFF" />
          </TouchableOpacity>

          <Text style={styles.headerTitle}>Ajukan Izin</Text>

          <View style={styles.headerPlaceholder} />
        </View>
      </View>

      {/* ================= 2. FORM BODY DENGAN BACKGROUND SEAMLESS ================= */}
      <KeyboardAvoidingView
        style={{ flex: 1 }}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <ScrollView
          contentContainerStyle={[
            styles.scrollContent,
            { paddingBottom: Math.max(safeAreaInsets.bottom, 24) + 20 },
          ]}
          showsVerticalScrollIndicator={false}
        >
          {/* ================= 3. CARD RINGKASAN SESI PRAKTIKUM ================= */}
          {selectedSession && <View style={styles.sessionCard}>
            {/* Soft pink wave accent */}
            <View style={styles.sessionCardAccent} />

            <View style={styles.sessionCardTop}>
              <View style={styles.courseIconContainer}>
                <Ionicons name={pickCourseIcon(selectedSession.courseTitle)} size={24} color="#FFFFFF" />
              </View>

              <View style={styles.courseInfoContainer}>
                <Text style={styles.courseTitle}>{selectedSession.courseTitle}</Text>
                <Text style={styles.sessionNumber}>
                  Pertemuan ke-{selectedSession.sessionNumber}
                </Text>
              </View>

              {/* Badge kelas hanya bila nama kelas belum ada di judul */}
              {!selectedSession.courseTitle.endsWith(selectedSession.className) ? (
                <View style={styles.classBadge}>
                  <Text style={styles.classBadgeText}>{selectedSession.className}</Text>
                </View>
              ) : null}
            </View>

            <View style={styles.sessionCardDivider} />

            <View style={styles.sessionCardBottom}>
              <View style={styles.metaItem}>
                <Ionicons name="calendar-outline" size={13} color="#64102A" style={{ marginRight: 4 }} />
                <Text style={styles.metaText}>{selectedSession.dateStr}</Text>
              </View>

              <View style={styles.metaItem}>
                <Ionicons name="time-outline" size={13} color="#64102A" style={{ marginRight: 4 }} />
                <Text style={styles.metaText}>{selectedSession.timeStr}</Text>
              </View>

              <View style={styles.metaItem}>
                <Ionicons name="location-outline" size={13} color="#64102A" style={{ marginRight: 4 }} />
                <Text style={styles.metaText} numberOfLines={1}>
                  {selectedSession.roomStr}
                </Text>
              </View>
            </View>
          </View>

          }
          {/* ================= 4. FIELD: PILIH SESI ================= */}
          <View style={styles.formGroup}>
            <Text style={styles.fieldLabel}>
              Pilih Sesi <Text style={styles.requiredAsterisk}>*</Text>
            </Text>

            <TouchableOpacity
              style={styles.dropdownSelector}
              onPress={() => setIsSessionModalVisible(true)}
              activeOpacity={0.7}
            >
              <Text style={styles.dropdownText} numberOfLines={1}>
                {selectedSession ? `${selectedSession.courseTitle} – Pertemuan ke-${selectedSession.sessionNumber}`
                  : selectedBlockedMessage ? selectedBlockedMessage
                    : 'Pilih sesi yang masih menerima pengajuan izin'}
              </Text>
              <Ionicons name="chevron-down" size={18} color="#64748B" />
            </TouchableOpacity>
          </View>

          {/* ================= 5. FIELD: ALASAN IZIN ================= */}
          <View style={styles.formGroup}>
            <Text style={styles.fieldLabel}>
              Alasan Izin <Text style={styles.requiredAsterisk}>*</Text>
            </Text>

            <View style={styles.textAreaContainer}>
              <TextInput
                style={styles.textAreaInput}
                placeholder="Jelaskan alasan pengajuan izin Anda..."
                placeholderTextColor="#94A3B8"
                multiline
                maxLength={500}
                value={reason}
                onChangeText={setReason}
                textAlignVertical="top"
              />
              <Text style={styles.charCounter}>{reason.length}/500</Text>
            </View>

            <View style={styles.helperRow}>
              <Ionicons
                name="information-circle-outline"
                size={14}
                color="#64748B"
                style={{ marginRight: 5, marginTop: 1 }}
              />
              <Text style={styles.helperText}>
                Tuliskan alasan izin secara jelas dan sesuai kondisi sebenarnya (maks. 500 karakter).
              </Text>
            </View>
          </View>

          {/* ================= 6. FIELD: LAMPIRAN BUKTI (OPSIONAL) ================= */}
          <View style={styles.formGroup}>
            <Text style={styles.fieldLabel}>Lampiran Bukti (Opsional)</Text>

            <View style={styles.uploadBox}>
              <View style={styles.uploadIconCircle}>
                <Ionicons name="cloud-upload-outline" size={22} color={COLOR_BUTTON} />
              </View>

              <View style={styles.uploadInfoCol}>
                <Text style={styles.uploadTitle}>
                  {attachment ? attachment.name : 'Unggah bukti pendukung'}
                </Text>
                <Text style={styles.uploadSubtitle} numberOfLines={2}>
                  {attachment
                    ? `Ukuran file: ${formatLeaveAttachmentSize(attachment.size)}`
                    : 'Contoh: surat keterangan dokter, hasil pemeriksaan, atau dokumen relevan lainnya.'}
                </Text>
                <Text style={styles.uploadMeta}>
                  Format: JPG, PNG, atau PDF | Maks. 5 MB
                </Text>
              </View>

              <TouchableOpacity
                style={[
                  styles.selectFileButton,
                  attachment && styles.selectFileButtonActive,
                ]}
                onPress={handleSelectFile}
                disabled={isSubmitting}
                activeOpacity={0.7}
              >
                <Ionicons
                  name={attachment ? 'close-circle-outline' : 'document-text-outline'}
                  size={14}
                  color={COLOR_BUTTON}
                  style={{ marginRight: 4 }}
                />
                <Text style={styles.selectFileButtonText}>
                  {attachment ? 'Kelola' : 'Pilih File'}
                </Text>
              </TouchableOpacity>
            </View>
          </View>

          {/* ================= 7. KATEGORI AI ================= */}
          <View style={styles.aiCard}>
            <View style={styles.aiCardHeaderRow}>
              <View style={styles.aiCardTitleGroup}>
                <Ionicons name="sparkles" size={15} color="#E11D48" style={{ marginRight: 6 }} />
                <Text style={styles.aiCardTitle}>Kategori AI</Text>
                <Ionicons
                  name="information-circle-outline"
                  size={14}
                  color="#94A3B8"
                  style={{ marginLeft: 6 }}
                />
              </View>

              {/* Robot Mascot Icon */}
              <View style={styles.robotIllustration}>
                <Text style={{ fontSize: 24 }}>🤖</Text>
              </View>
            </View>

            {/* Pill Terdeteksi */}
            {detectedCategory ? (
              <View style={styles.detectedBadge}>
                <Ionicons
                  name={detectedCategory.icon}
                  size={13}
                  color="#E11D48"
                  style={{ marginRight: 5 }}
                />
                <Text style={styles.detectedBadgeText}>
                  Terdeteksi: {detectedCategory.label}
                </Text>
              </View>
            ) : (
              <View style={[styles.detectedBadge, styles.undetectedBadge]}>
                <Ionicons
                  name="help-circle-outline"
                  size={13}
                  color="#64748B"
                  style={{ marginRight: 5 }}
                />
                <Text style={[styles.detectedBadgeText, styles.undetectedBadgeText]}>
                  Belum terdeteksi
                </Text>
              </View>
            )}

            <Text style={styles.aiDescription}>
              AI membantu mengelompokkan alasan izin berdasarkan isi alasan yang Anda tulis. Hasil ini bersifat bantuan dan tidak menentukan keputusan akhir.
            </Text>
          </View>

          {/* ================= 8. TOMBOL AJUKAN IZIN ================= */}
          <TouchableOpacity
            style={[
              styles.submitButton,
              isSubmitting && { opacity: 0.7 },
            ]}
            onPress={handleSubmit}
            disabled={isSubmitting || !selectedSession}
            activeOpacity={0.8}
          >
            <Ionicons
              name="paper-plane"
              size={16}
              color="#FFFFFF"
              style={{ marginRight: 8 }}
            />
            <Text style={styles.submitButtonText}>
              {isSubmitting ? (attachment ? 'Mengunggah lampiran...' : 'Mengirim...') : 'Ajukan Izin'}
            </Text>
          </TouchableOpacity>
        </ScrollView>
      </KeyboardAvoidingView>

      {/* ================= MODAL PILIH SESI ================= */}
      <Modal
        visible={isSessionModalVisible}
        transparent
        animationType="fade"
        onRequestClose={() => setIsSessionModalVisible(false)}
      >
        <TouchableOpacity
          style={styles.modalOverlay}
          activeOpacity={1}
          onPress={() => setIsSessionModalVisible(false)}
        >
          <View style={styles.modalCard}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>Pilih Sesi Praktikum</Text>
              <TouchableOpacity
                onPress={() => setIsSessionModalVisible(false)}
                hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
              >
                <Ionicons name="close" size={20} color="#64748B" />
              </TouchableOpacity>
            </View>

            {availableSessions.map((item) => (
              <TouchableOpacity
                key={item.id}
                style={[
                  styles.sessionModalItem,
                  selectedSession?.id === item.id && styles.sessionModalItemActive,
                ]}
                onPress={() => {
                  setSelectedSessionId(item.id);
                  setIsSessionModalVisible(false);
                }}
              >
                <View style={{ flex: 1 }}>
                  <Text style={styles.sessionModalItemTitle}>
                    {item.courseTitle}
                  </Text>
                  <Text style={styles.sessionModalItemSub}>
                    Pertemuan ke-{item.sessionNumber}
                  </Text>
                </View>
                {selectedSession?.id === item.id ? (
                  <Ionicons name="checkmark-circle" size={20} color={COLOR_MAROON} />
                ) : null}
              </TouchableOpacity>
            ))}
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
    overflow: 'hidden',
    paddingBottom: 14,
  },
  headerContent: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 6,
  },
  backButton: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerTitle: {
    fontSize: 18,
    fontWeight: '700',
    color: '#FFFFFF',
    textAlign: 'center',
  },
  headerPlaceholder: {
    width: 36,
    height: 36,
  },

  scrollContent: {
    paddingHorizontal: 16,
    paddingTop: 16,
  },

  /* CARD RINGKASAN SESI */
  sessionCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 18,
    borderWidth: 1,
    borderColor: '#F3E8E8',
    padding: 16,
    marginBottom: 16,
    position: 'relative',
    overflow: 'hidden',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.04,
    shadowRadius: 6,
    elevation: 2,
  },
  sessionCardAccent: {
    position: 'absolute',
    top: 0,
    right: 0,
    width: 120,
    height: 80,
    backgroundColor: '#FCE7F3',
    opacity: 0.35,
    borderBottomLeftRadius: 80,
  },
  sessionCardTop: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  courseIconContainer: {
    width: 44,
    height: 44,
    borderRadius: 12,
    backgroundColor: COLOR_MAROON,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 12,
  },
  courseInfoContainer: {
    flex: 1,
  },
  courseTitle: {
    fontSize: 15.5,
    fontWeight: '700',
    color: COLOR_TEXT_PRIMARY,
  },
  sessionNumber: {
    fontSize: 12.5,
    color: COLOR_TEXT_SECONDARY,
    marginTop: 2,
  },
  classBadge: {
    backgroundColor: '#FFE4E6',
    paddingHorizontal: 9,
    paddingVertical: 3,
    borderRadius: 8,
  },
  classBadgeText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#9F1239',
  },
  sessionCardDivider: {
    height: 1,
    backgroundColor: '#F1E9E9',
    marginVertical: 12,
  },
  sessionCardBottom: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    flexWrap: 'wrap',
    gap: 8,
  },
  metaItem: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  metaText: {
    fontSize: 11.5,
    color: COLOR_TEXT_SECONDARY,
    fontWeight: '500',
  },

  /* FORM FIELDS */
  formGroup: {
    marginBottom: 16,
  },
  fieldLabel: {
    fontSize: 13,
    fontWeight: '700',
    color: COLOR_TEXT_PRIMARY,
    marginBottom: 8,
  },
  requiredAsterisk: {
    color: '#E11D48',
  },
  dropdownSelector: {
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: COLOR_BORDER,
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 12,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  dropdownText: {
    fontSize: 13,
    color: COLOR_TEXT_PRIMARY,
    flex: 1,
    marginRight: 8,
  },

  /* TEXT AREA */
  textAreaContainer: {
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: COLOR_BORDER,
    borderRadius: 14,
    padding: 12,
  },
  textAreaInput: {
    fontSize: 13,
    color: COLOR_TEXT_PRIMARY,
    minHeight: 90,
    lineHeight: 18,
    padding: 0,
  },
  charCounter: {
    alignSelf: 'flex-end',
    fontSize: 11,
    color: '#94A3B8',
    marginTop: 6,
  },
  helperRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    marginTop: 6,
  },
  helperText: {
    fontSize: 11,
    color: COLOR_TEXT_SECONDARY,
    lineHeight: 15,
    flex: 1,
  },

  /* UPLOAD ATTACHMENT BOX */
  uploadBox: {
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderStyle: 'dashed',
    borderColor: '#E2E8F0',
    borderRadius: 14,
    padding: 12,
    flexDirection: 'row',
    alignItems: 'center',
  },
  uploadIconCircle: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: '#FDF2F4',
    alignItems: 'center',
    justifyContent: 'center',
  },
  uploadInfoCol: {
    flex: 1,
    marginHorizontal: 10,
  },
  uploadTitle: {
    fontSize: 12.5,
    fontWeight: '700',
    color: COLOR_TEXT_PRIMARY,
  },
  uploadSubtitle: {
    fontSize: 10.5,
    color: COLOR_TEXT_SECONDARY,
    marginTop: 1,
    lineHeight: 14,
  },
  uploadMeta: {
    fontSize: 9.5,
    color: '#94A3B8',
    marginTop: 2,
  },
  selectFileButton: {
    borderWidth: 1.5,
    borderColor: COLOR_BUTTON,
    backgroundColor: '#FFFFFF',
    borderRadius: 8,
    paddingHorizontal: 9,
    paddingVertical: 6,
    flexDirection: 'row',
    alignItems: 'center',
  },
  selectFileButtonActive: {
    borderColor: '#E11D48',
  },
  selectFileButtonText: {
    fontSize: 11.5,
    fontWeight: '700',
    color: COLOR_BUTTON,
  },

  /* KATEGORI AI */
  aiCard: {
    backgroundColor: '#FFF5F5',
    borderWidth: 1,
    borderColor: '#FED7D7',
    borderRadius: 16,
    padding: 14,
    marginBottom: 20,
  },
  aiCardHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 8,
  },
  aiCardTitleGroup: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  aiCardTitle: {
    fontSize: 13,
    fontWeight: '700',
    color: COLOR_MAROON,
  },
  robotIllustration: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: '#FFE4E6',
    alignItems: 'center',
    justifyContent: 'center',
  },
  detectedBadge: {
    alignSelf: 'flex-start',
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#FFE4E6',
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 12,
    marginBottom: 8,
  },
  detectedBadgeText: {
    fontSize: 11.5,
    fontWeight: '700',
    color: '#9F1239',
  },
  undetectedBadge: {
    backgroundColor: '#F1F5F9',
  },
  undetectedBadgeText: {
    color: '#64748B',
  },
  aiDescription: {
    fontSize: 11,
    color: COLOR_TEXT_SECONDARY,
    lineHeight: 16,
  },

  /* TOMBOL AJUKAN IZIN */
  submitButton: {
    backgroundColor: COLOR_BUTTON,
    borderRadius: 14,
    paddingVertical: 13,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: COLOR_BUTTON,
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.25,
    shadowRadius: 5,
    elevation: 4,
  },
  submitButtonText: {
    fontSize: 14.5,
    fontWeight: '700',
    color: '#FFFFFF',
  },

  /* MODAL */
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.45)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 20,
  },
  modalCard: {
    width: '100%',
    maxWidth: 340,
    backgroundColor: '#FFFFFF',
    borderRadius: 18,
    padding: 16,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.2,
    shadowRadius: 8,
    elevation: 8,
  },
  modalHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 12,
    paddingBottom: 8,
    borderBottomWidth: 1,
    borderBottomColor: '#F1E9E9',
  },
  modalTitle: {
    fontSize: 15,
    fontWeight: '700',
    color: COLOR_TEXT_PRIMARY,
  },
  sessionModalItem: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 10,
    paddingHorizontal: 8,
    borderRadius: 10,
    marginBottom: 4,
  },
  sessionModalItemActive: {
    backgroundColor: '#FDF2F4',
  },
  sessionModalItemTitle: {
    fontSize: 13,
    fontWeight: '700',
    color: COLOR_TEXT_PRIMARY,
  },
  sessionModalItemSub: {
    fontSize: 11,
    color: COLOR_TEXT_SECONDARY,
    marginTop: 2,
  },
});
