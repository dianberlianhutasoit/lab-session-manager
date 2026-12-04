# Rencana Revisi Aplikasi (Aslab, Asprak, Praktikan)

Dokumen ini mencatat rencana perbaikan hasil pengujian, status pengerjaannya, dan keputusan yang masih terbuka. Acuan skema: [database-schema-v2.md](database-schema-v2.md).

## Status singkat

| Kode | Ringkasan | Status |
|---|---|---|
| A1 | Hapus sesi (soft delete `CANCELLED`) | Selesai |
| A2 | Hapus praktikum | Selesai |
| A3 | Keluarkan anggota di Kelola Anggota | Selesai |
| A4 | Pilihan kelas tujuan pindah anggota menampilkan praktikum dan ruangan | Selesai |
| A5 | Hapus kelas dijaga bila masih ada sesi terjadwal | Selesai |
| S1 | Card sesi berlangsung asprak menampilkan praktikum, kelas, ruangan | Selesai |
| S2 | Modal konfirmasi ubah status sesi | Selesai |
| S3 | Modal Generate QR mengikuti tema aplikasi | Selesai |
| S4 | Banner izin menunggu bisa diklik | Selesai |
| S5 | Status terlambat konsisten di semua layar | Selesai |
| P1 | Kategori AI kosong secara default | Selesai |
| P2 | Izin ditolak bila praktikan sudah hadir | Selesai |
| P3 | Tampilan detail izin | Selesai (halaman tinjauan asprak) |
| P4 | Lokasi detail sesi dari ruangan | Selesai |
| P5 | Maps per ruangan | Selesai |
| P6 | Tampilan informasi presensi | Belum |
| P7 | Badge notifikasi realtime | Ditunda (ditangani terpisah) |
| U1 | Card sesi berlangsung terlalu tinggi di tablet | Belum |

## 1. Hasil pemeriksaan soft delete

Kontrak V2 (poin 8) mewajibkan soft delete dengan `isActive: false`, dan rules menolak hapus fisik dari aplikasi di semua koleksi (`allow delete: if false`).

| Data | Cara hapus | Kondisi sebelum revisi |
|---|---|---|
| Laboratorium (`rooms`) | `isActive: false` | Sudah ada tombol; ditolak bila masih dipakai kelas aktif |
| Kelas (`labs`) | `isActive: false` | Sudah ada tombol; sesi SCHEDULED tidak ikut dinonaktifkan dan tetap muncul di jadwal asprak dan praktikan |
| Praktikum (`courses`) | `isActive: false` | Fungsi ada, tombol tidak ada, tidak dijaga |
| Anggota (`labMembers`) | `isActive: false` + `removedAt` | Hanya lewat pindah kelas, tidak ada tombol keluarkan |
| Sesi (`sessions`) | Belum ada | `deleteSessionSchedule` selalu melempar error |
| Presensi, izin, denda, pembayaran | Tidak bisa dihapus | Sesuai kontrak (histori) |

## 2. Akar masalah tampilan

Beberapa poin berasal dari [canonical-session.ts](../src/features/asprak/services/canonical-session.ts). Fungsi `sessionScheduleView` mengisi:
- `title` dengan judul sesi ("Pertemuan 1"), bukan nama praktikum;
- `room` dengan nama kelas ("A1"), bukan nama ruangan.

Akibatnya terlihat di card sesi asprak, lokasi detail sesi praktikan, daftar sesi di form izin, dan notifikasi. Rencana: tambah field `courseName`, `roomName`, `building` di tampilan sesi, diisi dari `courses` dan `rooms`. Field `room` lama tidak diubah karena masih dipakai untuk mencocokkan ID kelas.

Temuan di beranda asprak ([(main)/index.tsx](../src/app/(main)/index.tsx)):
- data dummy tampil saat data kosong ("Praktikum Basis Data", "Lab Komputer 02", "PERTEMUAN 5", "Struktur Data", "13.00 – 15.00"), melanggar kontrak V2;
- terlambat dihitung dengan toleransi tetap 10 menit, bukan `isLate` dari server;
- total praktikan dihitung dari semua akun praktikan (atau angka 30), bukan `rosterSnapshot`.

## 3. Rencana per poin

### Umum

| # | Perubahan | File |
|---|---|---|
| U1 | Di tablet (layar lebar), card sesi berlangsung terlalu tinggi. Batasi lebar konten, sesuaikan skala huruf dan jarak untuk layar lebar, dan padatkan padding serta tombol | Beranda asprak dan praktikan |

### Role aslab

