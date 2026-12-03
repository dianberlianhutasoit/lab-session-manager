import { File, Paths } from 'expo-file-system';
import { Platform } from 'react-native';
import * as XLSX from 'xlsx';

import type { LabDoc, LabMemberDoc, RoomDoc, User } from '@/types';
import { resolveImportedRoom } from '@/utils/attendance-location';
import type {
  BulkImportType,
  BulkLabRow,
  BulkMemberRow,
  BulkTemplateFormat,
} from './types';

// ============================================================
// TEMPLATE DEFINITIONS (CSV & XLSX) FOR ALL 3 BULK MODES
// ============================================================

const TEMPLATE_SPECS: Record<
  BulkImportType,
  {
    baseFileName: string;
    sheetName: string;
    headers: string[];
    sampleRows: (string | number)[][];
  }
> = {
  labs: {
    baseFileName: 'template_bulk_kelas_praktikum',
    sheetName: 'Bulk_Kelas',
    // Lokasi & radius diambil dari master ruangan (rooms), bukan diisi manual
    headers: ['name', 'roomId', 'roomName', 'building', 'gracePeriodMinutes', 'lateFineAmount'],
    sampleRows: [
      ['A1', '', 'Nama ruangan sesuai master', 'Nama gedung sesuai master', 15, 10000],
      ['A2', '', 'Nama ruangan sesuai master', 'Nama gedung sesuai master', 15, 10000],
    ],
  },
  praktikan: {
    baseFileName: 'template_bulk_praktikan_kelas',
    sheetName: 'Bulk_Praktikan',
    headers: ['email', 'nim', 'name'],
    sampleRows: [['contoh.praktikan@email.com', '24060120000001', 'Nama Praktikan']],
  },
  asprak: {
    baseFileName: 'template_bulk_asprak_kelas',
    sheetName: 'Bulk_Asprak',
    headers: ['email', 'name'],
    sampleRows: [['contoh.asprak@email.com', 'Nama Asprak']],
  },
};

export function getTemplateSpec(type: BulkImportType) {
  return TEMPLATE_SPECS[type];
}

/**
 * Label kelas "Nama Praktikum - A1" (tanpa ruangan).
 * Tidak ditulis dobel bila nama kelas sudah diawali nama praktikum.
 */
export function formatLabOptionLabel(courseName: string | undefined, labName: string | undefined): string {
  const course = courseName?.trim() ?? '';
  const name = labName?.trim() ?? '';
  if (!course) return name;
  if (!name) return course;
  if (name.toLowerCase().startsWith(course.toLowerCase())) return name;
  return `${course} - ${name}`;
}

/**
 * Unduh template. `sampleRows` opsional menimpa contoh bawaan
 * (mis. contoh kelas memakai ruangan aktif yang sebenarnya).
 */
export async function downloadBulkTemplate(
  type: BulkImportType,
  format: BulkTemplateFormat,
  sampleRows?: (string | number)[][]
): Promise<{ fileName: string; uri?: string }> {
  const spec = TEMPLATE_SPECS[type];
  const fileName = `${spec.baseFileName}.${format}`;
  const aoa = [spec.headers, ...(sampleRows ?? spec.sampleRows)];
  const ws = XLSX.utils.aoa_to_sheet(aoa);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, spec.sheetName);

  const mimeType =
    format === 'csv'
      ? 'text/csv'
      : 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

  if (Platform.OS === 'web') {
    const data =
      format === 'csv'
        ? XLSX.utils.sheet_to_csv(ws)
        : (XLSX.write(wb, { bookType: 'xlsx', type: 'array' }) as ArrayBuffer);
    const blob = new Blob([data], { type: mimeType });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = fileName;
    anchor.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    return { fileName };
  }

  const targetFile = new File(Paths.cache, fileName);
  if (format === 'csv') {
    const csvContent = XLSX.utils.sheet_to_csv(ws);
    await targetFile.write(csvContent);
  } else {
    const bytes = XLSX.write(wb, { bookType: 'xlsx', type: 'array' }) as Uint8Array;
    await targetFile.write(new Uint8Array(bytes));
  }

  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const Sharing = require('expo-sharing');
    const canShare = await Sharing.isAvailableAsync();
    if (canShare) {
      await Sharing.shareAsync(targetFile.uri, {
        mimeType,
        dialogTitle: `Unduh ${fileName}`,
        UTI: format === 'csv' ? 'public.comma-separated-values-text' : 'org.openxmlformats.spreadsheetml.sheet',
      });
    }
  } catch (err) {
    console.warn('[BulkImport] expo-sharing tidak tersedia di build ini:', err);
  }

  return { fileName, uri: targetFile.uri };
}

