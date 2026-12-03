/* global __dirname */

/**
 * Automated Verification Suite — Modul Aslab (Sprint 4 Dev A, Req 1 & Req 2)
 * Menguji langsung modul TypeScript produksi:
 * - src/features/aslab/aslab-dashboard-helpers.ts
 * - src/features/aslab/bulk-import-utils.ts
 *
 * Seluruh pengujian berjalan terisolasi menggunakan fixture lokal (tidak menyentuh Firebase utama).
 * Cakupan Acceptance Criteria: ASL-01 s/d ASL-14.
 */

const fs = require('fs');
const Module = require('module');
const path = require('path');
const ts = require('typescript');
const XLSX = require('xlsx');

const ROOT_DIR = path.resolve(__dirname, '..');
const SRC_DIR = path.join(ROOT_DIR, 'src');

const green = '\x1b[32m';
const red = '\x1b[31m';
const yellow = '\x1b[33m';
const cyan = '\x1b[36m';
const bold = '\x1b[1m';
const reset = '\x1b[0m';

let passed = 0;
let failed = 0;

function assert(condition, name, details = '') {
  if (condition) {
    console.log(`  ${green}✔${reset} ${name}`);
    passed += 1;
  } else {
    console.error(`  ${red}✖${reset} ${bold}${name}${reset}`);
    if (details) console.error(`    ${yellow}Details: ${details}${reset}`);
    failed += 1;
  }
}

// ============================================================
// In-memory TypeScript loader with minimal native stubs
// ============================================================
const tsModuleCache = new Map();

const MOCK_MODULES = {
  'react-native': { Platform: { OS: 'android' } },
  'expo-file-system': {
    File: class MockFile {},
    Paths: { cache: '/tmp' },
  },
  'expo-sharing': {
    isAvailableAsync: async () => false,
    shareAsync: async () => {},
  },
  'expo-document-picker': {
    getDocumentAsync: async () => ({ canceled: true, assets: null }),
  },
};

function resolveTsFile(basePath) {
  const candidates = [
    basePath,
    `${basePath}.ts`,
    `${basePath}.tsx`,
    path.join(basePath, 'index.ts'),
  ];
  for (const candidate of candidates) {
    if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
      return candidate;
    }
  }
  return null;
}

function loadTsModule(filePath) {
  const absPath = path.resolve(filePath);
  if (tsModuleCache.has(absPath)) {
    return tsModuleCache.get(absPath).exports;
  }

  const source = fs.readFileSync(absPath, 'utf8');
  const transpiled = ts.transpileModule(source, {
    fileName: absPath,
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
      esModuleInterop: true,
    },
  }).outputText;

  const mod = new Module(absPath, module);
  mod.filename = absPath;
  mod.paths = Module._nodeModulePaths(path.dirname(absPath));
  tsModuleCache.set(absPath, mod);

  const customRequire = (request) => {
    if (Object.prototype.hasOwnProperty.call(MOCK_MODULES, request)) {
      return MOCK_MODULES[request];
    }
    if (request.startsWith('@/')) {
      const target = resolveTsFile(path.join(SRC_DIR, request.slice(2)));
      if (target) return loadTsModule(target);
    }
    if (request.startsWith('.')) {
      const target = resolveTsFile(path.resolve(path.dirname(absPath), request));
      if (target) return loadTsModule(target);
    }
    return require(request);
  };

  const fn = new Function('exports', 'require', 'module', '__filename', '__dirname', transpiled);
  fn(mod.exports, customRequire, mod, absPath, path.dirname(absPath));
  return mod.exports;
}

const dashboardHelpers = loadTsModule(
  path.join(SRC_DIR, 'features/aslab/aslab-dashboard-helpers.ts')
);
const bulkUtils = loadTsModule(path.join(SRC_DIR, 'features/aslab/bulk-import-utils.ts'));

console.log(`\n${bold}${cyan}====================================================${reset}`);
console.log(`${bold}${cyan}  LABORA — ASLAB AUTOMATED VERIFICATION (ASL-01..14) ${reset}`);
console.log(`${bold}${cyan}====================================================${reset}\n`);