| # | Perubahan | File |
|---|---|---|
| A1 | Hapus sesi SCHEDULED lewat `POST /api/sessions/cancel` | Lihat bagian 4 |
| A2 | Hapus praktikum, ditolak bila masih ada kelas aktif atau sesi OPEN | Lihat bagian 4 |
| A3 | Daftar anggota aktif dengan tombol "Keluarkan" dan konfirmasi. Peringatan bila anggota adalah asprak sesi SCHEDULED, karena sesi itu tidak bisa dibuka | `AslabMemberSheet.tsx`, `aslab-context.tsx` |
| A4 | Pilihan kelas tujuan menampilkan "Nama Praktikum - A1" beserta ruangannya | `TransferMemberModal.tsx`, `members.tsx` |
| A5 | Hapus kelas menolak bila masih ada sesi SCHEDULED, atau membatalkan sesi itu dulu (keputusan 5) | `praktikum/[id].tsx`, `aslab-context.tsx` |

### Role asprak

| # | Perubahan | File |
|---|---|---|
| S1 | Card sesi berlangsung menampilkan praktikum, kelas, ruangan. Data dummy dihapus | `canonical-session.ts`, `session-context.tsx`, `(main)/index.tsx` |
| S2 | `Alert` bawaan diganti modal bergaya aplikasi berisi ringkasan sesi dan dampaknya (mis. saat menutup, praktikan belum presensi dicatat tidak hadir) | `session-card.tsx` (`confirmSessionStatusChange`), komponen modal baru |
| S3 | Modal QR bertema putih dan maroon, dengan praktikum, kelas, ruangan, dan jam pembuatan QR | `session-qr-modal.tsx` |
| S4 | Banner izin menunggu mengarah ke `/praktikan/izin` (halaman praktikan). Diarahkan ke `/izin` (tab Izin asprak) | `(main)/index.tsx` |
| S5 | Status terlambat dan denda memakai data server | Lihat bagian 5 |

### Role praktikan

| # | Perubahan | File |
|---|---|---|
| P1 | Kategori tampil "Belum terdeteksi" sampai alasan cocok dengan kata kunci; bila tetap tidak terdeteksi dikirim sebagai `LAINNYA` | `praktikan/izin.tsx` |
| P2 | Izin ditolak bila presensi sesi berstatus PRESENT. Izin untuk ABSENT tetap boleh (persetujuan mengubahnya menjadi EXCUSED). Lihat catatan merge dev di bawah | `praktikan/izin.tsx`, `session-context.tsx`, `server/src/attendance/leave-controller.ts` + test integrasi |
| P3 | Detail izin dirapikan | `praktikan/detail-izin.tsx` |
| P4 | Lokasi detail sesi dari ruangan (nama lab, gedung, alamat, radius) | `praktikan/[id].tsx` |
| P5 | Marker maps per ruangan, bukan per kelas. Panel detail menampilkan sesi dari semua kelas di ruangan itu | `maps.tsx`, `lab-marker.tsx`, `lab-activity-sheet.tsx`, `map-fallback-list.tsx` |
| P6 | Informasi presensi dirapikan | `praktikan/presensi.tsx` |
| P7 | Lonceng beranda belum punya badge. Notifikasi dipindah ke hook bersama `useDerivedNotifications`, status dibaca disimpan per akun di perangkat, beranda praktikan dan asprak menampilkan jumlah belum dibaca secara realtime | Hook baru, `notifikasi.tsx`, `praktikan/index.tsx`, `(main)/index.tsx` |

**Catatan merge dev untuk P2.** Setelah merge `origin/dev`, pembuatan izin tidak lagi lewat rules (`leave_requests` `allow create: if false`), melainkan lewat endpoint `POST /api/attendance/leave-requests` di `leave-controller.ts`. Jadi lapis penjagaan P2 berubah:
1. form izin menyembunyikan atau mengunci sesi yang presensinya PRESENT atau sudah punya izin;
2. `addPermission` di klien menolak;
3. **server** (`leave-controller.ts`) membaca `attendances/{sessionId}_{uid}` di dalam transaksi dan menolak dengan 409 bila statusnya PRESENT. Rencana awal menambah aturan di rules tidak berlaku lagi.

## 4. Yang sudah dikerjakan

### A1. Hapus sesi (soft delete `CANCELLED`)

Keputusan 1 dijawab: **status baru `CANCELLED`**.

- **Endpoint `POST /api/sessions/cancel`** ([session-routes.ts](../server/src/attendance/session-routes.ts)), body `{ sessionId }`, dalam satu transaksi:
  - hanya Aslab (403 untuk role lain);
  - hanya sesi SCHEDULED (409 untuk OPEN/CLOSED);
  - ditolak (409) bila ada presensi, denda, atau izin yang belum REJECTED;
  - mengisi `status: CANCELLED`, `cancelledAt`, `cancelledBy`, `updatedAt`, `lastUpdatedBy`, dan menulis `session_status_logs`;
  - membatalkan sesi yang sudah CANCELLED mengembalikan sukses tanpa perubahan.