// ============================================================
// ROW VALIDATION & DUPLICATE DETECTION (LIVE EDITABLE REVIEW)
// ============================================================

function parseStrictInteger(raw: string): number | null {
  const trimmed = raw.trim();
  if (!/^-?\d+$/.test(trimmed)) return null;
  const num = Number(trimmed);
  return Number.isSafeInteger(num) ? num : null;
}

/** Buang awalan "Nama Praktikum - " agar "Basis Data - A1" dan "A1" dianggap kelas yang sama. */
function stripCoursePrefix(name: string, courseName?: string): string {
  const label = name.trim();
  const course = courseName?.trim();
  if (!course) return label;
  const prefix = `${course} - `.toLowerCase();
  return label.toLowerCase().startsWith(prefix) ? label.slice(prefix.length).trim() : label;
}

function normalizeLabNameKey(name: string, courseName?: string): string {
  return stripCoursePrefix(name, courseName).toLowerCase().replace(/\s+/g, ' ');
}

/** Konteks validasi kelas: master ruangan & nama praktikum target. */
export interface BulkLabValidationContext {
  /** Bila diisi, setiap baris wajib cocok dengan satu ruangan aktif */
  rooms?: readonly RoomDoc[];
  courseName?: string;
}

export function validateBulkLabRow(
  row: Omit<BulkLabRow, 'errors'>,
  context: BulkLabValidationContext = {}
): BulkLabRow {
  const errors: string[] = [];
  let next = row;

  if (!stripCoursePrefix(row.name, context.courseName)) {
    errors.push('Nama kelas wajib diisi (mis. A1).');
  }

  if (context.rooms) {
    const room = resolveImportedRoom([...context.rooms], row.roomId, row.roomName, row.building);
    if (room) {
      next = { ...row, roomId: room.id, roomName: room.name, building: room.building };
    } else {
      errors.push(
        row.roomId.trim() || row.roomName.trim()
          ? 'Ruangan tidak ditemukan, tidak aktif, atau namanya tidak unik. Pilih ruangan dari master.'
          : 'Ruangan wajib dipilih dari master ruangan.'
      );
    }
  }

  const grace = parseStrictInteger(row.gracePeriodMinutes);
  if (grace === null || grace < 0) {
    errors.push('Toleransi keterlambatan harus bilangan bulat minimal 0 menit.');
  }

  const fine = parseStrictInteger(row.lateFineAmount);
  if (fine === null || fine < 0) {
    errors.push('Nominal denda harus bilangan bulat minimal Rp0.');
  }

  return { ...next, errors };
}

/**
 * Validasi batch baris kelas termasuk deteksi duplikat dalam satu file
 * serta bentrok dengan kelas aktif yang sudah ada pada praktikum target.
 */
export function validateBulkLabRows(
  rows: readonly Omit<BulkLabRow, 'errors'>[],
  existingLabs: readonly Pick<LabDoc, 'id' | 'name' | 'courseId' | 'isActive'>[] = [],
  targetCourseId?: string,
  context: BulkLabValidationContext = {}
): BulkLabRow[] {
  const existingNameKeys = new Set(
    existingLabs
      .filter((lab) => lab.isActive !== false && (!targetCourseId || lab.courseId === targetCourseId))
      .map((lab) => normalizeLabNameKey(lab.name, context.courseName))
      .filter(Boolean)
  );

  const seenInFile = new Map<string, number>();

  return rows.map((rawRow) => {
    const validated = validateBulkLabRow(rawRow, context);
    const errors = [...validated.errors];
    const nameKey = normalizeLabNameKey(validated.name, context.courseName);

    if (nameKey) {
      if (existingNameKeys.has(nameKey)) {
        errors.push('Nama kelas sudah terdaftar aktif pada praktikum target.');
      }
      const firstRowNum = seenInFile.get(nameKey);
      if (firstRowNum !== undefined) {
        errors.push(`Duplikat nama kelas dalam file (sama dengan Baris #${firstRowNum}).`);
      } else {
        seenInFile.set(nameKey, validated.rowNumber);
      }
    }

    return { ...validated, errors };
  });
}