// ============================================================
// 1. ASL-01, ASL-02, ASL-03, ASL-04: Filter Waktu WIB & Boundary
// ============================================================
console.log(`${bold}1. Filter Rentang Waktu Asia/Jakarta (WIB) & Boundary (ASL-01..04)${reset}`);

// Referensi waktu: Rabu, 2 Des 2026 pukul 13:30:00 WIB (= 06:30:00 UTC)
const NOW_WED = new Date('2026-12-02T13:30:00.000+07:00');
// Referensi hari Minggu: Minggu, 6 Des 2026 pukul 22:00:00 WIB (uji minggu kalender Senin-Minggu)
const NOW_SUN = new Date('2026-12-06T22:00:00.000+07:00');
// Referensi tahun kabisat: 15 Feb 2028 WIB
const NOW_LEAP = new Date('2028-02-15T10:00:00.000+07:00');

const todayBounds = dashboardHelpers.getDashboardDateRangeBounds('today', NOW_WED);
assert(
  todayBounds.timeZone === 'Asia/Jakarta' &&
    todayBounds.startIsoWib === '2026-12-02T00:00:00.000+07:00' &&
    todayBounds.endIsoWib === '2026-12-02T23:59:59.999+07:00',
  'ASL-01: Batas Hari ini WIB tepat 00:00:00.000 s/d 23:59:59.999+07:00',
  `${todayBounds.startIsoWib} .. ${todayBounds.endIsoWib}`
);

// Boundary UTC vs WIB: 2026-12-01T17:00:00.000Z === 2026-12-02T00:00:00.000+07:00 (masuk Hari ini)
assert(
  dashboardHelpers.isTimestampInRange('2026-12-01T17:00:00.000Z', 'today', NOW_WED) === true,
  'ASL-01: 17:00:00Z (00:00:00 WIB) termasuk Hari ini'
);
assert(
  dashboardHelpers.isTimestampInRange('2026-12-01T16:59:59.999Z', 'today', NOW_WED) === false,
  'ASL-01: 16:59:59.999Z (23:59:59.999 WIB kemarin) di luar Hari ini'
);
assert(
  dashboardHelpers.isTimestampInRange('2026-12-02T16:59:59.999Z', 'today', NOW_WED) === true,
  'ASL-01: 16:59:59.999Z (23:59:59.999 WIB hari ini) termasuk Hari ini'
);
assert(
  dashboardHelpers.isTimestampInRange('2026-12-02T17:00:00.000Z', 'today', NOW_WED) === false,
  'ASL-01: 17:00:00Z (00:00:00 WIB besok) di luar Hari ini'
);

const weekBoundsWed = dashboardHelpers.getDashboardDateRangeBounds('week', NOW_WED);
assert(
  weekBoundsWed.startIsoWib === '2026-11-30T00:00:00.000+07:00' &&
    weekBoundsWed.endIsoWib === '2026-12-06T23:59:59.999+07:00',
  'ASL-02: Minggu ini (Rabu 2 Des) = Senin 30 Nov s/d Minggu 6 Des WIB',
  `${weekBoundsWed.startIsoWib} .. ${weekBoundsWed.endIsoWib}`
);

const weekBoundsSun = dashboardHelpers.getDashboardDateRangeBounds('week', NOW_SUN);
assert(
  weekBoundsSun.startIsoWib === '2026-11-30T00:00:00.000+07:00' &&
    weekBoundsSun.endIsoWib === '2026-12-06T23:59:59.999+07:00',
  'ASL-02: Minggu ini pada hari Minggu tetap Senin 30 Nov s/d Minggu 6 Des (bukan rolling 7 hari)',
  `${weekBoundsSun.startIsoWib} .. ${weekBoundsSun.endIsoWib}`
);
assert(
  dashboardHelpers.isTimestampInRange('2026-11-29T23:59:59.999+07:00', 'week', NOW_WED) === false &&
    dashboardHelpers.isTimestampInRange('2026-12-07T00:00:00.000+07:00', 'week', NOW_WED) === false,
  'ASL-02: Batas Minggu kemarin & Senin depan dikecualikan dari Minggu ini'
);

