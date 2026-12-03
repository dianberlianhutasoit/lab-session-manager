/* global __dirname */

/**
 * Pembuat file XLSX uji untuk ketiga Bulk Insert (Kelas, Praktikan, Asprak).
 *
 * Header kolom diambil langsung dari template produksi (getTemplateSpec di
 * src/features/aslab/bulk-import-utils.ts), jadi file selalu cocok dengan parser aplikasi.
 * Setiap file berisi baris valid + baris salah input yang disengaja untuk menguji
 * status "Tidak Valid", tombol Edit Baris Ini, dan Hapus Baris. Sheet kedua ("Skenario")
 * menjelaskan hasil yang diharapkan per baris (parser hanya membaca sheet pertama).
 *
 * Skrip ini hanya menulis file lokal; tidak menyentuh Firebase.
 *
 * Pemakaian:
 *   1. Isi DATA_UJI di bawah dengan data yang benar-benar ada di Firestore
 *      (ruangan aktif, kelas yang sudah ada, akun praktikan/asprak terdaftar).
 *   2. node scripts/generate-bulk-test-xlsx.js [folder-output]
 *      Default output: test-data/bulk-import/
 */

const fs = require('fs');
const Module = require('module');
const path = require('path');
const ts = require('typescript');
const XLSX = require('xlsx');

const ROOT_DIR = path.resolve(__dirname, '..');
const SRC_DIR = path.join(ROOT_DIR, 'src');
const OUTPUT_DIR = path.resolve(process.argv[2] || path.join(ROOT_DIR, 'test-data', 'bulk-import'));

// ============================================================
// DATA UJI — GANTI dengan data asli di Firestore sebelum dipakai
// (nilai bawaan mengikuti seed uji proyek: src/features/presensi/seed-sprint4.ts)
// ============================================================
const DATA_UJI = {
  kelas: {
    /** Ruangan aktif #1: isi roomId persis dari master ruangan (rooms/{roomId}) */
    room1: { id: 'room-lab-a', name: 'Laboratorium A', building: 'Gedung Laboratorium' },
    /** Ruangan aktif #2: dicocokkan lewat nama + gedung (tanpa roomId) */
    room2: { name: 'Laboratorium B', building: 'Gedung Laboratorium' },
    /** Nama kelas yang SUDAH ADA (aktif) di praktikum target, untuk uji bentrok */
    existingClassName: 'A1',
    /** Nama-nama kelas baru yang belum ada di praktikum target */
    newClassNames: ['C1', 'C2', 'C3', 'C4'],
    gracePeriodMinutes: 15,
    lateFineAmount: 10000,
  },
  praktikan: {
    /** Praktikan terdaftar yang BELUM punya kelas di praktikum target */
    valid1: { email: 'mhs1@test.com', nim: '2110511001', name: 'Mahasiswa Uji Satu' },
    valid2: { email: 'mhs2@test.com', nim: '2110511002', name: 'Mahasiswa Uji Dua' },
    /** Praktikan terdaftar yang SUDAH aktif di kelas lain pada praktikum yang sama */
    sudahDiKelasLain: { email: 'mhs3@test.com', nim: '2110511003', name: 'Mahasiswa Uji Tiga' },
    /** Akun asprak (role salah untuk import praktikan) */
    akunAsprak: { email: 'asprak@test.com', name: 'Asprak Dasar Pemrograman' },
  },
  asprak: {
    /** Asprak terdaftar yang belum menjadi asprak di kelas target */
    valid1: { email: 'asprak@test.com', name: 'Asprak Dasar Pemrograman' },
    valid2: { email: 'asprak2@test.com', name: 'Asprak Kedua' },
    /** Akun praktikan (role salah untuk import asprak) */
    akunPraktikan: { email: 'mhs1@test.com', name: 'Mahasiswa Uji Satu' },
  },
  /** Email yang dipastikan TIDAK terdaftar */
  emailTidakTerdaftar: 'belum.terdaftar@contoh.com',
};

