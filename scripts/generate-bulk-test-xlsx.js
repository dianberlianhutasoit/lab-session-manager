/* global __dirname */

const fs = require('fs');
const Module = require('module');
const path = require('path');
const ts = require('typescript');
const XLSX = require('xlsx');

const ROOT_DIR = path.resolve(__dirname, '..');
const SRC_DIR = path.join(ROOT_DIR, 'src');
const OUTPUT_DIR = path.resolve(process.argv[2] || path.join(ROOT_DIR, 'test-data', 'bulk-import'));

const DATA_UJI = {
  kelas: {
    room1: { id: 'room-lab-a', name: 'Laboratorium A', building: 'Gedung Laboratorium' },
    room2: { name: 'Laboratorium B', building: 'Gedung Laboratorium' },
    newClassNames: ['C1', 'C2', 'C3', 'C4'],
    gracePeriodMinutes: 15,
    lateFineAmount: 10000,
  },
  praktikan: {
    valid: [
      { email: 'mhs1@test.com', nim: '2110511001', name: 'Mahasiswa Uji Satu' },
      { email: 'mhs2@test.com', nim: '2110511002', name: 'Mahasiswa Uji Dua' },
      { email: 'mhs3@test.com', nim: '2110511003', name: 'Mahasiswa Uji Tiga' },
    ],
    untukEdit: { email: 'mhs4@test.com', name: 'Mahasiswa Uji Empat' },
  },
  asprak: {
    valid: [
      { email: 'asprak@test.com', name: 'Asprak Dasar Pemrograman' },
      { email: 'asprak2@test.com', name: 'Asprak Kedua' },
      { email: 'asprak3@test.com', name: 'Asprak Ketiga' },
    ],
    untukEdit: { email: 'asprak4@test.com', name: 'Asprak Keempat' },
  },
};

const MOCK_MODULES = {
  'react-native': { Platform: { OS: 'android' } },
  'expo-file-system': { File: class MockFile {}, Paths: { cache: '/tmp' } },
};
const tsModuleCache = new Map();

// Cari file TypeScript
function resolveTsFile(basePath) {
  const candidates = [basePath, `${basePath}.ts`, `${basePath}.tsx`, path.join(basePath, 'index.ts')];
  return candidates.find((c) => fs.existsSync(c) && fs.statSync(c).isFile()) ?? null;
}

// Muat modul TypeScript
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
  // Muat dependensi modul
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

// Susun baris data
function rowFor(headers, values) {
  return headers.map((h) => values[h] ?? '');
}

// Susun skenario uji
function buildScenarios() {
  const k = DATA_UJI.kelas;
  const p = DATA_UJI.praktikan;
  const a = DATA_UJI.asprak;
  const [c1, c2, c3, c4] = k.newClassNames;
  const cfg = { gracePeriodMinutes: k.gracePeriodMinutes, lateFineAmount: k.lateFineAmount };

  const [p1, p2, p3] = p.valid;
  const [a1, a2, a3] = a.valid;
  const cukupLihat = 'Tidak perlu diedit; ketuk baris untuk melihat datanya.';
  // Buat email salah
  const typo = (email) => email.replace('@', '.typo@');

  return {
    labs: [
      [{ name: c1, roomId: k.room1.id, ...cfg }, 'Valid', `${cukupLihat} Ruangan dicocokkan lewat roomId.`],
      [{ name: c2, roomName: k.room2.name, building: k.room2.building, ...cfg }, 'Valid', `${cukupLihat} Ruangan dicocokkan lewat nama + gedung.`],
      [{ name: c3, roomId: k.room1.id, ...cfg }, 'Valid', cukupLihat],
      [{ name: c4, roomName: 'Ruang Fiktif 999', building: 'Gedung Fiktif', ...cfg }, 'Tidak Valid: ruangan tidak ditemukan', 'Edit Baris Ini → pilih Ruangan dari master → Selesai Edit.'],
      [{ name: c1, roomId: k.room1.id, ...cfg }, 'Tidak Valid: duplikat dalam file (sama dengan Baris #2)', 'Pilih baris → Hapus Baris.'],
    ],
    praktikan: [
      [{ email: p1.email, nim: p1.nim, name: p1.name }, 'Valid', `${cukupLihat} Cocok lewat email.`],
      [{ nim: p2.nim, name: p2.name }, 'Valid', `${cukupLihat} Cocok lewat NIM saja.`],
      [{ email: p3.email, nim: p3.nim, name: p3.name }, 'Valid', cukupLihat],
      [{ email: typo(p.untukEdit.email), name: p.untukEdit.name }, 'Tidak Valid: email salah ketik (akun tidak ditemukan)', `Edit Baris Ini → ubah email menjadi ${p.untukEdit.email} → Selesai Edit.`],
      [{ email: p1.email, nim: p1.nim, name: `${p1.name} (dobel)` }, 'Tidak Valid: duplikat dalam file (sama dengan Baris #2)', 'Pilih baris → Hapus Baris.'],
    ],
    asprak: [
      [{ email: a1.email, name: a1.name }, 'Valid', cukupLihat],
      [{ email: a2.email, name: a2.name }, 'Valid', cukupLihat],
      [{ email: a3.email, name: a3.name }, 'Valid', cukupLihat],
      [{ email: typo(a.untukEdit.email), name: a.untukEdit.name }, 'Tidak Valid: email salah ketik (akun tidak ditemukan)', `Edit Baris Ini → ubah email menjadi ${a.untukEdit.email} → Selesai Edit.`],
      [{ email: a1.email, name: `${a1.name} (dobel)` }, 'Tidak Valid: duplikat dalam file (sama dengan Baris #2)', 'Pilih baris → Hapus Baris.'],
    ],
  };
}

const FILE_NAMES = {
  labs: 'uji_bulk_kelas.xlsx',
  praktikan: 'uji_bulk_praktikan.xlsx',
  asprak: 'uji_bulk_asprak.xlsx',
};

// Jalankan pembuat file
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