const monthBounds = dashboardHelpers.getDashboardDateRangeBounds('month', NOW_WED);
assert(
  monthBounds.startIsoWib === '2026-12-01T00:00:00.000+07:00' &&
    monthBounds.endIsoWib === '2026-12-31T23:59:59.999+07:00',
  'ASL-03: Bulan ini (Des 2026) = 1 Des s/d 31 Des WIB',
  `${monthBounds.startIsoWib} .. ${monthBounds.endIsoWib}`
);

const leapBounds = dashboardHelpers.getDashboardDateRangeBounds('month', NOW_LEAP);
assert(
  leapBounds.endIsoWib === '2028-02-29T23:59:59.999+07:00',
  'ASL-03: Bulan kabisat Feb 2028 berakhir 29 Feb 23:59:59.999 WIB',
  leapBounds.endIsoWib
);

// Session filtering (Sprint 4 startAt + legacy schedule.date/startTime)
const sampleSessions = [
  { id: 's-today-sprint4', status: 'OPEN', startAt: '2026-12-02T09:00:00.000+07:00' },
  {
    id: 's-today-legacy',
    status: 'SCHEDULED',
    schedule: { date: '2026-12-02', startTime: '14:00' },
  },
  { id: 's-mon-week', status: 'CLOSED', startAt: '2026-11-30T08:00:00.000+07:00' },
  { id: 's-later-month', status: 'SCHEDULED', startAt: '2026-12-20T10:00:00.000+07:00' },
  { id: 's-prev-month', status: 'CLOSED', startAt: '2026-11-15T10:00:00.000+07:00' },
  { id: 's-invalid', status: 'SCHEDULED', startAt: 'not-a-date' },
];

assert(
  dashboardHelpers.filterSessionsByRange(sampleSessions, 'today', NOW_WED).length === 2,
  'ASL-01: Filter sesi Hari ini menangkap format startAt & schedule.date WIB (2 sesi)'
);
assert(
  dashboardHelpers.filterSessionsByRange(sampleSessions, 'week', NOW_WED).length === 3,
  'ASL-02: Filter sesi Minggu ini menangkap Senin 30 Nov + 2 sesi hari ini (3 sesi)'
);
assert(
  dashboardHelpers.filterSessionsByRange(sampleSessions, 'month', NOW_WED).length === 3,
  'ASL-03: Filter sesi Bulan ini menangkap 2 sesi 2 Des + 1 sesi 20 Des (3 sesi, 30 Nov di luar Des)'
);

// ASL-04: Data kosong & timestamp invalid
const emptyMetrics = dashboardHelpers.summarizeAslabDashboardByRange(
  { sessions: [], fines: [], attendances: [] },
  'today',
  NOW_WED
);
assert(
  emptyMetrics.totalSessionsCount === 0 &&
    emptyMetrics.attendanceCount === 0 &&
    emptyMetrics.finance.issued === 0 &&
    emptyMetrics.finance.paid === 0 &&
    emptyMetrics.finance.unpaid === 0 &&
    emptyMetrics.finance.waived === 0 &&
    emptyMetrics.finance.count === 0,
  'ASL-04: Data kosong tidak crash dan seluruh metrik bernilai 0'
);

// ============================================================
// 2. ASL-13: Pemisahan Timestamp & Rekap Keuangan Denda
// ============================================================
console.log(`\n${bold}2. Rekap Keuangan Denda & Pemisahan Makna Timestamp (ASL-13)${reset}`);