export function validateBulkMemberRow(
  row: Omit<BulkMemberRow, 'errors' | 'matchedUserId' | 'matchedUserName' | 'matchedUserRole'>,
  expectedRole: 'praktikan' | 'asprak',
  users: readonly User[]
): BulkMemberRow {
  const errors: string[] = [];
  const cleanUserId = row.userId.trim();
  const cleanEmail = row.email.trim().toLowerCase();
  const cleanNim = row.nim.trim().toLowerCase();

  if (!cleanUserId && !cleanEmail && !cleanNim) {
    errors.push(expectedRole === 'praktikan' ? 'Isi Email atau NIM.' : 'Isi Email akun.');
  }

  let matched: User | undefined;
  if (cleanUserId) {
    matched = users.find((u) => u.id === cleanUserId || u.uid === cleanUserId);
  }
  if (!matched && cleanEmail) {
    matched = users.find((u) => u.email.trim().toLowerCase() === cleanEmail);
  }
  if (!matched && cleanNim) {
    matched = users.find((u) => (u.nim ?? '').trim().toLowerCase() === cleanNim);
  }

  if (!matched) {
    errors.push('Akun belum terdaftar. Pengguna perlu mendaftar/login terlebih dahulu.');
  } else if (matched.role !== expectedRole) {
    errors.push(`Role akun adalah "${matched.role}", bukan "${expectedRole}".`);
  }

  return {
    ...row,
    matchedUserId: matched?.id ?? null,
    matchedUserName: matched?.name ?? null,
    matchedUserRole: matched?.role ?? null,
    errors,
  };
}

/**
 * Praktikan yang sudah aktif di kelas lain pada praktikum yang sama dengan kelas target.
 * Hasil: userId → label kelas lain ("Nama Praktikum - A2").
 * Aturan: satu praktikan hanya menempati satu kelas per praktikum.
 */
export function findPraktikanCourseConflicts(
  targetLabId: string,
  labs: readonly Pick<LabDoc, 'id' | 'name' | 'courseId' | 'isActive'>[],
  labMembers: readonly Pick<LabMemberDoc, 'labId' | 'userId' | 'role' | 'isActive'>[],
  courseName?: string
): Map<string, string> {
  const conflicts = new Map<string, string>();
  const targetLab = labs.find((lab) => lab.id === targetLabId);
  if (!targetLab?.courseId) return conflicts;

  const siblingLabs = new Map(
    labs
      .filter((lab) => lab.id !== targetLabId && lab.courseId === targetLab.courseId && lab.isActive !== false)
      .map((lab) => [lab.id, lab] as const)
  );
  for (const member of labMembers) {
    if (member.role !== 'praktikan' || member.isActive === false) continue;
    const lab = siblingLabs.get(member.labId);
    if (lab && !conflicts.has(member.userId)) {
      conflicts.set(member.userId, formatLabOptionLabel(courseName, lab.name));
    }
  }
  return conflicts;
}

/**
 * Validasi batch baris Bulk Anggota (Praktikan/Asprak) termasuk deteksi duplikat
 * pengguna dalam satu file, anggota yang sudah aktif di kelas target, dan
 * (praktikan) yang sudah aktif di kelas lain pada praktikum yang sama.
 */
export function validateBulkMemberRows(
  rows: readonly Omit<
    BulkMemberRow,
    'errors' | 'matchedUserId' | 'matchedUserName' | 'matchedUserRole'
  >[],
  expectedRole: 'praktikan' | 'asprak',
  users: readonly User[],
  existingActiveMemberUserIds: readonly string[] = [],
  courseConflictByUserId?: ReadonlyMap<string, string>
): BulkMemberRow[] {
  const existingSet = new Set(existingActiveMemberUserIds.filter(Boolean));
  const seenUserIds = new Map<string, number>();

  return rows.map((rawRow) => {
    const validated = validateBulkMemberRow(rawRow, expectedRole, users);
    const errors = [...validated.errors];

    if (validated.matchedUserId) {
      if (existingSet.has(validated.matchedUserId)) {
        errors.push('Pengguna sudah terdaftar aktif pada kelas target.');
      }
      const otherClass =
        expectedRole === 'praktikan' ? courseConflictByUserId?.get(validated.matchedUserId) : undefined;
      if (otherClass) {
        errors.push(
          `Sudah terdaftar di kelas ${otherClass}. Satu praktikan hanya boleh di satu kelas per praktikum (gunakan Pindah Kelas).`
        );
      }
      const firstRowNum = seenUserIds.get(validated.matchedUserId);
      if (firstRowNum !== undefined) {
        errors.push(`Duplikat pengguna dalam file (sama dengan Baris #${firstRowNum}).`);
      } else {
        seenUserIds.set(validated.matchedUserId, validated.rowNumber);
      }
    }

    return { ...validated, errors };
  });
}

// ============================================================
// FLEXIBLE HEADER NORMALIZATION & PARSER (CSV & XLSX)
// ============================================================

function pickCell(record: Record<string, unknown>, aliases: string[]): string {
  const normalizedEntries = Object.entries(record).map(([k, v]) => [
    k.trim().toLowerCase().replace(/[\s_-]+/g, ''),
    v,
  ] as const);

  for (const alias of aliases) {
    const key = alias.toLowerCase().replace(/[\s_-]+/g, '');
    const found = normalizedEntries.find(([k]) => k === key);
    if (found && found[1] !== undefined && found[1] !== null) {
      return String(found[1]).trim();
    }
  }
  return '';
}