- **Efek pada fitur lain:**
  - sesi CANCELLED disembunyikan di semua role dan tidak bisa dibuka;
  - diabaikan saat cek bentrok ruangan dan saat pindah lab;
  - nomor pertemuannya bisa dijadwalkan ulang (dokumen ditimpa, field pembatalan hilang);
  - izin baru untuk sesi itu ditolak oleh endpoint izin (hanya menerima SCHEDULED/OPEN).
- **UI:** tombol tempat sampah di kartu sesi SCHEDULED pada Detail Kelas, dengan konfirmasi dan indikator loading.
- **File:** `session-routes.ts`, `firestore.rules`, `session-api.ts` (`cancelCanonicalSession`), `aslab-context.tsx` (`cancelSession`), `session-context.tsx`, `kelas/[id].tsx`, `docs/database-schema-v2.md`, test rules dan test integrasi server.
- **Konflik merge dev di `firestore.rules`:** diselesaikan dengan mengambil versi dev. Fungsi `validLeaveLabForSession` dihapus karena tidak dipanggil lagi. Baris `CANCELLED` di `isValidStatusLog` dipertahankan, tetapi fungsi itu tidak dipanggil (log ditulis server lewat Admin SDK), jadi hanya bersifat dokumentasi.
- **Tidak perlu** mengubah skema atau index di Firebase Console (Firestore tanpa skema; kueri baru hanya filter `sessionId ==`).

### A2. Hapus praktikum

- `deleteCourse` di [aslab-context.tsx](../src/features/aslab/aslab-context.tsx) menolak bila praktikum masih punya kelas aktif atau sesi OPEN. Penjagaan ini wajib karena rules mewajibkan praktikum aktif untuk membuat atau mengedit kelas.
- Tombol tempat sampah di Detail Praktikum ([praktikum/[id].tsx](../src/app/(aslab)/praktikum/[id].tsx)) dengan konfirmasi, lalu kembali ke daftar.
- Soft delete `isActive: false`; riwayat sesi, presensi, dan denda tetap tersimpan.
- Tidak perlu publish rules atau restart backend.

### A3. Keluarkan anggota

- Di panel Kelola Anggota ([AslabMemberSheet.tsx](../src/features/aslab/components/AslabMemberSheet.tsx)), label "Sudah anggota" diganti tombol **Keluarkan** dengan konfirmasi. Berlaku untuk tab Praktikan dan Asisten, memakai pencarian yang sama.
- Soft delete `isActive: false` + `removedAt` (`removeLabMemberInFirestore`, sudah sesuai rules). Anggota yang dikeluarkan kembali bisa dipilih dan ditambahkan ulang.
- Penjagaan di `removeMember` ([aslab-context.tsx](../src/features/aslab/aslab-context.tsx)):
  - praktikan ditolak dikeluarkan selama kelasnya punya sesi OPEN, karena backend mewajibkan keanggotaan aktif untuk presensi; praktikan akan tercatat tidak hadir dan didenda saat sesi ditutup;
  - asprak ditolak dikeluarkan bila sedang bertugas (utama atau pengganti) di sesi OPEN, karena backend mewajibkan keanggotaan aktif untuk menutup sesi dan mengelola QR.
- Peringatan di konfirmasi bila asprak masih tercatat di sesi SCHEDULED: sesi itu tidak bisa dibuka sampai asprak sesinya diganti.
- Tidak perlu publish rules atau restart backend.

### A4. Pindah anggota

- Pindah anggota yang dipakai ada di kartu "Pemindahan Anggota" di [members.tsx](../src/app/(aslab)/members.tsx). `TransferMemberModal.tsx` tidak dipakai di mana pun, jadi tidak diubah.
- Semua pilihan kelas di layar Anggota memakai label **"Nama Praktikum - A1"** dengan keterangan **"Gedung · Ruangan"** dari `rooms`: Kelas Saat Ini, Kelas Tujuan (pindah), Kelas Tujuan (tempatkan), filter, label kelas di daftar anggota, dan pesan sukses. Pilihan diurutkan berdasarkan label, dan pencarian ikut mencocokkan nama ruangan.
- Bila nama kelas lama sudah memuat nama praktikum, label tidak digandakan. Bila praktikumnya sudah dihapus, label kembali ke nama kelas.
- Istilah "Lab" pada layar ini diganti "Kelas", karena "Laboratorium" di aplikasi berarti ruangan.
- Hanya tampilan; tidak ada perubahan data, rules, atau backend.

### A5. Hapus kelas dijaga

Keputusan 5 dijawab: **tolak penghapusan**.

