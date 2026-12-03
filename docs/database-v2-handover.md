# Handover Database V2 Labora

## Versi dan status

Branch rilis adalah `dev`. Baseline kontrak Tahap 1 adalah `465ba11`, dan commit implementasi final adalah `d17f458`. Saat verifikasi sebelum publikasi, `origin/dev` berada di `d043b43` tanpa commit remote yang belum terintegrasi. Gunakan `git status --short --branch` dan `git rev-list --left-right --count origin/dev...dev` setelah fetch untuk membaca posisi terbaru.

V2.1 memakai 15 collection. Jadwal dan siklus sesi ditulis oleh Express setelah otorisasi Firebase. Backend mengunci jadwal per ruangan dan menyimpan roster, snapshot serta audit log saat buka. Saat tutup, backend menulis ABSENT dan status CLOSED dalam transaksi yang sama. Rules menolak penulisan langsung untuk jadwal, transisi, audit log, dan presensi PRESENT. Pembayaran dan push tetap memakai kontrak yang sama.

Pengujian perangkat masih perlu dilakukan. Pengujian integrasi memakai Auth dan Firestore Emulator serta mock Midtrans dan Expo Push.

TypeScript dan `git diff --check` lulus. ESLint melaporkan 0 error dan 3 warning existing. Verifikasi frontend Aslab lulus 37/37, PAY-08 lulus, `verify-all` lulus 82/82, dan Rules Emulator lulus 116/116. Unit dan integrasi backend lulus, termasuk overlap dan persaingan jadwal, pengganti terotorisasi, snapshot roster, finalisasi ABSENT, koreksi izin, webhook berulang, serta antrean push. Pemeriksaan referensi runtime tidak menemukan akses ke lima collection lama maupun impor dummy.

## Skema dan input manual

