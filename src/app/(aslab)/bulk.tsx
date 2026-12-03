import { Ionicons } from '@expo/vector-icons';
import { StatusBar } from 'expo-status-bar';
import React, { useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Dimensions,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';

import { AslabHeader } from '@/components/aslab/aslab-header';
import { AslabSelectField, type SelectOption } from '@/components/aslab/aslab-select-field';
import { useAslab } from '@/features/aslab/aslab-context';
import { useSessionContext } from '@/context/session-context';
import {
  downloadBulkTemplate,
  findPraktikanCourseConflicts,
  formatLabOptionLabel,
  getTemplateSpec,
  parseLabRowsFromRecords,
  parseMemberRowsFromRecords,
  pickAndParseSpreadsheetFile,
  validateBulkLabRows,
  validateBulkMemberRows,
} from '@/features/aslab/bulk-import-utils';
import { BulkImportReviewModal } from '@/features/aslab/components/BulkImportReviewModal';
import type {
  BulkImportType,
  BulkLabRow,
  BulkMemberRow,
  BulkTemplateFormat,
} from '@/features/aslab/types';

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

const IMPORT_TYPES: { key: BulkImportType; label: string }[] = [
  { key: 'labs', label: 'Kelas' },
  { key: 'praktikan', label: 'Praktikan' },
  { key: 'asprak', label: 'Asprak' },
];

/** Baris tabel review yang seragam untuk mode lab & anggota. */
interface ReviewRow {
  rowId: string;
  name: string;
  col2: string;
  col3: string;
  valid: boolean;
  denied: boolean;
  errors: string[];
}

function notify(title: string, message: string) {
  if (Platform.OS === 'web') window.alert(`${title}: ${message}`);
  else Alert.alert(title, message);
}

/** Tolak baris tidak valid secara default; baris valid diterima. */
function withDefaultDecision<T extends { errors: string[]; decision: 'accepted' | 'denied' }>(rows: T[]): T[] {
  return rows.map((r) => ({ ...r, decision: r.errors.length === 0 ? 'accepted' : 'denied' }));
}

function StepBadge({ n }: { n: number }) {
  return (
    <View style={styles.stepBadge}>
      <Text style={styles.stepBadgeText}>{n}</Text>
    </View>
  );
}

export default function AslabBulkInsertScreen() {
  const { courses, labs, labMembers, users, bulkCreateLabs, bulkAssignMembers } = useAslab();
  const { rooms } = useSessionContext();
  // Alokasi anggota hanya ke lab milik aslab (aturan Firestore labMembers)
  const activeLabs = useMemo(() => labs.filter((lab) => lab.isActive !== false), [labs]);

  const [importType, setImportType] = useState<BulkImportType>('labs');
  const [targetCourseId, setTargetCourseId] = useState('');
  const [targetLabId, setTargetLabId] = useState('');
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [committing, setCommitting] = useState(false);

  // Data hasil parsing file
  const [fileName, setFileName] = useState('');
  const [labRows, setLabRows] = useState<BulkLabRow[]>([]);
  const [memberRows, setMemberRows] = useState<BulkMemberRow[]>([]);
  const [selectedRowId, setSelectedRowId] = useState<string | null>(null);
  const [editorOpen, setEditorOpen] = useState(false);
  const [editorFocusRowId, setEditorFocusRowId] = useState<string | null>(null);

  const isLabMode = importType === 'labs';
  const memberRole: 'praktikan' | 'asprak' = importType === 'asprak' ? 'asprak' : 'praktikan';
  const spec = getTemplateSpec(importType);

  const effectiveCourseId =
    targetCourseId && courses.some((c) => c.id === targetCourseId) ? targetCourseId : courses[0]?.id ?? '';
  const effectiveLabId =
    targetLabId && activeLabs.some((l) => l.id === targetLabId)
      ? targetLabId
      : activeLabs[0]?.id ?? '';

  const targetCourse = courses.find((c) => c.id === effectiveCourseId);
  const targetLab = activeLabs.find((l) => l.id === effectiveLabId);
  const targetLabCourseName = courses.find((c) => c.id === targetLab?.courseId)?.name;
  const targetLabLabel = targetLab ? formatLabOptionLabel(targetLabCourseName, targetLab.name) : '';
  const activeRooms = useMemo(() => rooms.filter((room) => room.isActive !== false), [rooms]);
  const labValidationContext = useMemo(
    () => ({ rooms: activeRooms, courseName: targetCourse?.name }),
    [activeRooms, targetCourse?.name]
  );
  const activeLabMemberUserIds = useMemo(
    () =>
      labMembers
        .filter((m) => m.labId === effectiveLabId && m.isActive !== false)
        .map((m) => m.userId),
    [labMembers, effectiveLabId]
  );
  // Praktikan yang sudah menempati kelas lain pada praktikum yang sama
  const courseConflictByUserId = useMemo(
    () =>
      memberRole === 'praktikan'
        ? findPraktikanCourseConflicts(effectiveLabId, labs, labMembers, targetLabCourseName)
        : undefined,
    [memberRole, effectiveLabId, labs, labMembers, targetLabCourseName]
  );

  const validatedLabRows = useMemo(
    () =>
      labRows.length > 0
        ? validateBulkLabRows(labRows, labs, effectiveCourseId, labValidationContext)
        : labRows,
    [labRows, labs, effectiveCourseId, labValidationContext]
  );

  const validatedMemberRows = useMemo(
    () =>
      memberRows.length > 0
        ? validateBulkMemberRows(memberRows, memberRole, users, activeLabMemberUserIds, courseConflictByUserId)
        : memberRows,
    [memberRows, memberRole, users, activeLabMemberUserIds, courseConflictByUserId]
  );

  const courseOptions = useMemo<SelectOption[]>(
    () => courses.map((c) => ({ value: c.id, label: `${c.code} · ${c.name}` })),
    [courses]
  );
  // Label kelas: "Nama Praktikum - A1" (tanpa ruangan)
  const labOptions = useMemo<SelectOption[]>(
    () =>
      activeLabs
        .map((l) => ({
          value: l.id,
          label: formatLabOptionLabel(courses.find((c) => c.id === l.courseId)?.name, l.name),
        }))
        .sort((a, b) => a.label.localeCompare(b.label, 'id')),
    [activeLabs, courses]
  );

  const hasFile = Boolean(fileName);

  const reviewRows = useMemo<ReviewRow[]>(() => {
    if (isLabMode) {
      return validatedLabRows.map((r) => ({
        rowId: r.rowId,
        name: r.name || '-',
        col2: r.roomName || '-',
        col3: r.building || '-',
        valid: r.errors.length === 0,
        denied: r.decision === 'denied',
        errors: r.errors,
      }));
    }
    return validatedMemberRows.map((r) => {
      const matched = r.matchedUserId ? users.find((u) => u.id === r.matchedUserId) : undefined;
      return {
        rowId: r.rowId,
        name: r.matchedUserName || r.name || '-',
        col2: r.nim || matched?.nim || '-',
        col3: r.email || matched?.email || '-',
        valid: r.errors.length === 0,
        denied: r.decision === 'denied',
        errors: r.errors,
      };
    });
  }, [isLabMode, validatedLabRows, validatedMemberRows, users]);

  const summary = useMemo(() => {
    const valid = reviewRows.filter((r) => r.valid).length;
    const accepted = reviewRows.filter((r) => !r.denied).length;
    const acceptedValid = reviewRows.filter((r) => !r.denied && r.valid).length;
    return {
      total: reviewRows.length,
      valid,
      invalid: reviewRows.length - valid,
      accepted,
      denied: reviewRows.length - accepted,
      acceptedValid,
      acceptedInvalid: accepted - acceptedValid,
    };
  }, [reviewRows]);

  const columnHeaders = isLabMode ? ['Nama Kelas', 'Ruangan', 'Gedung'] : ['Nama', 'NIM', 'Email'];

  // ================= AKSI =================
  const resetReview = () => {
    setFileName('');
    setLabRows([]);
    setMemberRows([]);
    setSelectedRowId(null);
  };

  const switchType = (type: BulkImportType) => {
    if (type === importType) return;
    setImportType(type);
    resetReview();
  };

  const handleDownloadTemplate = async (format: BulkTemplateFormat) => {
    setBusyAction(`dl-${format}`);
    try {
      // Contoh baris kelas memakai ruangan aktif yang sebenarnya agar langsung valid
      const grace = targetCourse?.attendanceConfig?.gracePeriodMinutes ?? 15;
      const fine = targetCourse?.attendanceConfig?.lateFineAmount ?? 10000;
      const labSamples =
        isLabMode && activeRooms.length > 0
          ? ['A1', 'A2'].map((name, index) => {
              const room = activeRooms[index % activeRooms.length];
              return [name, room.id, room.name, room.building, grace, fine];
            })
          : undefined;
      const { fileName: name } = await downloadBulkTemplate(importType, format, labSamples);
      notify('Template Siap', `File ${name} berhasil dibuat.`);
    } catch (err) {
      notify('Gagal Mengunduh Template', err instanceof Error ? err.message : 'Terjadi kendala.');
    } finally {
      setBusyAction(null);
    }
  };

  const loadRecords = (name: string, records: Record<string, unknown>[]) => {
    if (records.length === 0) {
      notify('File Kosong', 'Tidak ada baris data yang ditemukan pada file tersebut.');
      return;
    }
    if (isLabMode && !targetCourse) {
      notify('Praktikum Belum Ada', 'Tambahkan minimal 1 praktikum terlebih dahulu.');
      return;
    }
    if (!isLabMode && !targetLab) {
      notify('Kelas Belum Ada', 'Belum ada kelas aktif untuk dialokasikan anggota.');
      return;
    }
    setFileName(name);
    setSelectedRowId(null);
    if (isLabMode) {
      setLabRows(
        withDefaultDecision(
          parseLabRowsFromRecords(
            records,
            labs,
            effectiveCourseId,
            targetCourse?.attendanceConfig,
            labValidationContext
          )
        )
      );
      setMemberRows([]);
    } else {
      setMemberRows(
        withDefaultDecision(
          parseMemberRowsFromRecords(
            records,
            memberRole,
            users,
            activeLabMemberUserIds,
            courseConflictByUserId
          )
        )
      );
      setLabRows([]);
    }
  };

  const handlePickFile = async () => {
    setBusyAction('pick');
    try {
      const parsed = await pickAndParseSpreadsheetFile();
      if (parsed) loadRecords(parsed.fileName, parsed.records);
    } catch (err) {
      notify(
        'Gagal Membaca File',
        err instanceof Error ? err.message : 'Pastikan format file adalah .csv atau .xlsx yang valid.'
      );
    } finally {
      setBusyAction(null);
    }
  };

  /** Buka editor: satu baris (rowId) atau semua baris (null). */
  const openEditor = (rowId: string | null) => {
    setEditorFocusRowId(rowId);
    setEditorOpen(true);
  };

  const deleteRow = (rowId: string) => {
    if (isLabMode) setLabRows(labRows.filter((r) => r.rowId !== rowId));
    else setMemberRows(memberRows.filter((r) => r.rowId !== rowId));
    setSelectedRowId(null);
  };

  const confirmDeleteRow = (rowId: string) => {
    const message = 'Baris ini akan dibuang dari daftar import (file asli tidak berubah).';
    if (Platform.OS === 'web') {
      if (window.confirm(`Hapus Baris?\n${message}`)) deleteRow(rowId);
      return;
    }
    Alert.alert('Hapus Baris?', message, [
      { text: 'Batal', style: 'cancel' },
      { text: 'Hapus', style: 'destructive', onPress: () => deleteRow(rowId) },
    ]);
  };

  /** Terima/Tolak: baris terpilih saja, atau semua baris (valid untuk Terima, tidak valid untuk Tolak). */
  const applyDecision = (decision: 'accepted' | 'denied') => {
    const shouldApply = (rowId: string, errorsCount: number) =>
      selectedRowId
        ? rowId === selectedRowId
        : decision === 'accepted'
          ? errorsCount === 0
          : errorsCount > 0;
    if (isLabMode) {
      setLabRows(
        validatedLabRows.map((r) => (shouldApply(r.rowId, r.errors.length) ? { ...r, decision } : r))
      );
    } else {
      setMemberRows(
        validatedMemberRows.map((r) =>
          shouldApply(r.rowId, r.errors.length) ? { ...r, decision } : r
        )
      );
    }
  };

  const handleConfirmImport = async () => {
    if (summary.acceptedInvalid > 0) {
      notify(
        'Data Belum Valid',
        `Masih ada ${summary.acceptedInvalid} baris diterima yang belum valid. Perbaiki lewat Edit Baris atau Tolak baris tersebut.`
      );
      return;
    }
    if (summary.acceptedValid === 0) {
      notify('Tidak Ada Data', 'Minimal 1 baris valid harus diterima untuk diimport.');
      return;
    }

    setCommitting(true);
    try {
      if (isLabMode && targetCourse) {
        const accepted = validatedLabRows.filter(
          (r) => r.decision === 'accepted' && r.errors.length === 0
        );
        // Lokasi, koordinat, dan radius selalu dari master ruangan (rooms)
        const inputs = accepted.flatMap((r) => {
          const room = activeRooms.find((item) => item.id === r.roomId);
          if (!room) return [];
          return [
            {
              name: r.name.trim(),
              roomId: room.id,
              building: room.building,
              address: room.name,
              latitude: room.latitude,
              longitude: room.longitude,
              radiusMeters: room.radiusMeters,
              gracePeriodMinutes: Number.parseInt(r.gracePeriodMinutes, 10),
              lateFineAmount: Number.parseInt(r.lateFineAmount, 10),
            },
          ];
        });
        await bulkCreateLabs(targetCourse.id, inputs);
        notify('Import Berhasil', `${inputs.length} kelas berhasil dibuat untuk ${targetCourse.name}.`);
      } else if (targetLab) {
        const userIds = validatedMemberRows
          .filter((r) => r.decision === 'accepted' && r.errors.length === 0 && r.matchedUserId)
          .map((r) => r.matchedUserId as string);
        await bulkAssignMembers(targetLab.id, memberRole, userIds);
        notify(
          'Import Berhasil',
          `${userIds.length} ${memberRole === 'asprak' ? 'asprak' : 'praktikan'} berhasil dialokasikan ke ${targetLabLabel}.`
        );
      }
      resetReview();
    } catch (err) {
      notify('Gagal Import', err instanceof Error ? err.message : 'Gagal menyimpan data ke Firestore.');
    } finally {
      setCommitting(false);
    }
  };

  const showHelp = () => {
    notify(
      'Bantuan Bulk Insert',
      `1. Pilih jenis data yang akan diimport.\n2. Unduh template, isi data sesuai kolom.\n3. Pilih ${
        isLabMode ? 'praktikum' : 'kelas tujuan'
      }, pilih file, periksa hasil review, lalu konfirmasi import.\n\nKolom template ${
        isLabMode ? 'kelas' : memberRole
      }:\n${spec.headers.join(', ')}${
        isLabMode
          ? '\n\nRuangan diisi roomId, atau nama ruangan + gedung yang sesuai master ruangan.'
          : '\n\nAkun harus sudah terdaftar. Praktikan hanya boleh di satu kelas per praktikum.'
      }`
    );
  };

  // ================= RENDER =================
  return (
    <View style={styles.screen}>
      <StatusBar style="light" />
      <AslabHeader
        variant="page"
        title="Bulk Insert Center"
        rightIcon="help-circle-outline"
        onRightPress={showHelp}
      />

      <ScrollView contentContainerStyle={styles.scrollContent} showsVerticalScrollIndicator={false}>
        {/* ================= PILIH JENIS IMPORT ================= */}
        <View style={styles.typeRow}>
          {IMPORT_TYPES.map((t) => {
            const active = importType === t.key;
            return (
              <TouchableOpacity
                key={t.key}
                style={[styles.typeCard, active && styles.typeCardActive]}
                onPress={() => switchType(t.key)}
                activeOpacity={0.85}
              >
                <Text style={[styles.typeLabel, active && styles.typeLabelActive]} numberOfLines={1}>
                  {t.label}
                </Text>
              </TouchableOpacity>
            );
          })}
        </View>

        {/* ================= 1. UNDUH TEMPLATE ================= */}
        <View style={styles.card}>
          <View style={styles.stepRow}>
            <StepBadge n={1} />
            <View style={{ flex: 1 }}>
              <Text style={styles.stepTitle}>Unduh & Siapkan Template</Text>
              <Text style={styles.stepDesc}>Gunakan template sesuai jenis data yang dipilih.</Text>
            </View>
            <TouchableOpacity
              style={styles.downloadBtn}
              onPress={() => void handleDownloadTemplate('xlsx')}
              disabled={busyAction !== null}
              activeOpacity={0.8}
            >
              {busyAction === 'dl-xlsx' ? (
                <ActivityIndicator size="small" color={COLOR_MAROON} />
              ) : (
                <>
                  <Ionicons name="download-outline" size={16} color={COLOR_MAROON} />
                  <Text style={styles.downloadBtnText}>Unduh Template</Text>
                </>
              )}
            </TouchableOpacity>
          </View>
          <TouchableOpacity
            onPress={() => void handleDownloadTemplate('csv')}
            disabled={busyAction !== null}
            style={styles.csvLink}
          >
            <Text style={styles.csvLinkText}>
              {busyAction === 'dl-csv' ? 'Membuat template CSV...' : 'Butuh format CSV? Unduh template .csv'}
            </Text>
          </TouchableOpacity>
        </View>

        {/* ================= 2. PILIH FILE ================= */}
        <View style={styles.card}>
          <View style={styles.stepRow}>
            <StepBadge n={2} />
            <Text style={[styles.stepTitle, { flex: 1 }]}>Pilih File dan Proses</Text>
          </View>

          <View style={styles.targetField}>
            {isLabMode ? (
              <AslabSelectField
                icon="book-outline"
                label="Praktikum"
                value={effectiveCourseId}
                placeholder={courses.length ? 'Pilih praktikum' : 'Belum ada praktikum'}
                options={courseOptions}
                onChange={(v) => {
                  setTargetCourseId(v);
                  resetReview();
                }}
                disabled={courses.length === 0}
                labelWidth={s(104)}
              />
            ) : (
              <AslabSelectField
                icon="layers-outline"
                label="Kelas Tujuan"
                value={effectiveLabId}
                placeholder={activeLabs.length ? 'Pilih kelas' : 'Belum ada kelas aktif'}
                options={labOptions}
                searchable
                onChange={(v) => {
                  setTargetLabId(v);
                  resetReview();
                }}
                disabled={activeLabs.length === 0}
                labelWidth={s(104)}
              />
            )}
          </View>

          <TouchableOpacity
            style={styles.dropzone}
            onPress={() => void handlePickFile()}
            disabled={busyAction !== null}
            activeOpacity={0.8}
          >
            {busyAction === 'pick' ? (
              <ActivityIndicator color={COLOR_MAROON} />
            ) : (
              <>
                <Ionicons name="cloud-upload-outline" size={24} color={COLOR_TEXT_MUTED} />
                <Text style={styles.dropzoneText}>Pilih file Excel (.xlsx) atau CSV</Text>
              </>
            )}
          </TouchableOpacity>

          {hasFile ? (
            <View style={styles.fileChip}>
              <View style={styles.fileIcon}>
                <Ionicons name="document-text-outline" size={20} color={COLOR_GREEN} />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.fileName} numberOfLines={1}>
                  {fileName}
                </Text>
                <Text style={styles.fileMeta}>{summary.total} baris data</Text>
              </View>
              <TouchableOpacity onPress={resetReview} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}>
                <Ionicons name="close" size={20} color={COLOR_TEXT_MUTED} />
              </TouchableOpacity>
            </View>
          ) : null}
        </View>

        {/* ================= 3. REVIEW DATA ================= */}
        {hasFile ? (
          <View style={styles.card}>
            <View style={styles.reviewHeader}>
              <StepBadge n={3} />
              <Text style={styles.stepTitle}>Review Data ({summary.total} Baris)</Text>
            </View>
            <View style={styles.badgeRow}>
              <View style={[styles.countBadge, styles.countBadgeValid]}>
                <Ionicons name="checkmark-circle-outline" size={14} color={COLOR_GREEN} />
                <Text style={[styles.countBadgeText, { color: COLOR_GREEN }]}>Valid: {summary.valid}</Text>
              </View>
              <View style={[styles.countBadge, styles.countBadgeInvalid]}>
                <Ionicons name="close-circle-outline" size={14} color={COLOR_RED} />
                <Text style={[styles.countBadgeText, { color: COLOR_RED }]}>
                  Tidak Valid: {summary.invalid}
                </Text>
              </View>
            </View>

            {/* Tabel review */}
            <View style={styles.table}>
              <View style={[styles.tableRow, styles.tableHeaderRow]}>
                <Text style={[styles.th, styles.colNo]}>No</Text>
                <Text style={[styles.th, styles.colName]}>{columnHeaders[0]}</Text>
                <Text style={[styles.th, styles.colMid]}>{columnHeaders[1]}</Text>
                <Text style={[styles.th, styles.colSmall]}>{columnHeaders[2]}</Text>
                <Text style={[styles.th, styles.colStatus]}>Status</Text>
              </View>
              {reviewRows.map((row, idx) => {
                const selected = row.rowId === selectedRowId;
                const rowStyle = row.denied
                  ? styles.tableRowDenied
                  : row.valid
                    ? styles.tableRowValid
                    : styles.tableRowInvalid;
                const textStyle = row.denied ? styles.tdDenied : !row.valid ? styles.tdInvalid : null;
                return (
                  <TouchableOpacity
                    key={row.rowId}
                    style={[styles.tableRow, rowStyle, selected && styles.tableRowSelected]}
                    onPress={() => setSelectedRowId(selected ? null : row.rowId)}
                    activeOpacity={0.75}
                  >
                    <Text style={[styles.td, styles.colNo, textStyle]}>{idx + 1}</Text>
                    <Text style={[styles.td, styles.colName, styles.tdBold, textStyle]} numberOfLines={1}>
                      {row.name}
                    </Text>
                    <Text style={[styles.td, styles.colMid, textStyle]} numberOfLines={1}>
                      {row.col2}
                    </Text>
                    <Text style={[styles.td, styles.colSmall, textStyle]} numberOfLines={1}>
                      {row.col3}
                    </Text>
                    <View style={[styles.colStatus, styles.statusCell]}>
                      <Ionicons
                        name={
                          row.denied
                            ? 'remove-circle-outline'
                            : row.valid
                              ? 'checkmark-circle-outline'
                              : 'close-circle-outline'
                        }
                        size={14}
                        color={row.denied ? COLOR_TEXT_MUTED : row.valid ? COLOR_GREEN : COLOR_RED}
                      />
                      <Text
                        style={[
                          styles.statusText,
                          { color: row.denied ? COLOR_TEXT_MUTED : row.valid ? COLOR_GREEN : COLOR_RED },
                        ]}
                        numberOfLines={1}
                      >
                        {row.denied ? 'Ditolak' : row.valid ? 'Valid' : 'Tidak Valid'}
                      </Text>
                    </View>
                  </TouchableOpacity>
                );
              })}
            </View>

            {selectedRowId ? (
              (() => {
                const sel = reviewRows.find((r) => r.rowId === selectedRowId);
                return (
                  <>
                    {sel && sel.errors.length > 0 ? (
                      <Text style={styles.errorHint}>⚠️ {sel.errors.join(' ')}</Text>
                    ) : (
                      <Text style={styles.selectHint}>Baris terpilih. Terima/Tolak hanya untuk baris ini.</Text>
                    )}
                    {/* Perbaiki atau buang baris yang salah input */}
                    <View style={styles.rowToolRow}>
                      <TouchableOpacity
                        style={[styles.rowToolBtn, styles.editBtn]}
                        onPress={() => openEditor(selectedRowId)}
                        activeOpacity={0.8}
                      >
                        <Ionicons name="create-outline" size={15} color={COLOR_TEXT_DARK} />
                        <Text style={styles.rowToolText}>Edit Baris Ini</Text>
                      </TouchableOpacity>
                      <TouchableOpacity
                        style={[styles.rowToolBtn, styles.rejectBtn]}
                        onPress={() => confirmDeleteRow(selectedRowId)}
                        activeOpacity={0.8}
                      >
                        <Ionicons name="trash-outline" size={15} color={COLOR_RED} />
                        <Text style={[styles.rowToolText, { color: COLOR_RED }]}>Hapus Baris</Text>
                      </TouchableOpacity>
                    </View>
                  </>
                );
              })()
            ) : (
              <Text style={styles.selectHint}>
                Ketuk baris untuk memilih. Tanpa pilihan, Terima/Tolak berlaku untuk semua baris valid/tidak valid.
              </Text>
            )}

            <View style={styles.actionRow}>
              <TouchableOpacity
                style={[styles.actionBtn, styles.acceptBtn]}
                onPress={() => applyDecision('accepted')}
                activeOpacity={0.8}
              >
                <Ionicons name="checkmark" size={16} color={COLOR_GREEN} />
                <Text style={[styles.actionText, { color: COLOR_GREEN }]}>Terima ({summary.accepted})</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.actionBtn, styles.rejectBtn]}
                onPress={() => applyDecision('denied')}
                activeOpacity={0.8}
              >
                <Ionicons name="close" size={16} color={COLOR_RED} />
                <Text style={[styles.actionText, { color: COLOR_RED }]}>Tolak ({summary.denied})</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.actionBtn, styles.editBtn]}
                onPress={() => openEditor(null)}
                activeOpacity={0.8}
              >
                <Ionicons name="create-outline" size={16} color={COLOR_TEXT_DARK} />
                <Text style={styles.actionText}>Edit Semua</Text>
              </TouchableOpacity>
            </View>
          </View>
        ) : null}
      </ScrollView>

      {/* ================= KONFIRMASI IMPORT ================= */}
      {hasFile ? (
        <View style={styles.footer}>
          <TouchableOpacity
            style={[styles.confirmBtn, (committing || summary.acceptedValid === 0) && styles.confirmBtnDisabled]}
            onPress={() => void handleConfirmImport()}
            disabled={committing || summary.acceptedValid === 0}
            activeOpacity={0.85}
          >
            {committing ? (
              <ActivityIndicator color="#FFFFFF" />
            ) : (
              <>
                <Ionicons name="checkmark" size={20} color="#FFFFFF" />
                <Text style={styles.confirmBtnText}>
                  Konfirmasi Import ({summary.acceptedValid} Data Valid)
                </Text>
              </>
            )}
          </TouchableOpacity>
        </View>
      ) : null}

      {/* Editor baris lengkap (komponen yang sudah ada) */}
      <BulkImportReviewModal
        visible={editorOpen}
        type={importType}
        targetLabel={
          isLabMode
            ? `${targetCourse?.code ?? ''} — ${targetCourse?.name ?? ''}`
            : `${targetLabLabel} (${memberRole === 'asprak' ? 'Asprak' : 'Praktikan'})`
        }
        fileName={fileName}
        labRows={validatedLabRows}
        memberRows={validatedMemberRows}
        users={users}
        existingLabs={labs}
        targetCourseId={effectiveCourseId}
        labValidationContext={labValidationContext}
        labDefaults={targetCourse?.attendanceConfig}
        existingActiveMemberUserIds={activeLabMemberUserIds}
        courseConflictByUserId={courseConflictByUserId}
        focusRowId={editorFocusRowId}
        onUpdateLabRows={setLabRows}
        onUpdateMemberRows={setMemberRows}
        onClose={() => {
          setEditorOpen(false);
          setEditorFocusRowId(null);
        }}
        onCommit={handleConfirmImport}
      />
    </View>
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

  /* Pilih jenis import */
  /* Satu badge panjang berisi 3 opsi (segmented) */
  typeRow: {
    flexDirection: 'row',
    padding: s(4),
    borderRadius: s(999),
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: COLOR_CARD_BORDER,
  },
  typeCard: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: s(8),
    borderRadius: s(999),
  },
  typeCardActive: {
    backgroundColor: COLOR_MAROON,
  },
  typeLabel: {
    fontSize: s(12.5),
    fontWeight: '600',
    color: COLOR_TEXT_MUTED,
  },
  typeLabelActive: {
    color: '#FFFFFF',
    fontWeight: '700',
  },

  /* Kartu langkah */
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
  stepRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: s(10),
  },
  stepBadge: {
    width: s(24),
    height: s(24),
    borderRadius: s(12),
    backgroundColor: COLOR_MAROON,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stepBadgeText: {
    fontSize: s(12),
    fontWeight: '800',
    color: '#FFFFFF',
  },
  stepTitle: {
    fontSize: s(14),
    fontWeight: '800',
    color: COLOR_MAROON,
  },
  stepDesc: {
    fontSize: s(11.5),
    color: COLOR_TEXT_MUTED,
    marginTop: s(2),
  },
  downloadBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: s(5),
    paddingHorizontal: s(10),
    paddingVertical: s(8),
    borderRadius: s(12),
    borderWidth: 1,
    borderColor: '#F3D8DF',
    backgroundColor: '#FFFFFF',
    minWidth: s(120),
    justifyContent: 'center',
  },
  downloadBtnText: {
    fontSize: s(12),
    fontWeight: '700',
    color: COLOR_MAROON,
  },
  csvLink: {
    marginTop: s(10),
    alignSelf: 'flex-start',
  },
  csvLinkText: {
    fontSize: s(11.5),
    fontWeight: '600',
    color: COLOR_MAROON,
    textDecorationLine: 'underline',
  },

  /* Pilih file */
  targetField: {
    marginTop: s(12),
  },
  dropzone: {
    marginTop: s(12),
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: s(10),
    paddingVertical: s(18),
    borderRadius: s(14),
    borderWidth: 1.5,
    borderStyle: 'dashed',
    borderColor: '#CBD5E1',
    backgroundColor: '#FAFAFB',
  },
  dropzoneText: {
    fontSize: s(13),
    fontWeight: '500',
    color: COLOR_TEXT_DARK,
  },
  fileChip: {
    marginTop: s(10),
    flexDirection: 'row',
    alignItems: 'center',
    gap: s(10),
    padding: s(10),
    borderRadius: s(12),
    borderWidth: 1,
    borderColor: COLOR_BORDER,
  },
  fileIcon: {
    width: s(36),
    height: s(36),
    borderRadius: s(10),
    backgroundColor: '#EAF8EC',
    alignItems: 'center',
    justifyContent: 'center',
  },
  fileName: {
    fontSize: s(13),
    fontWeight: '600',
    color: COLOR_TEXT_DARK,
  },
  fileMeta: {
    fontSize: s(11.5),
    color: COLOR_TEXT_MUTED,
    marginTop: s(1),
  },

  /* Review */
  reviewHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: s(10),
  },
  badgeRow: {
    flexDirection: 'row',
    gap: s(8),
    marginTop: s(10),
  },
  countBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: s(4),
    paddingHorizontal: s(10),
    paddingVertical: s(4),
    borderRadius: s(12),
    borderWidth: 1,
  },
  countBadgeValid: {
    backgroundColor: '#F0FDF4',
    borderColor: '#BBF7D0',
  },
  countBadgeInvalid: {
    backgroundColor: '#FEF2F2',
    borderColor: '#FECACA',
  },
  countBadgeText: {
    fontSize: s(11.5),
    fontWeight: '700',
  },
  table: {
    marginTop: s(12),
    borderRadius: s(12),
    borderWidth: 1,
    borderColor: COLOR_BORDER,
    overflow: 'hidden',
  },
  tableRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: s(9),
    paddingHorizontal: s(8),
    borderTopWidth: 1,
    borderTopColor: '#F1F5F9',
  },
  tableHeaderRow: {
    backgroundColor: '#F8FAFC',
    borderTopWidth: 0,
  },
  tableRowValid: {
    backgroundColor: '#FFFFFF',
  },
  tableRowInvalid: {
    backgroundColor: '#FEF2F2',
  },
  tableRowDenied: {
    backgroundColor: '#F8FAFC',
  },
  tableRowSelected: {
    borderLeftWidth: 3,
    borderLeftColor: COLOR_MAROON,
  },
  th: {
    fontSize: s(10.5),
    fontWeight: '700',
    color: COLOR_TEXT_DARK,
  },
  td: {
    fontSize: s(11),
    color: COLOR_TEXT_DARK,
  },
  tdBold: {
    fontWeight: '600',
  },
  tdInvalid: {
    color: COLOR_RED,
  },
  tdDenied: {
    color: '#94A3B8',
    textDecorationLine: 'line-through',
  },
  colNo: {
    width: s(24),
  },
  colName: {
    flex: 1.5,
    paddingRight: s(4),
  },
  colMid: {
    flex: 1.2,
    paddingRight: s(4),
  },
  colSmall: {
    flex: 0.9,
    paddingRight: s(4),
  },
  colStatus: {
    width: s(78),
  },
  statusCell: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: s(3),
  },
  statusText: {
    fontSize: s(10.5),
    fontWeight: '700',
    flexShrink: 1,
  },
  selectHint: {
    fontSize: s(11),
    color: COLOR_TEXT_MUTED,
    marginTop: s(8),
    lineHeight: s(15),
  },
  errorHint: {
    fontSize: s(11),
    color: COLOR_RED,
    marginTop: s(8),
    lineHeight: s(15),
  },
  rowToolRow: {
    flexDirection: 'row',
    gap: s(8),
    marginTop: s(8),
  },
  rowToolBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: s(4),
    paddingVertical: s(8),
    borderRadius: s(12),
    borderWidth: 1,
  },
  rowToolText: {
    fontSize: s(12),
    fontWeight: '700',
    color: COLOR_TEXT_DARK,
  },
  actionRow: {
    flexDirection: 'row',
    gap: s(8),
    marginTop: s(12),
  },
  actionBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: s(4),
    paddingVertical: s(10),
    borderRadius: s(12),
    borderWidth: 1,
  },
  acceptBtn: {
    backgroundColor: '#F0FDF4',
    borderColor: '#BBF7D0',
  },
  rejectBtn: {
    backgroundColor: '#FEF2F2',
    borderColor: '#FECACA',
  },
  editBtn: {
    backgroundColor: '#FFFFFF',
    borderColor: COLOR_BORDER,
  },
  actionText: {
    fontSize: s(12),
    fontWeight: '700',
    color: COLOR_TEXT_DARK,
  },

  /* Konfirmasi */
  footer: {
    paddingHorizontal: s(16),
    paddingTop: s(6),
    paddingBottom: s(12),
    backgroundColor: COLOR_BG,
  },
  confirmBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: s(8),
    backgroundColor: COLOR_MAROON,
    borderRadius: s(16),
    paddingVertical: s(14),
    minHeight: s(50),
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
    fontSize: s(14.5),
    fontWeight: '700',
    color: '#FFFFFF',
  },
});