- `deleteLab` ([aslab-context.tsx](../src/features/aslab/aslab-context.tsx)) menolak bila kelas masih punya sesi SCHEDULED atau OPEN. Sesi CLOSED dan CANCELLED tidak menghalangi.
- Detail Praktikum ([praktikum/[id].tsx](../src/app/(aslab)/praktikum/[id].tsx)) memeriksa hal yang sama sebelum menampilkan konfirmasi, lalu mengarahkan aslab menghapus sesi terjadwal di Detail Kelas (A1) atau menutup sesi yang berlangsung.
- Urutan hapus yang berlaku: sesi terjadwal (A1) → kelas (A5) → praktikum (A2).
- Tidak ada perubahan rules atau backend.

### S1. Card sesi berlangsung asprak

- **Fondasi data:** `Schedule` mendapat field opsional `courseName`, `roomName`, `building`. `sessionScheduleView` ([canonical-session.ts](../src/features/asprak/services/canonical-session.ts)) kini menerima objek `SessionViewContext`, dan [session-context.tsx](../src/context/session-context.tsx) mengisinya lewat helper `sessionViewContext`: praktikum dari `courses`, kelas dari `labs`, ruangan dari `rooms` berdasarkan `session.roomId`. Field lama `title` (judul sesi) dan `room` (nama kelas) tidak diubah, jadi layar lain tetap berjalan. P4, P5, dan notifikasi akan memakai field baru ini.
- **Beranda asprak** ([(main)/index.tsx](../src/app/(main)/index.tsx)):
  - card menampilkan nomor pertemuan, nama praktikum, "Kelas A1", "Lab A · Gedung", dan jam;
  - daftar Sesi Selanjutnya menampilkan praktikum dan "Kelas A1 • Lab A" (sebelumnya tertulis ganda "Kelas Kelas A1");
  - semua data dummy dihapus ("Praktikum Basis Data", "Lab Komputer 02", "PERTEMUAN 5", "Struktur Data", jam palsu, nama "Akbar"); bagian yang datanya kosong tidak ditampilkan;
  - total peserta dari `rosterSnapshot`, atau praktikan aktif kelas bila sesi belum dibuka (sebelumnya semua akun praktikan atau angka 30);
  - bila tidak ada sesi hari ini, card memilih sesi yang belum ditutup (sebelumnya bisa sesi CLOSED berlabel "Terjadwal").
- Perhitungan tepat waktu/terlambat di card masih lokal dan akan diganti `isLate` server di S5.
- Tidak ada perubahan data, rules, atau backend.

### S2. Modal konfirmasi buka/tutup sesi

- Komponen baru [session-status-confirm.tsx](../src/components/asisten/session-status-confirm.tsx): `SessionStatusConfirmHost` dipasang sekali di [_layout.tsx](../src/app/_layout.tsx) (di dalam `SessionProvider`). `confirmSessionStatusChange` di [session-card.tsx](../src/components/asisten/session-card.tsx) kini meminta modal ini, sehingga kelima pemanggil (beranda, jadwal, detail sesi, card sesi, modal detail sesi) memakai modal yang sama tanpa diubah. Bila host belum terpasang, fungsi kembali ke `Alert`/`window.confirm`.
- Tampilan disederhanakan mengikuti modal "Keluar dari Labora?" di halaman profil: kartu putih di bawah layar dengan tombol X, judul, satu keterangan, dan tombol **Batal** / **Ya, Buka** atau **Ya, Tutup** (warna dan ukuran sama).
  - Judul: "Buka Sesi?" atau "Tutup Sesi?".
  - Keterangan: "Basis Data · Kelas A1 akan dibuka dan praktikan dapat mulai presensi." atau "... akan ditutup. Praktikan yang belum presensi akan dicatat tidak hadir."
  - Catatan tambahan satu baris bila akun yang bertindak adalah asisten pengganti.

### S3. Modal Generate QR

- [session-qr-modal.tsx](../src/components/asisten/session-qr-modal.tsx): hanya tampilan yang diubah; alur token tetap (buka modal = ambil QR aktif, Generate Ulang = token baru dan QR lama batal, sesi ditutup = QR dihapus server).
- Tema gelap, tombol biru, dan ikon emoji diganti gaya aplikasi: kartu putih, aksen maroon, tombol sama dengan modal konfirmasi.
- Isi:
  - header "QR Presensi" dengan tombol X;
  - kartu detail sesi dihapus atas permintaan (modal hanya berisi QR dan aksinya);
  - area QR berbingkai; keadaan kosong memakai ikon Ionicons (gembok untuk sesi belum dibuka/ditutup, ikon QR untuk QR belum dibuat) dan spinner maroon;
  - chip "Dibuat pukul HH.MM" dan kotak error merah lembut;
  - tombol **Tutup** dan **Generate QR** / **Generate Ulang**.