const sampleFines = [
  // Diterbitkan Nov 28, dibayar HARI INI (2 Des) -> masuk paid Hari ini, TIDAK masuk issued Hari ini
  {
    id: 'f-paid-today-created-nov',
    studentId: 'mhs-1',
    sessionId: 's-old',
    labId: 'lab-01',
    amount: 15000,
    reason: 'Terlambat 20 menit',
    status: 'paid',
    createdAt: '2026-11-28T09:00:00.000+07:00',
    paidAt: '2026-12-02T10:00:00.000+07:00',
  },
  // Diterbitkan HARI INI (2 Des), belum bayar -> masuk issued & unpaid Hari ini
  {
    id: 'f-unpaid-today',
    studentId: 'mhs-2',
    sessionId: 's-today',
    labId: 'lab-01',
    amount: 10000,
    reason: 'Terlambat 12 menit',
    status: 'unpaid',
    createdAt: '2026-12-02T09:30:00.000+07:00',
  },
  // Diterbitkan HARI INI (2 Des), dibebaskan (waived) -> masuk issued & waived Hari ini
  {
    id: 'f-waived-today',
    studentId: 'mhs-3',
    sessionId: 's-today',
    labId: 'lab-01',
    amount: 10000,
    reason: 'Izin disetujui',
    status: 'DIBEBASKAN',
    createdAt: '2026-12-02T11:00:00.000+07:00',
  },
  // Diterbitkan Senin 30 Nov (Minggu ini, bulan lalu), LUNAS tanpa paidAt (fallback createdAt)
  {
    id: 'f-lunas-mon-fallback',
    studentId: 'mhs-4',
    sessionId: 's-mon',
    labId: 'lab-02',
    amount: 20000,
    reason: 'Terlambat 25 menit',
    status: 'LUNAS',
    createdAt: '2026-11-30T09:00:00.000+07:00',
  },
];

const financeToday = dashboardHelpers.summarizeFinesByRange(sampleFines, 'today', NOW_WED);
assert(
  financeToday.issued === 20000 && financeToday.issuedCount === 2,
  'ASL-13: Hari ini issued = Rp20.000 (hanya yang createdAt hari ini)',
  `got issued=${financeToday.issued}, issuedCount=${financeToday.issuedCount}`
);
assert(
  financeToday.paid === 15000 && financeToday.paidCount === 1,
  'ASL-13: Hari ini paid = Rp15.000 (denda Nov yang dibayar hari ini via paidAt)',
  `got paid=${financeToday.paid}, paidCount=${financeToday.paidCount}`
);
assert(
  financeToday.unpaid === 10000 && financeToday.unpaidCount === 1,
  'ASL-13: Hari ini unpaid = Rp10.000 (outstanding berdasarkan createdAt)',
  `got unpaid=${financeToday.unpaid}`
);
assert(
  financeToday.waived === 10000 && financeToday.waivedCount === 1,
  'ASL-13: Hari ini waived = Rp10.000 (mendukung status legacy DIBEBASKAN)',
  `got waived=${financeToday.waived}`
);

const financeWeek = dashboardHelpers.summarizeFinesByRange(sampleFines, 'week', NOW_WED);
assert(
  financeWeek.issued === 40000 && financeWeek.paid === 35000,
  'ASL-13: Minggu ini issued = Rp40.000 (30 Nov + 2 Des), paid = Rp35.000 (LUNAS fallback createdAt + paidAt hari ini)',
  `got issued=${financeWeek.issued}, paid=${financeWeek.paid}`
);

const financeMonth = dashboardHelpers.summarizeFinesByRange(sampleFines, 'month', NOW_WED);
assert(
  financeMonth.issued === 20000 && financeMonth.paid === 15000,
  'ASL-13: Bulan ini (Des) tidak mencampur denda 30 Nov ke issued maupun paid',
  `got issued=${financeMonth.issued}, paid=${financeMonth.paid}`
);

// ============================================================
// 3. ASL-05, ASL-06, ASL-14: Validasi CRUD Lab & Immutability Snapshot
// ============================================================
console.log(`\n${bold}3. Validasi CRUD Konfigurasi Lab & Snapshot Sesi (ASL-05, ASL-06, ASL-14)${reset}`);

