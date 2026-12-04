# Audit Data Role Praktikan (v1)

Tanggal audit: 4 Desember 2026. Cabang: `fix/backend-qa`.

Tujuan: memastikan setiap informasi di halaman praktikan diambil dari sumber database yang benar (skema [database-schema-v2.md](database-schema-v2.md)) dan ditampilkan secara konsisten dengan role asprak.

Dokumen ini hanya berisi temuan dan rencana. Belum ada kode yang diubah.

## 1. Cakupan

Halaman yang dibuka akun praktikan:

| Halaman | File |
|---|---|
| Beranda | [praktikan/index.tsx](../src/app/(main)/praktikan/index.tsx) |
| Jadwal | [praktikan/jadwal.tsx](../src/app/(main)/praktikan/jadwal.tsx) |
| Detail sesi | [praktikan/[id].tsx](../src/app/(main)/praktikan/[id].tsx) (bagian "Tampilan khusus praktikan") |
| Presensi | [praktikan/presensi.tsx](../src/app/(main)/praktikan/presensi.tsx) |
| Ajukan izin | [praktikan/izin.tsx](../src/app/(main)/praktikan/izin.tsx) |
| Riwayat | [praktikan/riwayat.tsx](../src/app/(main)/praktikan/riwayat.tsx) |
| Tagihan | [praktikan/tagihan.tsx](../src/app/(main)/praktikan/tagihan.tsx) |
| Status pembayaran | [praktikan/status-pembayaran.tsx](../src/app/(main)/praktikan/status-pembayaran.tsx) |
| Notifikasi | [praktikan/notifikasi.tsx](../src/app/(main)/praktikan/notifikasi.tsx) |
| Profil | [praktikan/profil.tsx](../src/app/(main)/praktikan/profil.tsx) |
| Maps | [maps.tsx](../src/app/(main)/maps.tsx) (dipakai bersama asprak) |
| Tombol QR tab bar | [app-tabs.tsx](../src/components/app-tabs.tsx) |

Tidak dicakup karena halaman asprak, walaupun filenya ada di folder `praktikan/`: `monitoring.tsx`, `detail-izin.tsx`, dan tampilan asprak di `[id].tsx`. Catatan singkatnya ada di bagian 7.

## 2. Akar masalah

Hampir semua data salah di halaman praktikan berasal dari enam sebab berikut. Memperbaikinya di satu tempat akan membereskan banyak halaman sekaligus.

### R1. Arti field `Schedule` tidak sesuai namanya

`Schedule` adalah objek tampilan yang dibentuk `sessionScheduleView` ([canonical-session.ts](../src/features/asprak/services/canonical-session.ts)) dari `sessions` + `courses` + `labs` + `rooms`.

| Field `Schedule` | Isi sebenarnya | Contoh | Boleh dipakai sebagai |
|---|---|---|---|
| `title` | `session.title` atau nama kelas. Aslab mengisi `title` dengan "Pertemuan N" | "Pertemuan 1" | **Bukan** nama praktikum |
| `topic` | `session.title` | "Pertemuan 1" | Topik, hanya bila beda dari "Pertemuan N" |
| `room` | nama kelas (`labs.name`) | "A1" | **Bukan** lokasi |
| `courseName` | `courses.name` | "Sistem Operasi" | Nama praktikum |
| `className` | `labs.name` | "A1" | Nama kelas |
| `roomName` | `rooms.name` dari `session.roomId` | "Lab B" | Nama ruangan |
| `building` | `rooms.building` | "Gedung E FSM Undip" | Gedung |
| `sessionNumber` | `sessions.sessionNumber` | 1 | Nomor pertemuan |
| `date`, `startTime`, `endTime` | dari `startAt`/`endAt` (WIB) | "2026-12-08", "09:00" | Tanggal & jam |

Halaman yang memakai `schedule.title` sebagai nama praktikum menampilkan "Pertemuan 1". Halaman yang memakai `schedule.room` sebagai lokasi menampilkan "A1". Inilah penyebab kartu "Sesi berlangsung" praktikan salah, sementara kartu asprak ([(main)/index.tsx](../src/app/(main)/index.tsx)) sudah benar karena memakai `courseName`, `className`, `roomName`, dan `building`.

### R2. Status denda ditulis huruf kecil, beberapa halaman membandingkan dengan huruf besar

Skema dan server memakai `unpaid`, `pending`, `paid`, `waived`. Beberapa halaman masih membandingkan dengan `BELUM_DIBAYAR`, `MENUNGGU`, dan `LUNAS`, jadi kondisinya tidak pernah terpenuhi.