Bagian 5 sampai 7 dari [spesifikasi V2](database-schema-v2.md#5-master-data) memuat semua field, tipe, kewajiban, dan contoh dokumen. Gunakan 15 collection berikut. Nilai waktu yang dimasukkan sebagai string ISO menggunakan contoh `2026-12-03T09:00:00.000Z`.

| Urutan | Collection dan ID | Isi |
|---|---|---|
| 1 | `users/{authUid}` | `name`, `email`, `role`, `createdAt` berupa string. Pertahankan UID Dian `aslab`, Axel `asprak`, dan Argifari `praktikan`. `nim` dapat berupa string atau null. |
| 2 | `courses/{courseId}` | `code`, `name`, `createdAt` berupa string, `totalMeetings` integer 1–50, `isActive` boolean. `attendanceConfig` opsional. |
| 3 | `rooms/{roomId}` | `name`, `building`, `createdAt` berupa string. `latitude`, `longitude`, `radiusMeters` angka, `isActive` boolean. `scheduleRevision` ditulis backend. |
| 4 | `labs/{labId}` | `name` seperti A1, `courseId`, `roomId`, `aslabId`, `createdAt` berupa string. `isActive` boolean dan `attendanceConfig` map berisi `gracePeriodMinutes` dan `lateFineAmount` integer nonnegatif. |
| 5 | `labMembers/{labId}_{userId}` | `labId`, `userId`, `role`, `assignedAt` string, `isActive` boolean. Role mengikuti profil Asprak atau Praktikan. |

Masukkan master melalui **Firestore Database → Data** setelah persetujuan rilis. Konfirmasi nama kelas, koordinat aktual, radius, toleransi, denda, dan membership sebelum input. Pertahankan UID Auth. Buat jadwal dari aplikasi agar pemeriksaan overlap dijalankan.

| Collection operasional atau sistem | ID dan isi utama |
|---|---|
| `sessions` | `{labId}_p{sessionNumber}`. Relasi kelas, praktikum, ruangan dan penugasan berupa string, nomor pertemuan integer, waktu ISO dan status string. `substituteAsprakId` opsional berupa string/null. `snapshot` map konfigurasi/GPS dan `rosterSnapshot` array UID dibentuk saat buka. |
| `session_qr` | ID sesi. `sessionId`, `labId`, `token`, `issuedBy` dan `issuedAt` berupa string. Dibuat backend untuk sesi OPEN. |
| `attendances` | `{sessionId}_{studentId}`. Relasi UID dan sesi, status PRESENT/EXCUSED/ABSENT, `isLate` boolean dan `lateMinutes` integer. Metadata check-in QR_LOCATION (histori LOCATION tetap terbaca) dan izin tersimpan sesuai status. |
| `leave_requests` | ID pengajuan. Relasi sesi, kelas dan UID `userId` string, alasan, kategori, status, waktu pengajuan, metadata review opsional. |
| `fines`, `payments` | ID denda deterministik dan ID pembayaran `orderId`. Relasi string, nominal angka, status lowercase, metadata pembayaran dan Snap sesuai lifecycle. |
| `notifications` | ID event, penerima dan tipe string, judul, isi, waktu, penanda dibaca boolean, data map opsional. |
| `session_status_logs` | `{sessionId}_open` atau `{sessionId}_close`. Status asal/tujuan, UID dan waktu aktor, `isSubstitute` boolean. |
| `push_devices`, `push_jobs` | UID Auth dan ID pekerjaan deduplikasi. Token string pada perangkat, status dan metadata retry/receipt pada job. |

Sesi, presensi, histori izin, pembayaran, notifikasi dan push dihasilkan lewat alur aplikasi atau backend.

## Cold start Android

Panduan [cold start Android](database-schema-v2.md#cold-start-android-dengan-firebase-emulator) berisi blok PowerShell untuk tiga terminal. Jalankan Auth/Firestore Emulator dengan `firebase emulators:start --only auth,firestore --project demo-labora`, Express dengan guard `LABORA_COLD_START=1` pada port loopback 4002, dan APK debug **Labora Emulator** melalui `adb reverse` dengan Metro localhost. Buat profil uji hanya di emulator. Setelah login tiap role, periksa empty state dengan semua collection bisnis kosong. APK emulator dan APK reguler memiliki ID berbeda.

## Rilis setelah persetujuan

1. Tetapkan hash yang dipakai seluruh tim. Hentikan penulisan aplikasi dan worker saat cutover. Cadangkan Firestore di luar repository, uji pemulihan di emulator, dan catat versi rules, indexes, backend serta APK yang aktif. Periksa profil, master lama, job push dan transaksi pending sebelum mengubah data.
2. Dari checkout yang sudah disepakati, verifikasi target lalu terapkan indeks. Tunggu status **Enabled** untuk indeks baru. Terapkan rules setelah field master yang perlu dilengkapi sudah diverifikasi.

   ```powershell
   firebase projects:list
   firebase deploy --only firestore:indexes --project ppklabsession
   firebase deploy --only firestore:rules --project ppklabsession
   ```

3. Dari root project, jalankan Express dengan konfigurasi existing. Untuk pengembangan perangkat gunakan terminal terpisah untuk backend, tunnel, dan Metro.

   ```powershell
   # Terminal Express
   Set-Location server
   npm run build
   npm start

   # Terminal Ngrok, gunakan tunnel yang sudah dikonfigurasi
   ngrok start --all

   # Terminal Expo, dari root project
   npx expo start --dev-client --lan
   ```

   Jika konfigurasi existing selama ini memakai `ngrok http 4000`, gunakan perintah itu dengan opsi domain yang sudah disepakati. Pastikan URL publik tetap cocok dengan `EXPO_PUBLIC_PAYMENT_API_URL` dan webhook Midtrans existing. Periksa endpoint `/health` dari HP sebelum login. Gunakan terminal reguler tanpa variabel dari sesi emulator.

## Checklist E2E

- **Dian:** login sebagai Aslab. Buat atau tinjau course, ruangan, kelas dan keanggotaan. Buat dua jadwal bersebelahan, coba jadwal overlap dan perpindahan ke ruang dengan slot terpakai. Verifikasi bahwa penunjukan pengganti hanya menawarkan Asprak aktif kelas. Periksa rekap finansial.
- **Axel:** login sebagai Asprak. Buka sesi yang ditugaskan, periksa snapshot dan audit aktor, lalu tutup. Periksa PRESENT, EXCUSED dan ABSENT. Uji pengganti dengan akun uji Asprak aktif kedua pada lingkungan pengujian. Verifikasi bahwa akun lain tidak dapat menutup sesi. Setujui izin yang sah dan verifikasi status presensi serta waiver sesuai status pembayaran.
- **Argifari:** cek daftar kosong sebelum master tersedia. Setelah jadwal dibuat, uji GPS dari dalam dan luar radius, presensi tepat waktu dan terlambat, serta percobaan duplikat. Ajukan izin. Bayar denda melalui Midtrans Sandbox dari tagihan baru, periksa Snap, webhook, status tagihan, dan riwayat. Izinkan notifikasi dan verifikasi banner push saat aplikasi di latar belakang beserta tujuan ketika diketuk.

## Hal yang perlu diperiksa sebelum rilis

- Sesi OPEN yang dibuat sebelum V2 dan tidak memiliki roster tepercaya perlu diselesaikan sebelum cutover. Backend menolak membuat ABSENT dari roster yang tidak bisa dibuktikan. Jangan merekonstruksi roster historis dari membership terkini.
- Backend membatasi roster baru sampai 450 untuk menjaga penutupan tetap atomik. Jika kelas yang akan dirilis melebihi batas ini, diperlukan strategi finalisasi tersendiri sebelum membuka kelas tersebut.
- Verifikasi cold start Android, GPS fisik, transaksi Midtrans Sandbox, dan Expo/FCM pada perangkat. Jika ada layar QR yang masih dipakai untuk menampilkan sesi, pastikan alur check-in tetap meminta GPS.

## Sinkronisasi UI QR V2.1

Akbar menghubungkan tampilan QR ke `generateSessionQr`, `getSessionQr` dan `regenerateSessionQr`, lalu merender token mentah sebagai isi QR. Simpan token hanya pada state layar, bersihkan saat modal ditutup atau sesi berubah, dan hindari logging. Uji scan, regenerate dan penutupan di perangkat. Rilis backend, Rules dan UI QR bersamaan karena build lama belum mengirim token wajib. [Kontrak API V2.1](database-schema-v2.md#qr-presensi-v21)

## Rollback

Hentikan input dan worker, lalu catat perubahan sejak snapshot. Jika belum ada penulisan V2, pulihkan APK/backend serta rules dan indeks kompatibel yang telah dicatat. Jika sudah ada penulisan V2, ekspor selisih terlebih dahulu dan verifikasi di emulator apakah versi lama dapat membacanya. Pulihkan data hanya dengan persetujuan dan dengan rencana rekonsiliasi. Periksa status pembayaran langsung di dashboard Midtrans sebelum mengoreksi histori finansial. Periksa job push dan receipt sebelum worker diaktifkan kembali.
