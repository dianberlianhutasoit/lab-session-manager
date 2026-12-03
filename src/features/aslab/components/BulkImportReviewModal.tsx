import { Ionicons } from '@expo/vector-icons';
import { StatusBar } from 'expo-status-bar';
import React, { useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Dimensions,
  KeyboardAvoidingView,
  Modal,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  type TextInputProps,
  TouchableOpacity,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { AslabHeader } from '@/components/aslab/aslab-header';
import { AslabSelectField, type SelectOption } from '@/components/aslab/aslab-select-field';
import type { LabDoc, User } from '@/types';
import {
  validateBulkLabRows,
  validateBulkMemberRows,
  type BulkLabValidationContext,
} from '../bulk-import-utils';
import type { BulkImportType, BulkLabRow, BulkMemberRow } from '../types';

const { width: SCREEN_WIDTH } = Dimensions.get('window');
const SCALE = Math.min(Math.max(SCREEN_WIDTH / 402, 0.85), 1.25);
const s = (val: number) => Math.round(val * SCALE);

// Token warna mengikuti halaman aslab lain (gaya asprak)
const COLOR_BG = '#FBF9F9';
const COLOR_MAROON = '#64102A';
const COLOR_TEXT_DARK = '#1E293B';
const COLOR_TEXT_MUTED = '#64748B';
const COLOR_BORDER = '#E2E8F0';
const COLOR_CARD_BORDER = '#F1E9E9';
const COLOR_GREEN = '#16A34A';
const COLOR_RED = '#DC2626';

interface BulkImportReviewModalProps {
  visible: boolean;
  type: BulkImportType;
  targetLabel: string;
  fileName: string;
  labRows: BulkLabRow[];
  memberRows: BulkMemberRow[];
  users: User[];
  existingLabs?: readonly (Pick<LabDoc, 'id' | 'name' | 'courseId'> & { isActive?: boolean })[];
  targetCourseId?: string;
  /** Master ruangan aktif & nama praktikum untuk validasi baris kelas */
  labValidationContext?: BulkLabValidationContext;
  /** Default toleransi & denda dari praktikum target untuk baris baru */
  labDefaults?: { gracePeriodMinutes: number; lateFineAmount: number };
  existingActiveMemberUserIds?: readonly string[];
  courseConflictByUserId?: ReadonlyMap<string, string>;
  /** Bila diisi, editor hanya menampilkan baris ini (Edit Baris Ini) */
  focusRowId?: string | null;
  onUpdateLabRows: (rows: BulkLabRow[]) => void;
  onUpdateMemberRows: (rows: BulkMemberRow[]) => void;
  onClose: () => void;
  onCommit: () => Promise<void>;
}

type Decision = 'accepted' | 'denied';

/** Input berlabel kecil untuk mengedit sel baris import. */
function FieldInput({
  label,
  flex = 1,
  ...inputProps
}: { label: string; flex?: number } & TextInputProps) {
  return (
    <View style={{ flex }}>
      <Text style={styles.inputLabel}>{label}</Text>
      <TextInput style={styles.input} placeholderTextColor="#94A3B8" {...inputProps} />
    </View>
  );
}

/** Kerangka kartu satu baris: nomor, status, tombol Terima/Tolak, dan daftar error. */
function RowCard({
  rowNumber,
  decision,
  errors,
  validLabel,
  onDecision,
  onDelete,
  children,
}: {
  rowNumber: number;
  decision: Decision;
  errors: string[];
  validLabel: string;
  onDecision: (decision: Decision) => void;
  onDelete: () => void;
  children: React.ReactNode;
}) {
  const isAccepted = decision === 'accepted';
  const hasError = errors.length > 0;

  return (
    <View
      style={[
        styles.rowCard,
        isAccepted && hasError && styles.rowCardError,
        !isAccepted && styles.rowCardDenied,
      ]}
    >
      <View style={styles.rowHeader}>
        <View style={styles.rowTitleGroup}>
          <Text style={styles.rowNumber}>Baris #{rowNumber}</Text>
          <View style={[styles.statusPill, hasError ? styles.pillInvalid : styles.pillValid]}>
            <Ionicons
              name={hasError ? 'alert-circle' : 'checkmark-circle'}
              size={12}
              color={hasError ? COLOR_RED : COLOR_GREEN}
            />
            <Text
              style={[styles.statusPillText, { color: hasError ? COLOR_RED : COLOR_GREEN }]}
              numberOfLines={1}
            >
              {hasError ? 'Tidak Valid' : validLabel}
            </Text>
          </View>
        </View>

        <View style={styles.segment}>
          <TouchableOpacity
            style={[styles.segmentBtn, isAccepted && styles.segmentAcceptActive]}
            onPress={() => onDecision('accepted')}
            activeOpacity={0.8}
          >
            <Ionicons name="checkmark" size={14} color={isAccepted ? '#FFFFFF' : COLOR_GREEN} />
            <Text style={[styles.segmentText, { color: isAccepted ? '#FFFFFF' : COLOR_GREEN }]}>
              Terima
            </Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={[styles.segmentBtn, !isAccepted && styles.segmentDenyActive]}
            onPress={() => onDecision('denied')}
            activeOpacity={0.8}
          >
            <Ionicons name="close" size={14} color={!isAccepted ? '#FFFFFF' : COLOR_RED} />
            <Text style={[styles.segmentText, { color: !isAccepted ? '#FFFFFF' : COLOR_RED }]}>
              Tolak
            </Text>
          </TouchableOpacity>
        </View>
        <TouchableOpacity
          style={styles.deleteBtn}
          onPress={onDelete}
          activeOpacity={0.8}
          hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}
          accessibilityLabel={`Hapus baris ${rowNumber}`}
        >
          <Ionicons name="trash-outline" size={16} color={COLOR_RED} />
        </TouchableOpacity>
      </View>

      {hasError ? (
        <View style={styles.rowErrors}>
          {errors.map((err, i) => (
            <View key={i} style={styles.rowErrorLine}>
              <Ionicons name="information-circle-outline" size={14} color={COLOR_RED} />
              <Text style={styles.rowErrorText}>{err}</Text>
            </View>
          ))}
        </View>
      ) : null}

      <View style={styles.rowDivider} />
      {children}
    </View>
  );
}