function parseRawRecordsFromWorkbook(workbook: XLSX.WorkBook): Record<string, unknown>[] {
  const firstSheetName = workbook.SheetNames[0];
  if (!firstSheetName) return [];
  const sheet = workbook.Sheets[firstSheetName];
  return XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet, {
    defval: '',
    raw: false,
  });
}

export function parseLabRowsFromRecords(
  records: Record<string, unknown>[],
  existingLabs: readonly Pick<LabDoc, 'id' | 'name' | 'courseId' | 'isActive'>[] = [],
  targetCourseId?: string,
  defaults?: { gracePeriodMinutes: number; lateFineAmount: number },
  context: BulkLabValidationContext = {}
): BulkLabRow[] {
  const rawRows = records
    .filter((r) => Object.values(r).some((v) => String(v ?? '').trim() !== ''))
    .map((record, index) => ({
      rowId: `lab-row-${index + 1}-${Date.now().toString(36)}`,
      rowNumber: index + 2,
      decision: 'accepted' as const,
      name: pickCell(record, ['name', 'namakelas', 'kelas', 'nama', 'classname']),
      roomId: pickCell(record, ['roomid', 'idruangan']),
      roomName: pickCell(record, ['roomname', 'ruangan', 'namaruangan', 'ruang', 'room', 'address']),
      building: pickCell(record, ['building', 'gedung']),
      gracePeriodMinutes:
        pickCell(record, ['graceperiodminutes', 'graceperiod', 'toleransi', 'toleransimenit']) ||
        (defaults ? String(defaults.gracePeriodMinutes) : '15'),
      lateFineAmount:
        pickCell(record, ['latefineamount', 'denda', 'nominaldenda', 'fine']) ||
        (defaults ? String(defaults.lateFineAmount) : '10000'),
    }));

  return validateBulkLabRows(rawRows, existingLabs, targetCourseId, context);
}

export function parseMemberRowsFromRecords(
  records: Record<string, unknown>[],
  expectedRole: 'praktikan' | 'asprak',
  users: readonly User[],
  existingActiveMemberUserIds: readonly string[] = [],
  courseConflictByUserId?: ReadonlyMap<string, string>
): BulkMemberRow[] {
  const rawRows = records
    .filter((r) => Object.values(r).some((v) => String(v ?? '').trim() !== ''))
    .map((record, index) => ({
      rowId: `member-row-${index + 1}-${Date.now().toString(36)}`,
      rowNumber: index + 2,
      decision: 'accepted' as const,
      userId: pickCell(record, ['userid', 'uid', 'id']),
      email: pickCell(record, ['email', 'emailsso', 'mail']),
      nim: pickCell(record, ['nim', 'npm', 'nrp']),
      name: pickCell(record, ['name', 'nama', 'namalengkap']),
    }));

  return validateBulkMemberRows(
    rawRows,
    expectedRole,
    users,
    existingActiveMemberUserIds,
    courseConflictByUserId
  );
}

export async function pickAndParseSpreadsheetFile(): Promise<{
  fileName: string;
  records: Record<string, unknown>[];
} | null> {
  let DocumentPicker: any = null;
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    DocumentPicker = require('expo-document-picker');
  } catch (err) {
    console.warn('[BulkImport] expo-document-picker tidak tersedia:', err);
  }

  if (!DocumentPicker || typeof DocumentPicker.getDocumentAsync !== 'function') {
    throw new Error(
      "Modul native 'expo-document-picker' belum terpasang di build ini. Jalankan kompilasi Development Build untuk menggunakan fitur import spreadsheet."
    );
  }

  const result = await DocumentPicker.getDocumentAsync({
    type: [
      'text/csv',
      'text/comma-separated-values',
      'application/csv',
      'application/vnd.ms-excel',
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      '*/*',
    ],
    copyToCacheDirectory: true,
    multiple: false,
  });

  if (result.canceled || !result.assets || result.assets.length === 0) {
    return null;
  }

  const asset = result.assets[0];
  let workbook: XLSX.WorkBook;

  if (Platform.OS === 'web' && asset.file) {
    const buffer = await asset.file.arrayBuffer();
    workbook = XLSX.read(buffer, { type: 'array' });
  } else {
    const file = new File(asset.uri);
    const buffer = await file.arrayBuffer();
    workbook = XLSX.read(buffer, { type: 'array' });
  }

  const records = parseRawRecordsFromWorkbook(workbook);
  return {
    fileName: asset.name || 'import-file',
    records,
  };
}