- Konfirmasi Generate Ulang tampil di dalam modal (judul, keterangan, Batal / Ya, Generate Ulang) menggantikan `Alert`, sehingga tidak ada dialog di atas modal.
- Ukuran QR menyesuaikan lebar layar (maksimal sekitar 220 pt).
- **Perbaikan "JSON Parse error: Unexpected character: T":** muncul saat tunnel ngrok offline (`ERR_NGROK_3200`); ngrok membalas teks biasa, lalu `requestSession` di [session-api.ts](../src/features/asprak/services/session-api.ts) memaksa `response.json()`. Sekarang jawaban yang bukan JSON menjadi pesan "Server sesi tidak dapat dihubungi. Pastikan backend dan tunnel (ngrok) sedang berjalan." (status 503, sehingga 404 dari tunnel tidak dianggap "QR belum dibuat"), dan kegagalan jaringan menjadi pesan koneksi. Generate QR tetap butuh backend dan ngrok yang aktif.
- Tidak ada perubahan data, rules, atau backend.

### S4. Banner izin menunggu

- Banner "pengajuan izin menunggu" di beranda asprak ([(main)/index.tsx](../src/app/(main)/index.tsx)) membuka `/praktikan/izin` (halaman praktikan). [_layout.tsx](../src/app/(main)/_layout.tsx) mengalihkan asprak dari rute itu kembali ke beranda, sehingga banner terlihat tidak bisa diklik. Sekarang banner membuka `/izin` (tab Izin asprak, sama dengan navbar).
- Kartu statistik "Izin menunggu" juga diarahkan ke `/izin` (sebelumnya ke `/explore`, yaitu Jadwal).
- Tidak ada perubahan data, rules, atau backend.

### S5. Status terlambat konsisten

- Sumber kebenaran: `isLate` dan `lateMinutes` yang dihitung server saat check-in, memakai toleransi `snapshot.gracePeriodMinutes` sesi. Hitungan lokal "jam mulai + 10 menit" dihapus dari semua layar.
- Tipe `Attendance` ([types/index.ts](../src/types/index.ts)) mendapat `status`, `isLate`, dan `lateMinutes`; adapter presensi di [session-context.tsx](../src/context/session-context.tsx) mengisinya dari dokumen attendance.
- Beranda asprak: hadir = `PRESENT`, terlambat = `PRESENT` dengan `isLate`, izin = `EXCUSED`, tidak hadir = sisa roster.
- Monitoring: daftar praktikan dibangun dari `getSessionRoster` (status, terlambat, dan denda sama dengan data server). Denda hanya tampil jika ada dan tidak dibebaskan (fallback `5000` dihapus).
- Beranda praktikan: status hadir/terlambat dari `isLate`; batas presensi = jam mulai + `gracePeriodMinutes` snapshot (atau `--:--` jika sesi belum dibuka); ringkasan tidak menghitung presensi `EXCUSED`.
- Riwayat praktikan: label Terlambat dari `isLate`; presensi `EXCUSED` tampil sebagai Izin.
- Beranda aslab: `computeSessionAttendanceMetrics` di [aslab-dashboard-helpers.ts](../src/features/aslab/aslab-dashboard-helpers.ts) hanya menghitung `PRESENT` dan memakai `isLate` (parameter `startTime` dihapus).
- Tidak ada perubahan data, rules, atau backend.

### P1. Kategori AI kosong secara default

- Form izin ([praktikan/izin.tsx](../src/app/(main)/praktikan/izin.tsx)) sebelumnya selalu menampilkan "Terdeteksi: Sakit", juga saat alasan masih kosong atau tidak cocok dengan kata kunci mana pun, dan mengirim kategori `SAKIT`.
- Sekarang deteksi bernilai kosong sampai alasan memuat kata kunci. Selama kosong, kartu menampilkan badge abu-abu "Belum terdeteksi".
- Bila tetap tidak terdeteksi saat diajukan, izin dikirim sebagai `LAINNYA` dengan `aiAnalysis` "Kategori AI: Lainnya" (kategori yang diterima `leave-controller.ts`).
- Kata kunci `rs` sekarang harus berdiri sebagai kata (`/\brs\b/`), sehingga kata seperti "kursus" atau "versi" tidak lagi terdeteksi sebagai Sakit.
- **Tambahan: nama sesi di pilihan sesi.** Opsi sesi sebelumnya memakai judul sesi ("Pertemuan 1 – Pertemuan ke-1 (A1)"). Sekarang judulnya nama praktikum + kelas ("Sistem Operasi A1 – Pertemuan ke-1"); bila nama kelas sudah memuat nama praktikum, tidak ditulis dobel. Daftar di modal menampilkan "Pertemuan ke-N" di bawah judul (tanpa tanggal dan jam). Kartu ringkasan memakai judul yang sama, badge kelas disembunyikan bila sudah ada di judul, dan lokasi diambil dari ruangan (`roomName · building`).
- Tidak ada perubahan data, rules, atau backend.

### P2. Syarat pengajuan izin

Izin hanya bisa diajukan untuk sesi yang memenuhi semua syarat berikut (aturan sama di klien dan server; server penentu akhir):