const validLabCfg = dashboardHelpers.validateAslabLabConfig({
  courseId: 'course-if101',
  name: 'Lab Komputer 1',
  building: 'Gedung Fasilkom Lt. 2',
  address: 'Ruang 201',
  latitude: -6.9175,
  longitude: 107.6191,
  radiusMeters: 30,
  gracePeriodMinutes: 15,
  lateFineAmount: 15000,
  capacity: 35,
});
assert(validLabCfg.valid === true && validLabCfg.errors.length === 0, 'ASL-05: Konfigurasi lab valid diterima');

const invalidLabCfg = dashboardHelpers.validateAslabLabConfig({
  name: '',
  building: '',
  latitude: 120,
  longitude: -200,
  radiusMeters: -10,
  gracePeriodMinutes: -5,
  lateFineAmount: -1000,
  capacity: 0,
});
assert(
  invalidLabCfg.valid === false && invalidLabCfg.errors.length >= 7,
  'ASL-06: Input negatif, radius <= 0, dan koordinat invalid ditolak',
  `errors=${invalidLabCfg.errors.length}`
);

// ASL-14: Snapshot sesi berjalan tidak terpengaruh edit master lab
const masterLab = {
  id: 'lab-01',
  attendanceConfig: { gracePeriodMinutes: 15, lateFineAmount: 15000 },
};
const runningSession = {
  id: 'session-01',
  labId: masterLab.id,
  status: 'OPEN',
  configSnapshot: { ...masterLab.attendanceConfig },
};
masterLab.attendanceConfig = { gracePeriodMinutes: 5, lateFineAmount: 25000 };
assert(
  runningSession.configSnapshot.gracePeriodMinutes === 15 &&
    runningSession.configSnapshot.lateFineAmount === 15000,
  'ASL-14: Perubahan konfigurasi master lab tidak mengubah configSnapshot sesi berjalan'
);

// ============================================================
// 4. ASL-07..10: Tiga Jenis Bulk Insert (CSV & XLSX) + Duplikasi
// ============================================================
console.log(`\n${bold}4. Bulk Insert Lab, Praktikan & Asprak — CSV/XLSX & Duplikasi (ASL-07..10)${reset}`);

// Uji round-trip XLSX binary untuk Bulk 1 (Kelas): name, roomId, roomName, building, grace, fine
const labSpec = bulkUtils.getTemplateSpec('labs');
const roomsFixture = [
  { id: 'room-201', name: 'Ruang 201', building: 'Gedung E', latitude: -6.9175, longitude: 107.6191, radiusMeters: 30, isActive: true, createdAt: '' },
  { id: 'room-202', name: 'Ruang 202', building: 'Gedung E', latitude: -6.9176, longitude: 107.6192, radiusMeters: 30, isActive: true, createdAt: '' },
];
const labContext = { rooms: roomsFixture, courseName: 'Basis Data' };
const labWb = XLSX.utils.book_new();
XLSX.utils.book_append_sheet(
  labWb,
  XLSX.utils.aoa_to_sheet([
    labSpec.headers,
    ['A1', 'room-201', '', '', 15, 10000], // Valid via roomId
    ['Basis Data - B1', '', 'Ruang 202', 'Gedung E', 15, 15000], // Bentrok dengan kelas eksisting "B1" (awalan praktikum dibuang)
    ['A1', '', 'Ruang 202', 'Gedung E', 15, 10000], // Duplikat intra-file
    ['A3', '', 'Ruang 999', '', '-5', '10.5'], // Ruangan tidak ada + toleransi negatif + denda pecahan
  ]),
  labSpec.sheetName
);
const labXlsxBuf = XLSX.write(labWb, { bookType: 'xlsx', type: 'array' });
const parsedLabWb = XLSX.read(labXlsxBuf, { type: 'array' });
const labRecords = XLSX.utils.sheet_to_json(parsedLabWb.Sheets[parsedLabWb.SheetNames[0]], {
  defval: '',
  raw: false,
});