### R3. Halaman memakai field denda yang tidak ada di database

Dokumen `fines` hanya berisi `sessionId`, `labId`, `studentId`, `amount`, `reason`, `status`, `activePaymentId`, `createdAt`, `paidAt`, `waivedAt`, dan `updatedAt`. Field berikut tidak pernah ada, sehingga nilainya kosong atau `undefined`:

- `title`
- `courseName`
- `sessionFull`
- `tolerance`
- `checkInTime`
- `paymentDate`
- `userId`

### R4. Adaptor `attendance` membuang presensi tanpa check-in

`attendance` di [session-context.tsx:212](../src/context/session-context.tsx#L212) hanya memuat dokumen yang punya `checkedInAt`. Akibatnya status berikut tidak terlihat di halaman yang memakai `attendance`:

- `ABSENT` (tidak hadir);
- `EXCUSED` tanpa check-in (izin disetujui sebelum hadir).

Data lengkapnya sebenarnya tersedia di `attendances`.

### R5. Tanggal dibentuk dengan `toISOString()` (UTC)

`toISOString()` mengubah waktu lokal WIB ke UTC. Dampaknya:

- Tanggal lokal pukul 00:00 WIB menjadi tanggal sebelumnya. Akibatnya kalender bergeser satu hari.
- Sebelum pukul 07:00 WIB, "hari ini" terbaca sebagai kemarin.

### R6. Praktikan tidak bisa membaca koleksi `users`

Rules `users` hanya mengizinkan pemilik dokumen dan staf, dan context tidak berlangganan `users` untuk praktikan. Semua tampilan nama asprak di sisi praktikan akan selalu kosong.

## 3. Kontrak tampilan (acuan perbaikan)

Semua halaman praktikan, dan sebaiknya juga asprak, memakai aturan berikut.

| Informasi | Sumber | Format |
|---|---|---|
| Judul kelas | `formatClassTitle(courseName, className)` ([class-title.ts](../src/utils/class-title.ts)) | "Sistem Operasi A1" |
| Nama praktikum saja | `schedule.courseName` | "Sistem Operasi" |
| Label kelas saja | `schedule.className` | "Kelas A1" |
| Pertemuan | `schedule.sessionNumber` | "Pertemuan 1" |
| Topik | `schedule.topic`, hanya bila berbeda dari "Pertemuan N" | "Proses dan Thread" |
| Lokasi | `rooms[session.roomId]`: `name` dan `building`, cadangan `schedule.roomName`/`building` | "Lab B · Gedung E FSM Undip" |
| Tanggal & jam | `schedule.date`, `startTime`, `endTime` (sudah WIB) | "Sen, 8 Des 2026 · 09:00 – 11:00" |
| Status sesi | `session.status` | SCHEDULED "Terjadwal", OPEN "Berlangsung", CLOSED "Selesai" |
| Status kehadiran | `attendances/{sessionId}_{uid}` | PRESENT + `isLate` → "Hadir"/"Terlambat N menit", EXCUSED → "Izin", ABSENT → "Tidak hadir", tidak ada dokumen → "Belum presensi" |
| Batas tepat waktu | `startTime + session.snapshot.gracePeriodMinutes` | "09:15" |
| Denda | `fines/{sessionId}_{uid}`: `amount`, `status` (huruf kecil) | unpaid "Belum dibayar", pending "Menunggu", paid "Lunas", waived "Dibebaskan" |
| Nilai tidak tersedia | — | "-" atau sembunyikan baris; **tanpa** angka atau teks contoh |

Rencananya kontrak ini dijadikan satu modul helper bersama, misalnya `src/features/praktikan/session-display.ts`. Dengan begitu tiap halaman tidak menulis ulang logikanya.

## 4. Temuan per halaman

Tingkat: **T** = tinggi (data salah atau menyesatkan), **S** = sedang (kurang lengkap atau tidak konsisten), **R** = rendah (kosmetik atau teks contoh).

### 4.1 Beranda ([praktikan/index.tsx](../src/app/(main)/praktikan/index.tsx))

| # | Lokasi | Masalah | Tingkat | Perbaikan |
|---|---|---|---|---|
| B1 | Kartu sesi berlangsung, judul (baris 503) | `schedule.title` menampilkan "Pertemuan 1", bukan nama praktikum (R1) | T | `courseName` seperti kartu asprak, kelas di baris kedua |
| B2 | Kartu sesi berlangsung, lokasi (baris 512) | `schedule.room` menampilkan nama kelas "A1" (R1) | T | `roomName · building` |
| B3 | Banner denda (baris 312–319) | Filter `BELUM_DIBAYAR`/`MENUNGGU` tidak pernah cocok, jadi banner denda tidak pernah muncul (R2) | T | `unpaid`/`pending` |
| B4 | Ringkasan presensi | Persentase kehadiran tidak menghitung `ABSENT` (R4), jadi angkanya terlalu tinggi | T | Hitung dari `attendances`: hadir, terlambat, izin, tidak hadir |
| B5 | Sesi berikutnya, judul (baris 636) | `schedule.title` (R1) | T | `formatClassTitle` |
| B6 | Sesi berikutnya, meta (baris 639–640) | `sessionNumber ?? 2` (angka contoh) dan `schedule.room` (nama kelas) | T | "Pertemuan N · Lab B" |
| B7 | Sesi berikutnya, filter | Sesi SCHEDULED hari ini yang `endAt`-nya sudah lewat tetap tampil | S | Filter `endAt > sekarang` |
| B8 | `formatSessionTiming` | "Hari ini"/"Besok" dihitung dengan UTC (R5) | S | Bandingkan dengan tanggal WIB |
| B9 | Presensi terakhir | Judul hanya `courseName`, tanpa kelas | R | `formatClassTitle` |
| B10 | Ringkasan izin | Izin dihitung dari `leave_requests` APPROVED, terpisah dari `attendances` EXCUSED | S | Satu sumber: `attendances.status === EXCUSED`; leave APPROVED hanya cadangan untuk data lama |

### 4.2 Jadwal ([praktikan/jadwal.tsx](../src/app/(main)/praktikan/jadwal.tsx))

| # | Lokasi | Masalah | Tingkat | Perbaikan |
|---|---|---|---|---|
| J1 | Kartu, judul (baris 455) | `schedule.title` menampilkan "Pertemuan 1" (R1) | T | `formatClassTitle` |
| J2 | Kartu, lokasi (baris 488) | `schedule.room` menampilkan nama kelas (R1) | T | `roomName · building` |
| J3 | Kalender minggu & bulan, `todayStr` | Tanggal dibentuk dengan `toISOString()`, jadi titik kalender dan filter tanggal bergeser satu hari (R5) | T | Format tanggal lokal (`YYYY-MM-DD` dari `getFullYear/getMonth/getDate`) |
| J4 | Kartu | `sessionNumber ?? 1` dan tanggal cadangan "Rab, 12 Mar 2025" | R | Tampilkan "-" atau sembunyikan |
| J5 | Daftar | Tidak diurutkan dan tidak ada status sesi (terjadwal, berlangsung, selesai) | S | Urutkan `startAt`, tambah badge status |

### 4.3 Detail sesi, tampilan praktikan ([praktikan/[id].tsx](../src/app/(main)/praktikan/[id].tsx))

| # | Lokasi | Masalah | Tingkat | Perbaikan |
|---|---|---|---|---|
| D1 | Baris "Asisten Praktikum" | Selalu "Data tidak ditemukan" karena praktikan tidak bisa membaca `users` (R6). `substituteAsprakId` juga diabaikan | T | Lihat keputusan K1 |
| D2 | Baris "Status Sesi" | SCHEDULED ditampilkan "Ditutup" | T | Terjadwal, Berlangsung, Selesai |
| D3 | Kotak "Status Kehadiran Anda" | Hanya "Hadir"/"Belum Presensi". Terlambat, Izin, Tidak hadir, dan izin menunggu tidak dibedakan (R4) | T | Status dari `attendances` sesuai kontrak, plus status izin bila ada |
| D4 | Detail sesi | Denda sesi ini tidak ditampilkan | S | Baris denda dan tautan ke status pembayaran bila ada |
| D5 | Tombol "Presensi" | Tampak nonaktif saat sudah presensi atau sesi tidak dibuka, tapi tetap bisa ditekan | S | `disabled` sungguhan |

Bagian yang sudah benar: judul kelas, lokasi dari `rooms` beserta alamat dan radius (P4), syarat tombol izin (P2).

### 4.4 Presensi ([praktikan/presensi.tsx](../src/app/(main)/praktikan/presensi.tsx))

| # | Lokasi | Masalah | Tingkat | Perbaikan |
|---|---|---|---|---|
| PR1 | Pemilihan sesi (baris 140) | Tanpa parameter, sesi jatuh ke `sessions[0]`, yang bisa saja sesi selesai atau bukan milik praktikan | T | Hanya sesi OPEN yang `rosterSnapshot`-nya memuat praktikan; bila tidak ada, tampilkan "Tidak ada sesi dibuka" |
| PR2 | Kartu info | Teks contoh "Pertemuan ke-5", "Selasa, 21 Jan 2025", "13.00–15.00 WIB" | S | "-" atau sembunyikan |
| PR3 | Radius & jarak (baris 160–178, 265) | Cadangan ke lab lama (`findLabForRoom(schedule.room)`) dan konstanta `getLabLocationForRoom`. Kondisi `isWithinRadius` rumit | S | Hanya `session.snapshot` (sesi OPEN wajib punya snapshot); bila tidak ada, cadangan `rooms[session.roomId]` |
| PR4 | Status kehadiran | Hanya memeriksa `attendance` (R4) | R | Pakai `attendances` |

Bagian yang sudah diperbaiki: judul kelas, ruangan, gedung, kartu radius, dan status GPS/kamera.

### 4.5 Ajukan izin ([praktikan/izin.tsx](../src/app/(main)/praktikan/izin.tsx))

| # | Lokasi | Masalah | Tingkat | Perbaikan |
|---|---|---|---|---|
| I1 | `roomStr` (baris 74) | Cadangan `sch.room` adalah nama kelas | R | Cadangan "-" |

Bagian yang sudah benar: judul kelas, pertemuan, syarat sesi (P1, P2).

### 4.6 Riwayat ([praktikan/riwayat.tsx](../src/app/(main)/praktikan/riwayat.tsx))

| # | Lokasi | Masalah | Tingkat | Perbaikan |
|---|---|---|---|---|
| RW1 | Tab Kehadiran, judul (baris 423) | `schedule.title` menampilkan "Pertemuan 1" (R1) | T | `formatClassTitle` |
| RW2 | Tab Kehadiran, lokasi (baris 430) | `schedule.room` menampilkan nama kelas, cadangan "Lab" | T | `roomName` |
| RW3 | Tab Kehadiran | `ABSENT` tidak pernah muncul dan tidak ada filter "Tidak hadir" (R4) | T | Sumber `attendances`, tambah status dan filter |
| RW4 | Tab Kehadiran, tanggal | Memakai waktu check-in/review, bukan tanggal sesi | S | Tanggal sesi (`schedule.date`), jam check-in sebagai keterangan |
| RW5 | Tab Izin, judul (baris 497) | `schedule.title` (R1) | T | `formatClassTitle` |
| RW6 | Kedua tab | `sessionNumber ?? 1` | R | "-" |
| RW7 | Tab Izin, detail | Alert berlabel "Mata Kuliah" berisi "Pertemuan 1"; kategori dan catatan asprak tidak ditampilkan | S | Label kategori (Sakit, ...), catatan asprak bila ada |
| RW8 | Data sesi lama | Context hanya memuat sesi dari kelas dengan keanggotaan **aktif**. Setelah praktikan dipindah kelas, riwayat lama tampil "Data tidak ditemukan" | S | Lihat keputusan K3 |

### 4.7 Tagihan ([praktikan/tagihan.tsx](../src/app/(main)/praktikan/tagihan.tsx))

| # | Lokasi | Masalah | Tingkat | Perbaikan |
|---|---|---|---|---|
| T1 | Daftar & dialog konfirmasi (baris 228, 246, 454, 457, 592, 595) | Memakai `fine.title` dan `fine.courseName` yang tidak ada (R3), jadi judul kosong atau "undefined" | T | Gabungkan dengan sesi: judul kelas dan "Pertemuan N" |
| T2 | Modal detail (baris 689–719) | `sessionFull`, `tolerance`, `checkInTime` tidak ada (R3) | T | Sesi + tanggal dari schedule; toleransi dari `session.snapshot.gracePeriodMinutes`; jam check-in dan menit terlambat dari `attendances` |
| T3 | Riwayat (baris 597, 841) | `paymentDate` tidak ada (R3) | T | `paidAt`/`waivedAt` dari fine, atau `settledAt` dari payment |
| T4 | Filter milik sendiri | `f.userId` tidak ada (aman karena listener sudah difilter `studentId`) | R | Pakai `studentId` saja |

### 4.8 Status pembayaran ([praktikan/status-pembayaran.tsx](../src/app/(main)/praktikan/status-pembayaran.tsx))

| # | Lokasi | Masalah | Tingkat | Perbaikan |
|---|---|---|---|---|
| SP1 | Ringkasan "Mata praktikum" | Hanya nama course, tanpa kelas; cadangan `session.title` ("Pertemuan 1") | R | Judul kelas (course + `labs.name`), cadangan "-" |

Bagian yang sudah benar: dokumen fine dan payment dibaca real-time dari database.

### 4.9 Notifikasi ([praktikan/notifikasi.tsx](../src/app/(main)/praktikan/notifikasi.tsx))

| # | Lokasi | Masalah | Tingkat | Perbaikan |
|---|---|---|---|---|
| N1 | Seluruh halaman | Notifikasi dibangkitkan di aplikasi dari sesi, izin, dan denda, bukan dari koleksi `notifications` yang ditulis server (`fine_created`, `payment_success`, `payment_failed`). Status "dibaca" hanya disimpan di memori dan hilang saat aplikasi ditutup | T | Pakai hook yang sudah ada, [useNotifications.ts](../src/features/notifications/useNotifications.ts) (baca dan tandai dibaca ke Firestore). Lihat keputusan K2 |
| N2 | Notifikasi sesi (baris 86) | "Pendaftaran sesi Pertemuan 1 kini sudah dibuka", dengan judul dan kalimat yang salah (R1) | T | "Sesi Sistem Operasi A1 · Pertemuan 1 sedang dibuka" |
| N3 | Notifikasi denda (baris 146–153) | `LUNAS` tidak pernah cocok (R2), jadi denda lunas atau dibebaskan tetap tampil "Tagihan denda baru". `f.title` tidak ada sehingga muncul "untuk undefined". Waktu dari `paymentDate`, yang tidak ada | T | Status huruf kecil, judul dari sesi, waktu dari `createdAt`/`paidAt` |
| N4 | Notifikasi izin | Kategori tampil sebagai kode mentah (`SAKIT`, `IZIN_AKADEMIK`) | R | Label kategori |
| N5 | Ikon lonceng beranda | Tidak ada jumlah belum dibaca | R | Badge dari `useNotifications` |

### 4.10 Profil ([praktikan/profil.tsx](../src/app/(main)/praktikan/profil.tsx))

Data nama, NIM, email, dan role sudah dari `users/{uid}`. Fitur palsu berikut perlu dicatat:

| # | Masalah | Tingkat | Perbaikan |
|---|---|---|---|
| PF1 | "Kirim Tautan" ubah kata sandi menampilkan "Tautan Terkirim" padahal tidak mengirim apa pun | S | Panggil reset password Firebase Auth, atau hapus menu |
| PF2 | Tombol ubah foto tidak melakukan apa pun | R | Sembunyikan |
| PF3 | Menu "Pengaturan Notifikasi" membuka daftar notifikasi | R | Ganti label menjadi "Notifikasi" |

### 4.11 Maps & tab bar

| # | Lokasi | Masalah | Tingkat | Perbaikan |
|---|---|---|---|---|
| M1 | Maps, lingkaran radius lab terpilih | Hilang setelah marker digambar ulang (perbaikan badge maroon). Pekerjaan sempat dihentikan | S | Gambar lingkaran di `maps.tsx` setelah daftar marker, untuk lab terpilih saja |
| TB1 | Tombol QR [app-tabs.tsx:52](../src/components/app-tabs.tsx#L52) | Memilih sesi OPEN pertama tanpa memeriksa `rosterSnapshot` | S | Sama dengan PR1 |

Bagian yang sudah benar: data ruangan di Maps dari `rooms` (nama, gedung, alamat, radius, kapasitas).

## 5. Rencana perubahan

Urutan disusun agar perbaikan akar masalah dikerjakan lebih dulu, lalu halaman demi halaman. Setiap langkah dikerjakan dan di-commit terpisah.

| Tahap | ID | Pekerjaan | File | Menutup |
|---|---|---|---|---|
| 1 | A1 | Helper tampilan bersama sesuai bagian 3: `getClassTitle`, `getPlaceLabel`, `getSessionStatusLabel`, `getMyAttendanceStatus` (dari `attendances`), `getFineStatusLabel`/`isFineOpen` (huruf kecil), `toLocalDateKey` | baru: `src/features/praktikan/session-display.ts` | R1–R5 (dasar) |
| 2 | A2 | Beranda: kartu sesi berlangsung disamakan dengan asprak, sesi berikutnya, banner denda, ringkasan presensi dari `attendances` | `praktikan/index.tsx` | B1–B10 |
| 3 | A3 | Jadwal: judul, lokasi, tanggal lokal, urutan, badge status, hapus teks contoh | `praktikan/jadwal.tsx` | J1–J5 |
| 4 | A4 | Detail sesi praktikan: status sesi, status kehadiran lengkap, denda, tombol nonaktif, baris asisten sesuai K1 | `praktikan/[id].tsx` | D1–D5 |
| 5 | A5 | Riwayat: judul, lokasi, ABSENT dan filter "Tidak hadir", tanggal sesi, detail izin | `praktikan/riwayat.tsx` | RW1–RW7 |
| 6 | A6 | Tagihan: gabungkan fine dengan sesi, schedule, attendance, dan payment; hapus field yang tidak ada | `praktikan/tagihan.tsx` | T1–T4 |
| 7 | A7 | Notifikasi: sumber dari koleksi `notifications` sesuai K2, label kategori, badge lonceng | `praktikan/notifikasi.tsx`, `praktikan/index.tsx` | N1–N5 |
| 8 | A8 | Presensi & tombol QR: pemilihan sesi sesuai roster, snapshot sebagai satu-satunya sumber radius, hapus teks contoh | `praktikan/presensi.tsx`, `app-tabs.tsx` | PR1–PR4, TB1 |
| 9 | A9 | Perbaikan kecil: cadangan lokasi izin, judul status pembayaran, menu profil | `izin.tsx`, `status-pembayaran.tsx`, `profil.tsx` | I1, SP1, PF1–PF3 |
| 10 | A10 | Lingkaran radius lab terpilih di Maps | `maps.tsx`, `lab-marker.tsx` | M1 |

Batasan selama pengerjaan:

- Tidak ada perubahan skema, Firestore rules, atau backend, kecuali jika diputuskan lewat K1–K3.
- Tidak ada penulisan data produksi, seeding, atau deploy rules.
- Desain tiap halaman dipertahankan. Hanya sumber dan format data yang diubah, kecuali ada permintaan lain.

## 6. Keputusan yang diperlukan

| # | Pertanyaan | Pilihan | Saran |
|---|---|---|---|
| K1 | Nama asisten di detail sesi praktikan (D1). Rules saat ini melarang praktikan membaca `users` | (a) Sembunyikan baris asisten. (b) Simpan `asprakName` di dokumen sesi saat dibuat atau diubah (perubahan skema dan backend). (c) Izinkan praktikan membaca nama asprak di kelasnya (perubahan rules) | (a) untuk sekarang; (b) bila nama asisten wajib tampil |
| K2 | Isi halaman notifikasi praktikan (N1) | (a) Hanya koleksi `notifications` (denda dan pembayaran dari server). (b) Koleksi `notifications` ditambah notifikasi turunan di aplikasi untuk sesi dibuka dan status izin, dengan status dibaca disimpan di perangkat | (b), karena server belum menulis notifikasi sesi dan izin |
| K3 | Riwayat sesi dari kelas lama setelah praktikan dipindah (RW8) | (a) Biarkan, tampilkan "-". (b) Muat sesi tambahan lewat `get` per `sessionId` dari attendance, leave, dan fine (rules mengizinkan `get` bila attendance ada) | (b) bila kasus pindah kelas sering terjadi |

## 7. Di luar cakupan (catatan untuk audit asprak)

Hal berikut ditemukan saat audit, tetapi berada di halaman asprak:

- `[id].tsx` tampilan asprak:
  - teks contoh "Senin, 28 Apr 2025", "08.00", "10.00", dan `sessionNumber ?? 3`;
  - subjudul modal monitoring `schedule.title – schedule.className` menampilkan "Pertemuan 1 – A1";
  - total praktikan jatuh ke jumlah semua praktikan atau angka 36.
- `monitoring.tsx`: sesi jatuh ke `sessions[0]` bila parameter tidak ada; judul memakai cadangan `schedule.title`.

## 8. Verifikasi setiap tahap

- `npx tsc --noEmit` dan `npx expo lint` (0 error).
- Uji manual dengan akun praktikan:
  - sesi terjadwal, sesi dibuka, dan sesi selesai;
  - presensi tepat waktu dan terlambat (ada denda);
  - izin disetujui, izin ditolak, dan tidak hadir;
  - denda dibayar.
- Bandingkan teks di halaman praktikan dengan halaman asprak untuk sesi yang sama: judul kelas, pertemuan, ruangan, jam, dan status harus sama.