1. Status sesi `SCHEDULED` atau `OPEN` (ditutup atau dibatalkan ditolak).
2. Waktu kelas belum berakhir (`endAt` belum lewat), walaupun status masih `OPEN`.
3. Pertemuan dimulai paling lambat 7 hari dari sekarang (`startAt <= sekarang + 7 hari`).
4. Praktikan belum presensi di sesi itu (dokumen `attendances` selain `ABSENT` menolak izin, termasuk presensi terlambat).
5. Tetap berlaku: anggota aktif kelas dan belum pernah mengajukan izin untuk sesi itu.

Perubahan:
- Server [leave-controller.ts](../server/src/attendance/leave-controller.ts): cek `endAt`, jendela 7 hari, dan dokumen `attendances/{sessionId}_{uid}` di dalam transaksi (check-in yang bersamaan membuat transaksi diulang).
- Helper bersama [leave-eligibility.ts](../src/utils/leave-eligibility.ts) `getLeaveBlockReason` dipakai di form izin (daftar sesi dan pesan saat sesi dari parameter tidak memenuhi syarat), `addPermission` di [session-context.tsx](../src/context/session-context.tsx), dan tombol "Ajukan Izin" di detail sesi [praktikan/[id].tsx](../src/app/(main)/praktikan/[id].tsx).
- Form izin dan detail sesi memakai state waktu yang diperbarui tiap menit, sehingga sesi yang baru berakhir ikut hilang tanpa memuat ulang.
- Test integrasi: izin setelah check-in terlambat sekarang 409; ditambah kasus sesi `OPEN` yang `endAt`-nya lewat (409) dan sesi lebih dari 7 hari ke depan (409). Alur persetujuan izin untuk presensi terlambat (fine tetap `paid`) tetap diuji memakai fixture izin lama yang dibuat langsung lewat admin.
- Dampak: alur "presensi terlambat lalu izin agar denda dibebaskan" tidak lagi bisa dimulai dari aplikasi. Izin lama yang sudah ada tetap bisa diputuskan asprak.
- Tidak ada perubahan rules atau struktur data.

### P4. Lokasi detail sesi dari ruangan

- Detail sesi ([praktikan/[id].tsx](../src/app/(main)/praktikan/[id].tsx)) sebelumnya mengambil lokasi dari `schedule.room`, yang sejak V2 berisi nama kelas ("A1"). Tampilan asprak juga memakai cadangan dummy "Lab. Fisika 1".
- Helper `getSessionPlace` mengambil ruangan dari `rooms` lewat `session.roomId` (cadangan `schedule.roomName`/`building`). Radius memakai `session.snapshot.radiusMeters` bila sesi sudah dibuka (yang dipakai server saat presensi), selain itu `radiusMeters` ruangan.
- **Praktikan:** baris "Lokasi Laboratorium" menampilkan "Lab A · Gedung", alamat (bila ada), dan "Presensi dalam radius 50 m dari ruangan". Banner memakai judul kelas ("Sistem Operasi A1"), subjudul "Pertemuan N" tanpa topik dobel.
- **Asprak:** judul kartu memakai judul kelas; baris "Laboratorium" berisi ruangan, gedung, dan alamat; baris baru "Radius Presensi".
- Bila ruangan tidak diketahui tampil "Lokasi belum diatur". Alamat kosong disembunyikan.
- Tombol "Lihat Lokasi Lab" membuka `/maps?roomId=...`. Fokus peta ke ruangan itu dikerjakan di P5.
- Belum disentuh (di luar P4): baris "Waktu Toleransi", "Denda Keterlambatan", dan "Jumlah Praktikan" di tampilan asprak masih nilai tetap/dummy.
- Tidak ada perubahan data, rules, atau backend.

### P5. Maps per ruangan

Keputusan: semua ruangan aktif tampil; tombol "Kelola Laboratorium" di peta dihapus (lokasi dikelola aslab di master ruangan); panel menampilkan sesi berlangsung dan sesi berikutnya.

- **Data per ruangan** ([room-map.ts](../src/features/maps/room-map.ts)):
  - `buildMapRooms`: satu entri per ruangan aktif dari `rooms`, berisi nama, gedung, alamat, koordinat, radius, kapasitas, dan daftar kelas aktif yang memakai ruangan itu ("Sistem Operasi A1").
  - `getRoomActivity`: sesi `OPEN` dan `SCHEDULED` (belum berakhir) yang dikelompokkan lewat `session.roomId`, sehingga sesi yang dipindah ruangan ikut ruangan barunya dan kelas bernama sama dari praktikum berbeda tidak lagi tercampur.
  - `matchesRoomQuery`: pencarian nama ruangan, gedung, alamat, atau kelas.