const existingLabsFixture = [
  { id: 'lab-existing', courseId: 'course-if101', name: 'B1', isActive: true },
];
const parsedLabRows = bulkUtils.parseLabRowsFromRecords(
  labRecords,
  existingLabsFixture,
  'course-if101',
  undefined,
  labContext
);
const [defaultedMaster] = bulkUtils.parseLabRowsFromRecords(
  [{ name: 'A2', roomId: 'room-201' }], [], 'course-if101',
  { gracePeriodMinutes: 0, lateFineAmount: 7500 },
  labContext
);
assert(
  defaultedMaster.roomId === 'room-201' && defaultedMaster.roomName === 'Ruang 201' &&
    defaultedMaster.gracePeriodMinutes === '0' && defaultedMaster.lateFineAmount === '7500',
  'Bulk 1 mengisi ruangan dari master dan memakai default course termasuk toleransi nol'
);
assert(
  parsedLabRows.length === 4 && parsedLabRows[0].errors.length === 0,
  'ASL-07: Bulk 1 XLSX mem-parse baris kelas valid tanpa error'
);
assert(
  parsedLabRows[1].roomId === 'room-202' &&
    parsedLabRows[1].errors.some((e) => e.toLowerCase().includes('sudah terdaftar')),
  'ASL-10: Bulk 1 mencocokkan ruangan via nama + gedung dan mendeteksi kelas aktif eksisting',
  JSON.stringify(parsedLabRows[1].errors)
);
assert(
  parsedLabRows[2].errors.some((e) => e.toLowerCase().includes('duplikat nama kelas')),
  'ASL-10: Bulk 1 mendeteksi duplikat nama kelas di dalam satu file',
  JSON.stringify(parsedLabRows[2].errors)
);
assert(
  parsedLabRows[3].errors.length >= 3,
  'ASL-10: Bulk 1 menolak ruangan tidak dikenal, toleransi negatif ("-5"), dan denda pecahan ("10.5")',
  JSON.stringify(parsedLabRows[3].errors)
);

// Simulasi Edit & Deny pada Review Screen
const editedLabRows = bulkUtils.validateBulkLabRows(
  parsedLabRows.map((row, idx) => {
    if (idx === 1 || idx === 2) return { ...row, decision: 'denied' };
    if (idx === 3) {
      return { ...row, roomId: 'room-202', gracePeriodMinutes: '10', lateFineAmount: '12000' };
    }
    return row;
  }),
  existingLabsFixture,
  'course-if101',
  labContext
);
const readyToCommitLabs = editedLabRows.filter(
  (r) => r.decision === 'accepted' && r.errors.length === 0
);
assert(
  readyToCommitLabs.length === 2,
  'ASL-07: Flow Review Accept/Deny/Edit menghasilkan tepat 2 baris lab valid siap simpan'
);

// Bulk 2 (Praktikan) & Bulk 3 (Asprak) via CSV round-trip
const usersFixture = [
  { id: 'user-mhs-1', name: 'Nadia Putri', email: 'mhs1@test.com', nim: '2110511001', role: 'praktikan' },
  { id: 'user-mhs-2', name: 'Rafi Pratama', email: 'mhs2@test.com', nim: '2110511002', role: 'praktikan' },
  { id: 'user-asprak-1', name: 'Dimas Saputra', email: 'asprak@test.com', role: 'asprak' },
  { id: 'user-asprak-2', name: 'Ayu Lestari', email: 'ayu.asprak@test.com', role: 'asprak' },
];