// ============================================================
// Loader TypeScript minimal (sama seperti scripts/verify-aslab.js)
// ============================================================
const MOCK_MODULES = {
  'react-native': { Platform: { OS: 'android' } },
  'expo-file-system': { File: class MockFile {}, Paths: { cache: '/tmp' } },
};
const tsModuleCache = new Map();

function resolveTsFile(basePath) {
  const candidates = [basePath, `${basePath}.ts`, `${basePath}.tsx`, path.join(basePath, 'index.ts')];
  return candidates.find((c) => fs.existsSync(c) && fs.statSync(c).isFile()) ?? null;
}

function loadTsModule(filePath) {
  const absPath = path.resolve(filePath);
  if (tsModuleCache.has(absPath)) return tsModuleCache.get(absPath).exports;
  const transpiled = ts.transpileModule(fs.readFileSync(absPath, 'utf8'), {
    fileName: absPath,
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true },
  }).outputText;
  const mod = new Module(absPath, module);
  mod.filename = absPath;
  mod.paths = Module._nodeModulePaths(path.dirname(absPath));
  tsModuleCache.set(absPath, mod);
  const customRequire = (request) => {
    if (Object.prototype.hasOwnProperty.call(MOCK_MODULES, request)) return MOCK_MODULES[request];
    const base = request.startsWith('@/')
      ? path.join(SRC_DIR, request.slice(2))
      : request.startsWith('.')
        ? path.resolve(path.dirname(absPath), request)
        : null;
    const target = base ? resolveTsFile(base) : null;
    return target ? loadTsModule(target) : require(request);
  };
  new Function('exports', 'require', 'module', '__filename', '__dirname', transpiled)(
    mod.exports, customRequire, mod, absPath, path.dirname(absPath)
  );
  return mod.exports;
}

const { getTemplateSpec } = loadTsModule(path.join(SRC_DIR, 'features/aslab/bulk-import-utils.ts'));

// ============================================================
// Skenario per jenis bulk: [baris data sesuai header, hasil diharapkan, cara uji]
// ============================================================
function rowFor(headers, values) {
  return headers.map((h) => values[h] ?? '');
}