- **Peta** ([maps.tsx](../src/app/(main)/maps.tsx)):
  - satu marker per ruangan; titik hijau di label bila ada sesi yang sedang dibuka;
  - filter gedung diambil dari data ruangan (sebelumnya daftar tetap "Gedung A–D");
  - membaca `roomId` dari detail sesi ("Lihat Lokasi Lab"): ruangan langsung dipilih dan kamera diarahkan ke sana;
  - modal edit lab asprak dihapus.
- **Panel ruangan** ([lab-activity-sheet.tsx](../src/components/maps/lab-activity-sheet.tsx)):
  - judul nama ruangan dan gedung; ringkasan "Sedang berlangsung" / "Sesi berikutnya" dengan judul kelas, pertemuan, dan jam;
  - detail: gedung, alamat, radius presensi, kapasitas, jarak, asisten jaga, sesi berikutnya, dan kelas di ruangan;
  - status "Sesi dibuka" hanya bila memang ada sesi `OPEN` (sebelumnya `|| true` membuatnya selalu terbuka);
  - data dummy dihapus (kode `D.203`, kapasitas 40, radius 30 m, jarak 120 m). Baris tanpa data disembunyikan;
  - tombol presensi hanya untuk praktikan dan hanya saat ada sesi `OPEN`.
- **Daftar fallback** ([map-fallback-list.tsx](../src/components/maps/map-fallback-list.tsx)) memakai data per ruangan yang sama.
- Util bersama [class-title.ts](../src/utils/class-title.ts) `formatClassTitle` menggantikan salinan logika judul kelas di form izin dan detail sesi.
- `getLabActivity` di context tidak lagi dipakai peta (dibiarkan, belum dihapus).
- Tidak ada perubahan data, rules, atau backend.

### P3. Detail izin (halaman tinjauan asprak)

Cakupan: hanya halaman tinjauan asprak [praktikan/detail-izin.tsx](../src/app/(main)/praktikan/detail-izin.tsx) (dibuka dari tab Izin asprak). Lokasi file tetap. Halaman detail izin untuk praktikan belum dibuat.

- **Data dummy dihapus:** "Praktikum Fisika Dasar", "Kelas A", "Sesi ke-1", lampiran "Surat Keterangan.pdf", aktor `user-asisten-001`, dan modal pratinjau surat dokter karangan (berisi nama/NIM praktikan asli dengan diagnosa palsu).
- **Identitas:** judul kelas memakai `formatClassTitle` ("Sistem Operasi A1"); baris sesi "Pertemuan N · tanggal" dan jam; baris baru "Diajukan" (waktu pengajuan).
- **Bukti:** baris hanya tampil bila `attachmentName` benar-benar ada (form izin belum mengunggah file).
- **Kategori:** label sesuai kategori (Sakit, Dispensasi, Izin Akademik, Lainnya; sebelumnya `LAINNYA` tampil "Urusan Pribadi") plus teks `aiAnalysis`.
- **Presensi & denda dari data asli:** status dari `getSessionRoster` (belum presensi, hadir tepat waktu, hadir terlambat N menit, izin, tidak hadir); denda dari `fines` beserta statusnya. Teks lama "Potensi denda Rp5.000" diganti penjelasan: disetujui → presensi Izin dan denda belum dibayar dibebaskan; tidak hadir tanpa izin tidak didenda. Peringatan denda pending/lunas memakai `evaluateLeaveActionState`.
- **Alur keputusan:** status tidak lagi diubah sebelum server menjawab. Hasil `reviewLeaveRequest` diperiksa: berhasil → alert sukses; gagal → kotak pesan di halaman memakai `actionError` (sebelumnya alert "Berhasil" muncul walau gagal).
- **Hak akses:** catatan dan tombol Setujui/Tolak hanya untuk asprak atau pengganti sesi itu (`isAsprakAssignedToSession`); asprak lain melihat mode baca dengan keterangan.
- **Sudah diputuskan:** tampil "Ditinjau oleh {nama} · {waktu}" dan catatan asprak (baca saja).
- Tombol kembali jatuh ke `/izin` (sebelumnya `/praktikan/izin`, yang mengalihkan asprak ke beranda).
- **Revisi setelah uji tampilan:**
  - baris Bukti selalu tampil; tanpa lampiran tertulis "Tidak ada lampiran";
  - kartu "Info Presensi & Denda" dihapus, karena sejak P2 izin tidak bisa diajukan setelah presensi;
  - teks hasil AI di bawah badge kategori dihapus (badge sudah cukup);
  - baris Sesi: "Pertemuan N" lalu tanggal di bawahnya (jam dihapus).
- Tidak ada perubahan data, rules, atau backend.

### Verifikasi

Typecheck klien dan server, lint (0 error), test rules emulator (125 lolos), dan test integrasi server lolos. S5 diverifikasi dengan typecheck klien dan lint (0 error).

## 5. Rencana S5: status terlambat konsisten

### Masalah

