# Kontrak Helper Filter Dashboard & Bulk Import Aslab (Handover ke Akbar)

Dokumen ini mendefinisikan kontrak input, output, dan contoh pemanggilan helper bisnis modul **Aslab** agar **Akbar** dapat langsung memasang komponen UI filter chip pada `src/app/(aslab)/index.tsx` dan `src/app/(aslab)/keuangan.tsx` tanpa mengubah logika periode.

---

## 1. Aturan Periode & Zona Waktu

- **Zona waktu tetap:** `Asia/Jakarta` (WIB / `UTC+7`), deterministik tanpa bergantung pada timezone perangkat/OS.
- **Tipe filter:** `DashboardRange = 'today' | 'week' | 'month'` (dari `src/features/aslab/types.ts`).
- **Definisi rentang:**
  - `'today'` (**Hari ini**): `00:00:00.000+07:00` s/d `23:59:59.999+07:00`.
  - `'week'` (**Minggu ini**): Minggu kalender **Senin `00:00:00.000+07:00` s/d Minggu `23:59:59.999+07:00`** (bukan rolling 7 hari).
  - `'month'` (**Bulan ini**): Tanggal 1 `00:00:00.000+07:00` s/d hari terakhir bulan `23:59:59.999+07:00`.

---

## 2. Pemilihan Timestamp per Metrik (Tanpa Mengubah Schema Firestore)

| Entitas / Metrik | Timestamp yang Digunakan | Catatan |
|---|---|---|
| **Sesi (`sessions`)** | `startAt` → `schedule.date` (+ `schedule.startTime` WIB) → `openedAt` → `createdAt` | Mendukung `SprintSessionDoc` dan `SessionWithDetails` |
| **Presensi (`attendances` / `attendance`)** | `checkedInAt ?? recordedAt` | Mendukung Sprint 4 & legacy |
| **Daftar Denda (`filterFinesByRange`)** | Status `paid`/`LUNAS`: `paidAt ?? createdAt`; selain `paid`: `createdAt` | Diurutkan terbaru di atas |
| **Keuangan — `issued` (Denda diterbitkan)** | `createdAt` | Semua status |
| **Keuangan — `paid` (Pemasukan)** | `paidAt ?? createdAt` | Hanya status `paid` / `LUNAS` |
| **Keuangan — `unpaid` (Outstanding/Piutang)** | `createdAt` | Status `unpaid` / `pending` / `BELUM_DIBAYAR` / `MENUNGGU` |
| **Keuangan — `waived` (Dibebaskan)** | `createdAt` | Status `waived` / `DIBEBASKAN` |

---

## 3. Daftar Helper di `src/features/aslab/aslab-dashboard-helpers.ts`

```ts
import {
  DASHBOARD_RANGE_OPTIONS,
  filterFinesByRange,
  filterSessionsByRange,
  getDashboardDateRangeBounds,
  summarizeAslabDashboardByRange,
  summarizeFinesByRange,
  validateAslabLabConfig,
} from '@/features/aslab/aslab-dashboard-helpers';
import type { DashboardRange } from '@/features/aslab/types';
```

### A. Untuk `src/app/(aslab)/index.tsx` (Beranda Aslab)

```tsx
const [range, setRange] = useState<DashboardRange>('today');

const periodMetrics = useMemo(
  () =>
    summarizeAslabDashboardByRange(
      { sessions: allSessions, fines, attendances: attendance },
      range,
      new Date(now)
    ),
  [allSessions, fines, attendance, range, now]
);

// Chip filter: render DASHBOARD_RANGE_OPTIONS ({ key, label })
// Output tersedia:
// - periodMetrics.sessions (daftar sesi pada rentang terpilih)
// - periodMetrics.totalSessionsCount / openSessionsCount / scheduledSessionsCount / closedSessionsCount
// - periodMetrics.attendanceCount
// - periodMetrics.finance.{ issued, paid, unpaid, waived, issuedCount, paidCount, unpaidCount, waivedCount, count }
```

### B. Untuk `src/app/(aslab)/keuangan.tsx` (Keuangan Denda)

```tsx
const [range, setRange] = useState<DashboardRange>('month');

const rangedFines = useMemo(
  () => filterFinesByRange(fines, range),
  [fines, range]
);

const summary = useMemo(
  () => summarizeFinesByRange(fines, range),
  [fines, range]
);

// Output summary:
// {
//   issued: number,      // Total denda diterbitkan (createdAt)
//   issuedCount: number,
//   paid: number,        // Total pemasukan (paidAt ?? createdAt)
//   paidCount: number,
//   unpaid: number,      // Outstanding / piutang (createdAt)
//   unpaidCount: number,
//   waived: number,      // Dibebaskan (createdAt)
//   waivedCount: number,
//   count: number,       // Jumlah item pada rangedFines
//   range: DashboardRange,
//   bounds: { start, end, startIsoWib, endIsoWib, timeZone: 'Asia/Jakarta' }
// }
```

---

## 4. Helper Validasi & Deteksi Duplikasi Bulk Import (`src/features/aslab/bulk-import-utils.ts`)

Seluruh fungsi eksisting tetap 100% backward-compatible. Untuk mengaktifkan deteksi duplikasi terhadap data Firestore eksisting pada halaman Bulk Insert:

```ts
// Bulk 1 (Lab per Mata Kuliah)
const labRows = parseLabRowsFromRecords(records, labs, targetCourseId);
// Saat inline edit pada Review Screen:
const updatedLabRows = validateBulkLabRows(nextRows, labs, targetCourseId);

// Bulk 2 & Bulk 3 (Praktikan / Asprak ke Lab)
const existingUserIds = labMembers
  .filter((m) => m.labId === targetLabId && m.isActive !== false)
  .map((m) => m.userId);
const memberRows = parseMemberRowsFromRecords(records, expectedRole, users, existingUserIds);
// Saat inline edit pada Review Screen:
const updatedMemberRows = validateBulkMemberRows(nextRows, expectedRole, users, existingUserIds);
```

---

## 5. Kebutuhan Komponen UI untuk Akbar
1. Pasang filter chip **`DASHBOARD_RANGE_OPTIONS`** (`Hari ini`, `Minggu ini`, `Bulan ini`) pada `src/app/(aslab)/index.tsx` dan `src/app/(aslab)/keuangan.tsx`.
2. Tampilkan selected state sesuai tema LABORA (`#64102A` / `#661633`), loading state, serta empty state bila `periodMetrics.sessions.length === 0` atau `rangedFines.length === 0`.
3. Opsional: oper `labs` & `existingUserIds` ke `parseLabRowsFromRecords` / `parseMemberRowsFromRecords` dan `validateBulkLabRows` / `validateBulkMemberRows` di `bulk.tsx` & `BulkImportReviewModal.tsx` agar warning duplikasi tampil langsung di UI Review Screen.