function buildScenarios() {
  const k = DATA_UJI.kelas;
  const p = DATA_UJI.praktikan;
  const a = DATA_UJI.asprak;
  const [c1, c2, c3, c4] = k.newClassNames;
  const cfg = { gracePeriodMinutes: k.gracePeriodMinutes, lateFineAmount: k.lateFineAmount };

  return {
    labs: [
      [{ name: c1, roomId: k.room1.id, ...cfg }, 'Valid', 'Ruangan dicocokkan lewat roomId.'],
      [{ name: c2, roomName: k.room2.name, building: k.room2.building, ...cfg }, 'Valid', 'Ruangan dicocokkan lewat nama + gedung.'],
      [{ name: c1, roomId: k.room1.id, ...cfg }, 'Tidak Valid: duplikat dalam file', 'Pilih baris → Hapus Baris.'],
      [{ name: k.existingClassName, roomId: k.room1.id, ...cfg }, 'Tidak Valid: kelas sudah ada', `Edit Baris Ini → ganti nama menjadi ${c3}.`],
      [{ name: c4, roomName: 'Ruang Fiktif 999', building: 'Gedung Fiktif', ...cfg }, 'Tidak Valid: ruangan tidak ditemukan', 'Edit Baris Ini → pilih Ruangan dari master.'],
      [{ name: 'C5', roomId: k.room1.id, gracePeriodMinutes: '-5', lateFineAmount: '10.5' }, 'Tidak Valid: toleransi & denda salah', 'Edit Baris Ini → toleransi 15, denda 10000.'],
      [{ name: '', roomId: k.room1.id, ...cfg }, 'Tidak Valid: nama kelas kosong', 'Edit (isi nama) atau Hapus Baris.'],
    ],
    praktikan: [
      [{ email: p.valid1.email, nim: p.valid1.nim, name: p.valid1.name }, 'Valid', 'Cocok lewat email.'],
      [{ nim: p.valid2.nim, name: p.valid2.name }, 'Valid', 'Cocok lewat NIM saja.'],
      [{ email: p.valid1.email, nim: p.valid1.nim, name: `${p.valid1.name} (dobel)` }, 'Tidak Valid: duplikat dalam file', 'Pilih baris → Hapus Baris.'],
      [{ email: p.akunAsprak.email, name: p.akunAsprak.name }, 'Tidak Valid: role bukan praktikan', 'Hapus Baris.'],
      [{ email: DATA_UJI.emailTidakTerdaftar, name: 'Akun Belum Ada' }, 'Tidak Valid: akun belum terdaftar', 'Hapus Baris (bulk tidak membuat akun).'],
      [{ email: p.sudahDiKelasLain.email, nim: p.sudahDiKelasLain.nim, name: p.sudahDiKelasLain.name }, 'Tidak Valid: sudah di kelas lain (praktikum sama)', 'Hapus Baris; pindahkan lewat Pindah Kelas bila perlu.'],
      [{ email: p.valid2.email.replace('@', '.typo@'), name: `${p.valid2.name} (typo)` }, 'Tidak Valid: email salah ketik', `Edit Baris Ini → email ${p.valid2.email} (lalu menjadi duplikat Baris #3 → Hapus salah satu).`],
    ],
    asprak: [
      [{ email: a.valid1.email, name: a.valid1.name }, 'Valid', 'Cocok lewat email.'],
      [{ email: a.valid2.email, name: a.valid2.name }, 'Valid', 'Cocok lewat email.'],
      [{ email: a.valid1.email, name: `${a.valid1.name} (dobel)` }, 'Tidak Valid: duplikat dalam file', 'Pilih baris → Hapus Baris.'],
      [{ email: a.akunPraktikan.email, name: a.akunPraktikan.name }, 'Tidak Valid: role bukan asprak', 'Hapus Baris.'],
      [{ email: DATA_UJI.emailTidakTerdaftar, name: 'Akun Belum Ada' }, 'Tidak Valid: akun belum terdaftar', 'Hapus Baris.'],
      [{ email: a.valid2.email.replace('@', '.typo@'), name: `${a.valid2.name} (typo)` }, 'Tidak Valid: email salah ketik', `Edit Baris Ini → email ${a.valid2.email} (lalu menjadi duplikat Baris #3 → Hapus salah satu).`],
    ],
  };
}

const FILE_NAMES = {
  labs: 'uji_bulk_kelas.xlsx',
  praktikan: 'uji_bulk_praktikan.xlsx',
  asprak: 'uji_bulk_asprak.xlsx',
};

function main() {
  fs.mkdirSync(OUTPUT_DIR, { recursive: true });
  const scenarios = buildScenarios();

  for (const type of ['labs', 'praktikan', 'asprak']) {
    const spec = getTemplateSpec(type);
    const rows = scenarios[type];
    const wb = XLSX.utils.book_new();

    const dataSheet = XLSX.utils.aoa_to_sheet([spec.headers, ...rows.map(([values]) => rowFor(spec.headers, values))]);
    dataSheet['!cols'] = spec.headers.map(() => ({ wch: 26 }));
    XLSX.utils.book_append_sheet(wb, dataSheet, spec.sheetName);

    // Nomor baris mengikuti tampilan editor aplikasi ("Baris #2" = baris data pertama)
    const scenarioSheet = XLSX.utils.aoa_to_sheet([
      ['Baris (editor)', 'No. tabel', 'Hasil diharapkan', 'Cara uji'],
      ...rows.map(([, expected, howTo], index) => [`#${index + 2}`, index + 1, expected, howTo]),
    ]);
    scenarioSheet['!cols'] = [{ wch: 14 }, { wch: 10 }, { wch: 44 }, { wch: 70 }];
    XLSX.utils.book_append_sheet(wb, scenarioSheet, 'Skenario');

    const outPath = path.join(OUTPUT_DIR, FILE_NAMES[type]);
    XLSX.writeFile(wb, outPath);
    const validCount = rows.filter(([, expected]) => expected === 'Valid').length;
    console.log(`✔ ${path.relative(ROOT_DIR, outPath)} — ${rows.length} baris (${validCount} valid, ${rows.length - validCount} salah input)`);
  }
}

main();