Praktikan presensi terlambat. Di monitoring presensi asprak tercatat **terlambat**, tetapi di rekap card sesi berlangsung beranda asprak tercatat **tepat waktu**.

### Akar masalah

Server sudah menghitung `isLate` dan `lateMinutes` saat check-in, memakai `gracePeriodMinutes` dari kelas, lalu membuat denda bila terlambat. Namun:

1. **Adapter presensi membuang data server.** Di [session-context.tsx:206-209](../src/context/session-context.tsx#L206-L209), adapter `attendance` hanya menyalin `id`, `sessionId`, `userId`, `recordedAt`, lokasi, dan `method`. Field `isLate`, `lateMinutes`, dan `status` hilang, sehingga setiap layar menghitung sendiri.
2. **Setiap layar memakai aturan berbeda:**

| Layar | Aturan saat ini |
|---|---|
| Beranda asprak `(main)/index.tsx:127-151` | Toleransi tetap 10 menit dari jam mulai |
| Monitoring `(main)/praktikan/monitoring.tsx:143-157` | Toleransi 0 menit; denda tetap Rp5.000 |
| Beranda praktikan `(main)/praktikan/index.tsx:111, 247-255, 281-299` | Toleransi tetap 10 menit |
| Riwayat praktikan `(main)/praktikan/riwayat.tsx:127-144` | Toleransi tetap 10 menit |

Contoh: kelas dengan toleransi 5 menit, praktikan masuk menit ke-7. Server mencatat terlambat dan membuat denda; monitoring menampilkan terlambat (karena toleransi 0), sedangkan beranda asprak menampilkan tepat waktu (karena toleransi 10).

### Rencana perubahan

1. **Adapter presensi** (`session-context.tsx`): sertakan `status`, `isLate`, `lateMinutes` dari dokumen `attendances`. Tambahkan field opsional di tipe `Attendance`.
2. **Hapus perhitungan terlambat lokal** di keempat layar di atas. Semua memakai `record.isLate` dari server.
3. **Denda dari dokumen `fines`**, bukan angka tetap Rp5.000. Gunakan `getStudentFineForSession(sessionId, studentId)` yang sudah ada.
4. **Total peserta dari `rosterSnapshot`** sesi yang dibuka, bukan jumlah semua akun praktikan atau angka 30. Sebelum sesi dibuka, pakai anggota aktif kelas.
5. **Hanya presensi PRESENT** yang dihitung hadir; EXCUSED dihitung izin, ABSENT dihitung tidak hadir.
6. **Hapus data dummy** di beranda asprak sekalian (bersinggungan dengan S1).

**Verifikasi:** presensi terlambat menampilkan status dan denda yang sama di beranda asprak, monitoring, beranda praktikan, dan riwayat praktikan. Tidak ada perubahan rules, backend, atau skema.

## 6. Urutan pengerjaan

1. **Aslab:** A1–A5 selesai.
2. **Fondasi data:** S1 (`courseName`, `roomName`) dan S5 (adapter presensi). P4, P5, A4, dan notifikasi bergantung pada ini.
3. **Asprak:** S4, lalu S2 dan S3.
4. **Praktikan:** P1, P2, P4, P5, lalu P3 dan P6. P7 ditunda.
5. **Tampilan umum:** U1.
6. **Verifikasi** tiap tahap: typecheck, lint, test rules emulator, test integrasi server.

## 7. Keputusan

| # | Pertanyaan | Jawaban |
|---|---|---|
| 1 | Cara menghapus sesi | **Status `CANCELLED`** (dijawab) |
| 2 | "Tampilan UI di tab": tablet (layar lebar) atau tab beranda role tertentu (aslab/asprak)? | **Tablet** (dijawab) |
| 3 | Ada desain acuan untuk P3, P6, S2, S3? Jika tidak, disamakan dengan gaya halaman lain (header batik, card putih, aksen maroon) | **Tidak ada acuan; ikuti gaya yang sudah ada** (dijawab) |
| 4 | "Bubble notif": badge di ikon lonceng dalam aplikasi, atau push notification di HP? | **Ditunda**: notifikasi sedang diselesaikan terpisah, P7 tidak dikerjakan dulu (dijawab) |
| 5 | Hapus kelas yang masih punya sesi SCHEDULED: tolak, atau batalkan sesinya otomatis? | **Tolak** (dijawab) |

## 8. Catatan operasional

- Perubahan `firestore.rules` dipublikasikan manual oleh pemilik proyek, setelah dibandingkan dengan versi aktif di Console. Publish mengganti seluruh rules.
- Perubahan backend butuh restart server di komputer yang menjalankan ngrok (`EXPO_PUBLIC_PAYMENT_API_URL`).
- Commit dan push dilakukan manual oleh pemilik proyek.
- Tidak ada penulisan, deploy, atau seeding ke Firebase produksi dari proses pengerjaan ini.