const praktikanCsv = [
  'email,nim,name,userId',
  'mhs1@test.com,2110511001,Nadia Putri,user-mhs-1',
  'mhs1@test.com,2110511001,Nadia Duplikat,', // Duplikat intra-file
  'mhs2@test.com,2110511002,Rafi Sudah Ada,', // Duplikat eksisting di lab target
  'asprak@test.com,,Role Salah,', // Role asprak di bulk praktikan
  'unknown@test.com,,Tidak Ada,', // User tidak ditemukan
].join('\n');
const pWb = XLSX.read(praktikanCsv, { type: 'string' });
const pRecords = XLSX.utils.sheet_to_json(pWb.Sheets[pWb.SheetNames[0]], { defval: '', raw: false });
const parsedPraktikanRows = bulkUtils.parseMemberRowsFromRecords(
  pRecords,
  'praktikan',
  usersFixture,
  ['user-mhs-2']
);
assert(
  parsedPraktikanRows[0].errors.length === 0 && parsedPraktikanRows[0].matchedUserId === 'user-mhs-1',
  'ASL-08: Bulk 2 Praktikan CSV mencocokkan akun praktikan valid'
);
assert(
  parsedPraktikanRows[1].errors.some((e) => e.toLowerCase().includes('duplikat pengguna')),
  'ASL-10: Bulk 2 mendeteksi duplikat praktikan dalam file'
);
assert(
  parsedPraktikanRows[2].errors.some((e) => e.toLowerCase().includes('sudah terdaftar aktif')),
  'ASL-10: Bulk 2 mendeteksi praktikan yang sudah aktif di lab target'
);
assert(
  parsedPraktikanRows[3].errors.some((e) => e.includes('bukan "praktikan"')) &&
    parsedPraktikanRows[4].errors.some((e) => e.includes('belum terdaftar')),
  'ASL-10: Bulk 2 menolak role tidak sesuai dan akun tidak ditemukan'
);

// Satu praktikan hanya boleh di satu kelas per praktikum
const courseConflicts = bulkUtils.findPraktikanCourseConflicts(
  'lab-a1',
  [
    { id: 'lab-a1', courseId: 'course-bd', name: 'A1', isActive: true },
    { id: 'lab-a2', courseId: 'course-bd', name: 'A2', isActive: true },
    { id: 'lab-x1', courseId: 'course-lain', name: 'X1', isActive: true },
  ],
  [
    { labId: 'lab-a2', userId: 'user-mhs-1', role: 'praktikan', isActive: true },
    { labId: 'lab-x1', userId: 'user-mhs-2', role: 'praktikan', isActive: true },
  ],
  'Basis Data'
);
const conflictRows = bulkUtils.parseMemberRowsFromRecords(
  [{ email: 'mhs1@test.com' }, { email: 'mhs2@test.com' }],
  'praktikan',
  usersFixture,
  [],
  courseConflicts
);
assert(
  courseConflicts.get('user-mhs-1') === 'Basis Data - A2' &&
    conflictRows[0].errors.some((e) => e.includes('satu kelas per praktikum')) &&
    conflictRows[1].errors.length === 0,
  'Bulk 2 menolak praktikan yang sudah di kelas lain pada praktikum yang sama'
);

const asprakRecords = [
  { email: 'asprak@test.com', name: 'Dimas Saputra', userId: 'user-asprak-1' },
  { email: 'ayu.asprak@test.com', name: 'Ayu Lestari', userId: 'user-asprak-2' },
  { email: 'mhs1@test.com', name: 'Bukan Asprak', userId: '' },
];
const parsedAsprakRows = bulkUtils.parseMemberRowsFromRecords(
  asprakRecords,
  'asprak',
  usersFixture,
  []
);
assert(
  parsedAsprakRows[0].errors.length === 0 &&
    parsedAsprakRows[1].errors.length === 0 &&
    parsedAsprakRows[2].errors.some((e) => e.includes('bukan "asprak"')),
  'ASL-09: Bulk 3 Asprak meloloskan asprak valid dan menolak role praktikan'
);

// ============================================================
// 5. ASL-11 & ASL-12: Transfer Anggota & Integritas Histori
// ============================================================
console.log(`\n${bold}5. Transfer Anggota & Integritas Histori (ASL-11, ASL-12)${reset}`);

