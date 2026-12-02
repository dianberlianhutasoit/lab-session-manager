import { File, Paths } from 'expo-file-system';
import { Platform } from 'react-native';
import * as XLSX from 'xlsx';

import type { LabDoc, User } from '@/types';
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
    baseFileName: 'template_bulk_1_lab_per_matkul',
    sheetName: 'Bulk_Labs',
    headers: [
      'name',
      'building',
      'address',
      'latitude',
      'longitude',
      'radiusMeters',
      'gracePeriodMinutes',
      'lateFineAmount',
      'roomId',
    ],
    sampleRows: [
      [
        'Lab Pemrograman A',
        'Gedung Fasilkom Lt. 2',
        'Ruang 201 Gedung Fasilkom',
        -6.9175,
        107.6191,
        30,
        15,
        10000,
        'room-201',
      ],
      [
        'Lab Pemrograman B',
        'Gedung Fasilkom Lt. 2',
        'Ruang 202 Gedung Fasilkom',
        -6.9176,
        107.6192,
        30,
        15,
        15000,
        'room-202',
      ],
    ],
  },
  praktikan: {
    baseFileName: 'template_bulk_2_alokasi_praktikan',
    sheetName: 'Bulk_Praktikan',
    headers: ['email', 'nim', 'name', 'userId'],
    sampleRows: [
      ['mhs1@test.com', '2110511001', 'Nadia Putri', 'user-mhs-1'],
      ['mhs2@test.com', '2110511002', 'Rafi Pratama', 'user-mhs-2'],
    ],
  },
  asprak: {
    baseFileName: 'template_bulk_3_alokasi_asprak',
    sheetName: 'Bulk_Asprak',
    headers: ['email', 'name', 'userId'],
    sampleRows: [
      ['asprak@test.com', 'Dimas Saputra', 'user-asprak-1'],
      ['ayu.asprak@test.com', 'Ayu Lestari', 'user-asprak-2'],
    ],
  },
};

export function getTemplateSpec(type: BulkImportType) {
  return TEMPLATE_SPECS[type];
}