export function BulkImportReviewModal({
  visible,
  type,
  targetLabel,
  fileName,
  labRows,
  memberRows,
  users,
  existingLabs,
  targetCourseId,
  labValidationContext,
  labDefaults,
  existingActiveMemberUserIds,
  courseConflictByUserId,
  focusRowId,
  onUpdateLabRows,
  onUpdateMemberRows,
  onClose,
  onCommit,
}: BulkImportReviewModalProps) {
  const insets = useSafeAreaInsets();
  const [committing, setCommitting] = useState(false);
  const [commitError, setCommitError] = useState<string | null>(null);

  const isLabMode = type === 'labs';
  const expectedRole: 'praktikan' | 'asprak' = type === 'asprak' ? 'asprak' : 'praktikan';

  const roomOptions = useMemo<SelectOption[]>(
    () =>
      (labValidationContext?.rooms ?? []).map((room) => ({
        value: room.id,
        label: room.name,
        subLabel: room.building,
      })),
    [labValidationContext?.rooms]
  );

  const revalidateLabRows = (rows: Omit<BulkLabRow, 'errors'>[]) =>
    validateBulkLabRows(rows, existingLabs, targetCourseId, labValidationContext);

  const revalidateMemberRows = (rows: Omit<BulkMemberRow, 'errors' | 'matchedUserId' | 'matchedUserName' | 'matchedUserRole'>[]) =>
    validateBulkMemberRows(rows, expectedRole, users, existingActiveMemberUserIds, courseConflictByUserId);

  const summary = useMemo(() => {
    const rows = isLabMode ? labRows : memberRows;
    const total = rows.length;
    const accepted = rows.filter((r) => r.decision === 'accepted');
    const acceptedValid = accepted.filter((r) => r.errors.length === 0).length;
    const acceptedInvalid = accepted.filter((r) => r.errors.length > 0).length;
    const denied = rows.filter((r) => r.decision === 'denied').length;
    return { total, acceptedCount: accepted.length, acceptedValid, acceptedInvalid, denied };
  }, [isLabMode, labRows, memberRows]);

  const handleLabFieldChange = (
    rowId: string,
    field: keyof Omit<BulkLabRow, 'rowId' | 'rowNumber' | 'decision' | 'errors'>,
    value: string
  ) => {
    const updated = labRows.map((row) =>
      row.rowId === rowId ? { ...row, [field]: value } : row
    );
    onUpdateLabRows(revalidateLabRows(updated));
  };

  /** Pilih ruangan dari master: nama & gedung ikut dari dokumen rooms. */
  const handleLabRoomChange = (rowId: string, roomId: string) => {
    const room = labValidationContext?.rooms?.find((item) => item.id === roomId);
    const updated = labRows.map((row) =>
      row.rowId === rowId
        ? { ...row, roomId, roomName: room?.name ?? '', building: room?.building ?? '' }
        : row
    );
    onUpdateLabRows(revalidateLabRows(updated));
  };

  const handleLabDecision = (rowId: string, decision: Decision) => {
    onUpdateLabRows(labRows.map((row) => (row.rowId === rowId ? { ...row, decision } : row)));
  };

  const handleMemberFieldChange = (
    rowId: string,
    field: 'userId' | 'email' | 'nim' | 'name',
    value: string
  ) => {
    const updated = memberRows.map((row) =>
      row.rowId === rowId ? { ...row, [field]: value } : row
    );
    onUpdateMemberRows(revalidateMemberRows(updated));
  };

  const handleMemberDecision = (rowId: string, decision: Decision) => {
    onUpdateMemberRows(
      memberRows.map((row) => (row.rowId === rowId ? { ...row, decision } : row))
    );
  };

  /** Buang baris salah input dari daftar import; sisa baris divalidasi ulang (duplikat ikut diperbarui). */
  const handleDeleteRow = (rowId: string) => {
    if (isLabMode) onUpdateLabRows(revalidateLabRows(labRows.filter((row) => row.rowId !== rowId)));
    else onUpdateMemberRows(revalidateMemberRows(memberRows.filter((row) => row.rowId !== rowId)));
    if (focusRowId === rowId) onClose();
  };

  // Mode "Edit Baris Ini": hanya baris terpilih yang ditampilkan
  const visibleLabRows = focusRowId ? labRows.filter((row) => row.rowId === focusRowId) : labRows;
  const visibleMemberRows = focusRowId
    ? memberRows.filter((row) => row.rowId === focusRowId)
    : memberRows;

  const handleAddEmptyRow = () => {
    if (isLabMode) {
      const nextNum = labRows.length + 2;
      const newDraft = {
        rowId: `lab-manual-${Date.now().toString(36)}`,
        rowNumber: nextNum,
        decision: 'accepted' as const,
        name: '',
        roomId: '',
        roomName: '',
        building: '',
        gracePeriodMinutes: String(labDefaults?.gracePeriodMinutes ?? 15),
        lateFineAmount: String(labDefaults?.lateFineAmount ?? 10000),
      };
      onUpdateLabRows(revalidateLabRows([...labRows, newDraft]));
    } else {
      const nextNum = memberRows.length + 2;
      const newDraft = {
        rowId: `member-manual-${Date.now().toString(36)}`,
        rowNumber: nextNum,
        decision: 'accepted' as const,
        userId: '',
        email: '',
        nim: '',
        name: '',
      };
      onUpdateMemberRows(revalidateMemberRows([...memberRows, newDraft]));
    }
  };

  const handleAcceptAllValid = () => {
    setCommitError(null);
    if (isLabMode) {
      onUpdateLabRows(
        labRows.map((r) => ({ ...r, decision: r.errors.length === 0 ? 'accepted' : 'denied' }))
      );
    } else {
      onUpdateMemberRows(
        memberRows.map((r) => ({
          ...r,
          decision: r.errors.length === 0 ? 'accepted' : 'denied',
        }))
      );
    }
  };

  const handleCommit = async () => {
    if (summary.acceptedInvalid > 0) {
      setCommitError(
        `Masih ada ${summary.acceptedInvalid} baris berstatus Terima yang belum valid. Perbaiki datanya atau ubah ke Tolak.`
      );
      return;
    }
    if (summary.acceptedValid === 0) {
      setCommitError('Minimal 1 baris harus berstatus Terima dan valid untuk disimpan.');
      return;
    }

    setCommitError(null);
    setCommitting(true);
    try {
      await onCommit();
      onClose();
    } catch (err) {
      setCommitError(err instanceof Error ? err.message : 'Gagal menyimpan data import.');
    } finally {
      setCommitting(false);
    }
  };

  const commitBlocked = committing || summary.acceptedValid === 0 || summary.acceptedInvalid > 0;

  const stats = [
    { label: 'Total', value: summary.total, color: COLOR_TEXT_DARK },
    { label: 'Siap Simpan', value: summary.acceptedValid, color: COLOR_GREEN },
    { label: 'Perlu Perbaikan', value: summary.acceptedInvalid, color: COLOR_RED },
    { label: 'Ditolak', value: summary.denied, color: COLOR_TEXT_MUTED },
  ];

  return (
    <Modal
      visible={visible}
      animationType="slide"
      onRequestClose={onClose}
      statusBarTranslucent
    >
      <StatusBar style="light" />
      <View style={styles.screen}>
        <AslabHeader
          variant="page"
          title={focusRowId ? 'Edit Baris' : 'Review Import'}
          onBack={onClose}
          rightIcon={focusRowId ? undefined : 'add'}
          onRightPress={focusRowId ? undefined : handleAddEmptyRow}
        />

        <KeyboardAvoidingView
          style={{ flex: 1 }}
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        >
          <ScrollView
            style={{ flex: 1 }}
            contentContainerStyle={styles.scrollContent}
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator={false}
          >
            {/* Info file & target */}
            <View style={styles.card}>
              <View style={styles.fileRow}>
                <View style={styles.fileIcon}>
                  <Ionicons name="document-text" size={20} color={COLOR_GREEN} />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={styles.fileName} numberOfLines={1}>
                    {fileName || 'Data import'}
                  </Text>
                  <Text style={styles.fileMeta} numberOfLines={1}>
                    Target: {targetLabel}
                  </Text>
                </View>
              </View>

              <View style={styles.statRow}>
                {stats.map((stat, i) => (
                  <View key={stat.label} style={[styles.statItem, i > 0 && styles.statItemDivider]}>
                    <Text style={[styles.statValue, { color: stat.color }]}>{stat.value}</Text>
                    <Text style={styles.statLabel} numberOfLines={1}>
                      {stat.label}
                    </Text>
                  </View>
                ))}
              </View>
            </View>

            {/* Aksi cepat (disembunyikan saat mengedit satu baris) */}
            {focusRowId ? null : (
            <View style={styles.quickRow}>
              <TouchableOpacity
                style={[styles.quickBtn, styles.quickBtnPrimary]}
                onPress={handleAcceptAllValid}
                activeOpacity={0.8}
              >
                <Ionicons name="checkmark-done" size={16} color={COLOR_MAROON} />
                <Text style={[styles.quickBtnText, { color: COLOR_MAROON }]} numberOfLines={1}>
                  Terima Valid & Tolak Error
                </Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={styles.quickBtn}
                onPress={handleAddEmptyRow}
                activeOpacity={0.8}
              >
                <Ionicons name="add" size={16} color={COLOR_TEXT_DARK} />
                <Text style={styles.quickBtnText}>Tambah Baris</Text>
              </TouchableOpacity>
            </View>
            )}

            {commitError ? (
              <View style={styles.errorBanner}>
                <Ionicons name="warning-outline" size={16} color={COLOR_RED} />
                <Text style={styles.errorBannerText}>{commitError}</Text>
              </View>
            ) : null}

            {(isLabMode ? labRows.length : memberRows.length) === 0 ? (
              <View style={[styles.card, styles.emptyCard]}>
                <Ionicons name="file-tray-outline" size={28} color="#94A3B8" />
                <Text style={styles.emptyText}>Belum ada baris. Ketuk + untuk menambah.</Text>
              </View>
            ) : null}

            {/* Daftar baris yang bisa diedit */}
            {isLabMode
              ? visibleLabRows.map((row) => (
                  <RowCard
                    key={row.rowId}
                    rowNumber={row.rowNumber}
                    decision={row.decision}
                    errors={row.errors}
                    validLabel="Valid"
                    onDecision={(d) => handleLabDecision(row.rowId, d)}
                    onDelete={() => handleDeleteRow(row.rowId)}
                  >
                    <View style={styles.gridRow}>
                      <FieldInput
                        label="Nama Kelas *"
                        value={row.name}
                        onChangeText={(v) => handleLabFieldChange(row.rowId, 'name', v)}
                        placeholder="A1"
                      />
                    </View>
                    <View>
                      <AslabSelectField
                        icon="business-outline"
                        label="Ruangan"
                        value={row.roomId}
                        placeholder={roomOptions.length ? 'Pilih ruangan' : 'Belum ada ruangan aktif'}
                        options={roomOptions}
                        onChange={(v) => handleLabRoomChange(row.rowId, v)}
                        disabled={roomOptions.length === 0}
                        searchable
                        labelWidth={s(88)}
                      />
                      {row.building ? (
                        <Text style={styles.roomHint} numberOfLines={1}>
                          Gedung: {row.building}
                        </Text>
                      ) : null}
                    </View>
                    <View style={styles.gridRow}>
                      <FieldInput
                        label="Toleransi (mnt)"
                        keyboardType="number-pad"
                        value={row.gracePeriodMinutes}
                        onChangeText={(v) =>
                          handleLabFieldChange(row.rowId, 'gracePeriodMinutes', v)
                        }
                      />
                      <FieldInput
                        label="Denda (Rp)"
                        keyboardType="number-pad"
                        value={row.lateFineAmount}
                        onChangeText={(v) => handleLabFieldChange(row.rowId, 'lateFineAmount', v)}
                      />
                    </View>
                  </RowCard>
                ))
              : visibleMemberRows.map((row) => (
                  <RowCard
                    key={row.rowId}
                    rowNumber={row.rowNumber}
                    decision={row.decision}
                    errors={row.errors}
                    validLabel={row.matchedUserName ? `Cocok: ${row.matchedUserName}` : 'Valid'}
                    onDecision={(d) => handleMemberDecision(row.rowId, d)}
                    onDelete={() => handleDeleteRow(row.rowId)}
                  >
                    <View style={styles.gridRow}>
                      <FieldInput
                        label="Email Akun"
                        value={row.email}
                        onChangeText={(v) => handleMemberFieldChange(row.rowId, 'email', v)}
                        placeholder="Email akun terdaftar"
                        autoCapitalize="none"
                        keyboardType="email-address"
                      />
                      {expectedRole === 'praktikan' ? (
                        <FieldInput
                          label="NIM"
                          flex={0.85}
                          value={row.nim}
                          onChangeText={(v) => handleMemberFieldChange(row.rowId, 'nim', v)}
                          placeholder="NIM"
                          keyboardType="number-pad"
                        />
                      ) : null}
                    </View>
                    <View style={styles.gridRow}>
                      <FieldInput
                        label="Nama Referensi"
                        value={row.name}
                        onChangeText={(v) => handleMemberFieldChange(row.rowId, 'name', v)}
                        placeholder="Nama lengkap"
                      />
                    </View>
                  </RowCard>
                ))}
          </ScrollView>

          {/* Footer simpan */}
          <View style={[styles.footer, { paddingBottom: Math.max(insets.bottom, s(12)) }]}>
            <TouchableOpacity
              style={styles.closeBtn}
              onPress={onClose}
              disabled={committing}
              activeOpacity={0.8}
            >
              <Text style={styles.closeBtnText}>Tutup</Text>
            </TouchableOpacity>
            {focusRowId ? (
              // Mode satu baris: cukup simpan perubahan baris lalu kembali ke review
              <TouchableOpacity style={styles.confirmBtn} onPress={onClose} activeOpacity={0.85}>
                <Ionicons name="checkmark" size={20} color="#FFFFFF" />
                <Text style={styles.confirmBtnText} numberOfLines={1}>
                  Selesai Edit
                </Text>
              </TouchableOpacity>
            ) : (
            <TouchableOpacity
              style={[styles.confirmBtn, commitBlocked && styles.confirmBtnDisabled]}
              onPress={() => void handleCommit()}
              disabled={committing}
              activeOpacity={0.85}
            >
              {committing ? (
                <ActivityIndicator color="#FFFFFF" />
              ) : (
                <>
                  <Ionicons name="checkmark" size={20} color="#FFFFFF" />
                  <Text style={styles.confirmBtnText} numberOfLines={1}>
                    Simpan {summary.acceptedValid} Data Valid
                  </Text>
                </>
              )}
            </TouchableOpacity>
            )}
          </View>
        </KeyboardAvoidingView>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: COLOR_BG,
  },
  scrollContent: {
    paddingHorizontal: s(16),
    paddingTop: s(14),
    paddingBottom: s(24),
    gap: s(12),
  },

  /* Kartu umum */
  card: {
    backgroundColor: '#FFFFFF',
    borderRadius: s(18),
    borderWidth: 1,
    borderColor: COLOR_CARD_BORDER,
    padding: s(14),
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.05,
    shadowRadius: 6,
    elevation: 2,
  },

  /* Info file */
  fileRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: s(10),
  },
  fileIcon: {
    width: s(40),
    height: s(40),
    borderRadius: s(12),
    backgroundColor: '#EAF8EC',
    alignItems: 'center',
    justifyContent: 'center',
  },
  fileName: {
    fontSize: s(14),
    fontWeight: '700',
    color: COLOR_TEXT_DARK,
  },
  fileMeta: {
    fontSize: s(11.5),
    color: COLOR_TEXT_MUTED,
    marginTop: s(2),
  },
  statRow: {
    flexDirection: 'row',
    marginTop: s(14),
    paddingTop: s(12),
    borderTopWidth: 1,
    borderTopColor: '#F1F5F9',
  },
  statItem: {
    flex: 1,
    alignItems: 'center',
    paddingHorizontal: s(2),
  },
  statItemDivider: {
    borderLeftWidth: 1,
    borderLeftColor: '#F1F5F9',
  },
  statValue: {
    fontSize: s(18),
    fontWeight: '800',
    fontVariant: ['tabular-nums'],
  },
  statLabel: {
    fontSize: s(10.5),
    fontWeight: '600',
    color: COLOR_TEXT_MUTED,
    marginTop: s(2),
  },

  /* Aksi cepat */
  quickRow: {
    flexDirection: 'row',
    gap: s(8),
  },
  quickBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: s(5),
    paddingVertical: s(10),
    paddingHorizontal: s(12),
    borderRadius: s(12),
    borderWidth: 1,
    borderColor: COLOR_BORDER,
    backgroundColor: '#FFFFFF',
  },
  quickBtnPrimary: {
    flex: 1,
    backgroundColor: '#FDF2F4',
    borderColor: '#F3D8DF',
  },
  quickBtnText: {
    fontSize: s(12),
    fontWeight: '700',
    color: COLOR_TEXT_DARK,
    flexShrink: 1,
  },
  errorBanner: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: s(8),
    padding: s(12),
    borderRadius: s(14),
    backgroundColor: '#FEF2F2',
    borderWidth: 1,
    borderColor: '#FECACA',
  },
  errorBannerText: {
    flex: 1,
    fontSize: s(12),
    lineHeight: s(17),
    fontWeight: '600',
    color: COLOR_RED,
  },
  emptyCard: {
    alignItems: 'center',
    gap: s(8),
    paddingVertical: s(24),
  },
  emptyText: {
    fontSize: s(12.5),
    color: COLOR_TEXT_MUTED,
  },

  /* Kartu baris */
  rowCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: s(18),
    borderWidth: 1,
    borderColor: COLOR_CARD_BORDER,
    padding: s(14),
    gap: s(10),
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.05,
    shadowRadius: 6,
    elevation: 2,
  },
  rowCardError: {
    borderColor: '#FECACA',
    borderLeftWidth: 4,
    borderLeftColor: COLOR_RED,
  },
  rowCardDenied: {
    opacity: 0.6,
    backgroundColor: '#F8FAFC',
  },
  rowHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: s(8),
  },
  rowTitleGroup: {
    flex: 1,
    gap: s(4),
  },
  rowNumber: {
    fontSize: s(14),
    fontWeight: '800',
    color: COLOR_MAROON,
  },
  statusPill: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    gap: s(3),
    paddingHorizontal: s(8),
    paddingVertical: s(3),
    borderRadius: s(10),
    borderWidth: 1,
    maxWidth: '100%',
  },
  pillValid: {
    backgroundColor: '#F0FDF4',
    borderColor: '#BBF7D0',
  },
  pillInvalid: {
    backgroundColor: '#FEF2F2',
    borderColor: '#FECACA',
  },
  statusPillText: {
    fontSize: s(10.5),
    fontWeight: '700',
    flexShrink: 1,
  },
  segment: {
    flexDirection: 'row',
    padding: s(3),
    borderRadius: s(12),
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
    borderColor: COLOR_BORDER,
  },
  segmentBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: s(3),
    paddingHorizontal: s(10),
    paddingVertical: s(6),
    borderRadius: s(9),
  },
  segmentAcceptActive: {
    backgroundColor: COLOR_GREEN,
  },
  segmentDenyActive: {
    backgroundColor: COLOR_RED,
  },
  segmentText: {
    fontSize: s(11.5),
    fontWeight: '700',
  },
  deleteBtn: {
    width: s(34),
    height: s(34),
    borderRadius: s(10),
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#FEF2F2',
    borderWidth: 1,
    borderColor: '#FECACA',
  },
  rowErrors: {
    backgroundColor: '#FEF2F2',
    padding: s(10),
    borderRadius: s(12),
    gap: s(4),
  },
  rowErrorLine: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: s(5),
  },
  rowErrorText: {
    flex: 1,
    fontSize: s(11.5),
    lineHeight: s(16),
    color: COLOR_RED,
    fontWeight: '500',
  },
  rowDivider: {
    height: 1,
    backgroundColor: '#F1F5F9',
  },
  gridRow: {
    flexDirection: 'row',
    gap: s(8),
  },
  inputLabel: {
    fontSize: s(11),
    fontWeight: '600',
    color: COLOR_TEXT_MUTED,
    marginBottom: s(4),
  },
  roomHint: {
    fontSize: s(11),
    color: COLOR_TEXT_MUTED,
    marginTop: s(4),
  },
  input: {
    borderWidth: 1,
    borderColor: COLOR_BORDER,
    borderRadius: s(12),
    paddingHorizontal: s(10),
    paddingVertical: s(8),
    fontSize: s(12.5),
    color: COLOR_TEXT_DARK,
    backgroundColor: '#FFFFFF',
  },

  /* Footer */
  footer: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: s(10),
    paddingHorizontal: s(16),
    paddingTop: s(10),
    backgroundColor: COLOR_BG,
    borderTopWidth: 1,
    borderTopColor: COLOR_CARD_BORDER,
  },
  closeBtn: {
    paddingHorizontal: s(18),
    minHeight: s(50),
    justifyContent: 'center',
    borderRadius: s(16),
    borderWidth: 1,
    borderColor: COLOR_BORDER,
    backgroundColor: '#FFFFFF',
  },
  closeBtnText: {
    fontSize: s(13.5),
    fontWeight: '700',
    color: COLOR_TEXT_DARK,
  },
  confirmBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: s(8),
    backgroundColor: COLOR_MAROON,
    borderRadius: s(16),
    minHeight: s(50),
    paddingHorizontal: s(12),
    shadowColor: COLOR_MAROON,
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.25,
    shadowRadius: 10,
    elevation: 5,
  },
  confirmBtnDisabled: {
    opacity: 0.5,
  },
  confirmBtnText: {
    fontSize: s(14),
    fontWeight: '700',
    color: '#FFFFFF',
    flexShrink: 1,
  },
});