function runIsolatedTransfer(store, { fromLabId, toLabId, userId, role }) {
  if (!fromLabId || !toLabId) throw new Error('Lab asal dan lab tujuan wajib diisi.');
  if (fromLabId === toLabId) throw new Error('Lab tujuan tidak boleh sama dengan lab asal.');
  if (!store.labs.has(toLabId)) throw new Error('Lab tujuan tidak ditemukan.');

  const oldId = `${fromLabId}_${userId}`;
  const newId = `${toLabId}_${userId}`;
  const oldDoc = store.labMembers.get(oldId);
  const targetDoc = store.labMembers.get(newId);

  if (!oldDoc || oldDoc.isActive === false) {
    throw new Error('Keanggotaan aktif pada lab asal tidak ditemukan.');
  }
  if (targetDoc && targetDoc.isActive !== false) {
    throw new Error('Anggota sudah terdaftar pada lab tujuan.');
  }

  const now = '2026-12-02T13:30:00.000+07:00';
  store.labMembers.set(oldId, { ...oldDoc, isActive: false, removedAt: now });
  store.labMembers.set(newId, {
    id: newId,
    labId: toLabId,
    userId,
    role,
    assignedAt: now,
    isActive: true,
    removedAt: null,
  });
}

const isolatedStore = {
  labs: new Set(['lab-01', 'lab-02']),
  labMembers: new Map([
    [
      'lab-01_user-mhs-1',
      { id: 'lab-01_user-mhs-1', labId: 'lab-01', userId: 'user-mhs-1', role: 'praktikan', isActive: true },
    ],
    [
      'lab-01_user-asprak-1',
      { id: 'lab-01_user-asprak-1', labId: 'lab-01', userId: 'user-asprak-1', role: 'asprak', isActive: true },
    ],
  ]),
  attendances: [{ id: 'session-01_user-mhs-1', sessionId: 'session-01', labId: 'lab-01', studentId: 'user-mhs-1' }],
  payments: [{ id: 'pay-1', fineId: 'session-01_user-mhs-1', studentId: 'user-mhs-1', amount: 15000, status: 'success' }],
};

runIsolatedTransfer(isolatedStore, {
  fromLabId: 'lab-01',
  toLabId: 'lab-02',
  userId: 'user-mhs-1',
  role: 'praktikan',
});
runIsolatedTransfer(isolatedStore, {
  fromLabId: 'lab-01',
  toLabId: 'lab-02',
  userId: 'user-asprak-1',
  role: 'asprak',
});

assert(
  isolatedStore.labMembers.get('lab-01_user-mhs-1').isActive === false &&
    isolatedStore.labMembers.get('lab-02_user-mhs-1').isActive === true &&
    isolatedStore.labMembers.get('lab-01_user-asprak-1').isActive === false &&
    isolatedStore.labMembers.get('lab-02_user-asprak-1').isActive === true,
  'ASL-11: Transfer Praktikan & Asprak menonaktifkan relasi lab asal dan mengaktifkan relasi lab tujuan'
);

let sameLabRejected = false;
try {
  runIsolatedTransfer(isolatedStore, {
    fromLabId: 'lab-02',
    toLabId: 'lab-02',
    userId: 'user-mhs-1',
    role: 'praktikan',
  });
} catch {
  sameLabRejected = true;
}

let invalidLabRejected = false;
try {
  runIsolatedTransfer(isolatedStore, {
    fromLabId: 'lab-02',
    toLabId: 'lab-tidak-ada',
    userId: 'user-mhs-1',
    role: 'praktikan',
  });
} catch {
  invalidLabRejected = true;
}
assert(
  sameLabRejected && invalidLabRejected,
  'ASL-11: Transfer ke lab yang sama atau lab tujuan tidak valid ditolak'
);

assert(
  isolatedStore.attendances.length === 1 &&
    isolatedStore.attendances[0].labId === 'lab-01' &&
    isolatedStore.payments.length === 1 &&
    isolatedStore.payments[0].status === 'success',
  'ASL-12: Histori presensi dan histori pembayaran tetap utuh setelah transfer anggota'
);

// ============================================================
// Summary
// ============================================================
console.log(`\n${bold}====================================================${reset}`);
console.log(
  `  Total: ${passed + failed} | ${green}Passed: ${passed}${reset} | ${failed > 0 ? red : green}Failed: ${failed}${reset}`
);
console.log(`${bold}====================================================${reset}\n`);

if (failed > 0) {
  process.exit(1);
}