export async function downloadBulkTemplate(
  type: BulkImportType,
  format: BulkTemplateFormat
): Promise<{ fileName: string; uri?: string }> {
  const spec = TEMPLATE_SPECS[type];
  const fileName = `${spec.baseFileName}.${format}`;
  const aoa = [spec.headers, ...spec.sampleRows];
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

function parseStrictNumber(raw: string): number | null {
  const trimmed = raw.trim();
  if (!/^-?\d+(?:\.\d+)?$/.test(trimmed)) return null;
  const num = Number(trimmed);
  return Number.isFinite(num) ? num : null;
}

function parseStrictInteger(raw: string): number | null {
  const trimmed = raw.trim();
  if (!/^-?\d+$/.test(trimmed)) return null;
  const num = Number(trimmed);
  return Number.isSafeInteger(num) ? num : null;
}

function normalizeLabNameKey(name: string): string {
  return name.trim().toLowerCase().replace(/\s+/g, ' ');
}

export function validateBulkLabRow(row: Omit<BulkLabRow, 'errors'>): BulkLabRow {
  const errors: string[] = [];

  if (!row.name.trim()) {
    errors.push('Nama lab wajib diisi.');
  }
  if (!row.building.trim()) {
    errors.push('Gedung/lokasi wajib diisi.');
  }

  const lat = parseStrictNumber(row.latitude);
  if (lat === null || lat < -90 || lat > 90) {
    errors.push('Latitude harus antara -90 s/d 90.');
  }

  const lng = parseStrictNumber(row.longitude);
  if (lng === null || lng < -180 || lng > 180) {
    errors.push('Longitude harus antara -180 s/d 180.');
  }

  const radius = parseStrictNumber(row.radiusMeters);
  if (radius === null || radius <= 0) {
    errors.push('Radius presensi harus > 0 meter.');
  }

  const grace = parseStrictInteger(row.gracePeriodMinutes);
  if (grace === null || grace < 0) {
    errors.push('Toleransi keterlambatan harus bilangan bulat minimal 0 menit.');
  }

  const fine = parseStrictInteger(row.lateFineAmount);
  if (fine === null || fine < 0) {
    errors.push('Nominal denda harus bilangan bulat minimal Rp0.');
  }

  return { ...row, errors };
}

/**
 * Validasi batch baris Bulk Lab termasuk deteksi duplikat dalam satu file
 * serta bentrok dengan laboratorium aktif yang sudah ada pada mata kuliah target.
 */
export function validateBulkLabRows(
  rows: readonly Omit<BulkLabRow, 'errors'>[],
  existingLabs: readonly Pick<LabDoc, 'id' | 'name' | 'courseId' | 'isActive'>[] = [],
  targetCourseId?: string
): BulkLabRow[] {
  const existingNameKeys = new Set(
    existingLabs
      .filter((lab) => lab.isActive !== false && (!targetCourseId || lab.courseId === targetCourseId))
      .map((lab) => normalizeLabNameKey(lab.name))
      .filter(Boolean)
  );

  const seenInFile = new Map<string, number>();

  return rows.map((rawRow) => {
    const validated = validateBulkLabRow(rawRow);
    const errors = [...validated.errors];
    const nameKey = normalizeLabNameKey(validated.name);

    if (nameKey) {
      if (existingNameKeys.has(nameKey)) {
        errors.push('Nama lab sudah terdaftar aktif pada mata kuliah target.');
      }
      const firstRowNum = seenInFile.get(nameKey);
      if (firstRowNum !== undefined) {
        errors.push(`Duplikat nama lab dalam file (sama dengan Baris #${firstRowNum}).`);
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
    errors.push('Isi minimal salah satu: Email, NIM, atau User ID.');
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
    errors.push('Pengguna belum ditemukan di koleksi users.');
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
 * Validasi batch baris Bulk Anggota (Praktikan/Asprak) termasuk deteksi duplikat
 * pengguna dalam satu file serta anggota yang sudah terdaftar aktif di lab target.
 */
export function validateBulkMemberRows(
  rows: readonly Omit<
    BulkMemberRow,
    'errors' | 'matchedUserId' | 'matchedUserName' | 'matchedUserRole'
  >[],
  expectedRole: 'praktikan' | 'asprak',
  users: readonly User[],
  existingActiveMemberUserIds: readonly string[] = []
): BulkMemberRow[] {
  const existingSet = new Set(existingActiveMemberUserIds.filter(Boolean));
  const seenUserIds = new Map<string, number>();

  return rows.map((rawRow) => {
    const validated = validateBulkMemberRow(rawRow, expectedRole, users);
    const errors = [...validated.errors];

    if (validated.matchedUserId) {
      if (existingSet.has(validated.matchedUserId)) {
        errors.push('Pengguna sudah terdaftar aktif pada lab target.');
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
  defaults?: { gracePeriodMinutes: number; lateFineAmount: number }
): BulkLabRow[] {
  const rawRows = records
    .filter((r) => Object.values(r).some((v) => String(v ?? '').trim() !== ''))
    .map((record, index) => ({
      rowId: `lab-row-${index + 1}-${Date.now().toString(36)}`,
      rowNumber: index + 2,
      decision: 'accepted' as const,
      name: pickCell(record, ['name', 'namalab', 'nama', 'labname', 'laboratorium']),
      building: pickCell(record, ['building', 'gedung', 'locationname', 'lokasi']),
      address: pickCell(record, ['address', 'alamat', 'ruang', 'room']),
      roomId: pickCell(record, ['roomid', 'idruangan']),
      latitude: pickCell(record, ['latitude', 'lat']),
      longitude: pickCell(record, ['longitude', 'lng', 'lon', 'long']),
      radiusMeters: pickCell(record, ['radiusmeters', 'radius', 'geofence']) || '30',
      gracePeriodMinutes:
        pickCell(record, ['graceperiodminutes', 'graceperiod', 'toleransi', 'toleransimenit']) ||
        (defaults ? String(defaults.gracePeriodMinutes) : '15'),
      lateFineAmount:
        pickCell(record, ['latefineamount', 'denda', 'nominaldenda', 'fine']) ||
        (defaults ? String(defaults.lateFineAmount) : '10000'),
    }));

  return validateBulkLabRows(rawRows, existingLabs, targetCourseId);
}

export function parseMemberRowsFromRecords(
  records: Record<string, unknown>[],
  expectedRole: 'praktikan' | 'asprak',
  users: readonly User[],
  existingActiveMemberUserIds: readonly string[] = []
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

  return validateBulkMemberRows(rawRows, expectedRole, users, existingActiveMemberUserIds);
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

export function parseSampleRecordsForPreview(type: BulkImportType): Record<string, unknown>[] {
  const spec = TEMPLATE_SPECS[type];
  return spec.sampleRows.map((row) => {
    const obj: Record<string, unknown> = {};
    spec.headers.forEach((h, i) => {
      obj[h] = String(row[i] ?? '');
    });
    return obj;
  });
}
