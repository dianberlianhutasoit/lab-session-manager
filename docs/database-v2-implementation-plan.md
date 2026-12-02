# Rencana implementasi database Labora V2

Kontrak bisnis dan schema target ada di [database-schema-v2.md](database-schema-v2.md). Baseline adalah `31cb809`, yang mencakup standardisasi role `084b008`. Baseline sudah masuk ke `dev` lokal melalui fast-forward. Instruksi kerja terbaru menggunakan `dev` langsung tanpa branch baru dan tanpa push parsial. Alur branch contoh di bagian 14 spesifikasi tidak berlaku untuk pengerjaan ini.

## Peta perubahan dan dependensi

| Area | File atau modul yang perlu ditinjau | Dependensi dan dampak |
| --- | --- | --- |
| Profil dan master | `src/types/index.ts`, `src/context/auth-context*.tsx`, `src/features/aslab/aslab-firestore.ts`, `aslab-context.tsx`, `types.ts`, form master Aslab | Auth UID dan role canonical dipertahankan. Normalisasi serializer dan mapper di native/web sebelum menghentikan field profil legacy. Validasi keunikan course, room, dan kelas dengan proteksi race sesuai kontrak. |
| Bulk dan Maps/GPS | `src/features/aslab/bulk-import-utils.ts`, `src/app/(aslab)/bulk.tsx`, `src/context/session-context.tsx`, `src/utils/attendance-location.ts`, layar Maps dan presensi | Master room aktif menjadi sumber lokasi. Pertahankan adapter baca mirror selama konsumen lama masih ada. Bulk anggota tetap memakai `labId`. |
| Penjadwalan dan sesi | `src/context/session-context.tsx`, `src/services/firestore-service*.ts`, `src/features/asprak/services/session-snapshot-service*.ts`, form dan layar jadwal Aslab/Asprak/Praktikan | Bergantung pada course, kelas, room dan assignment yang valid. Pindahkan pembacaan dan penulisan jadwal ke `sessions`. Satukan snapshot serta simpan aktor dan audit log secara atomik sebelum melepas field jadwal/snapshot lama. |
| Presensi dan izin | `server/src/attendance/`, `src/features/presensi/`, riwayat dan monitoring Praktikan/Asprak | Check-in memakai snapshot dan waktu server. Izin menjaga atribusi, metadata check-in dan waiver. Selesaikan kontrak `reviewNote` versus nama legacy `reviewerNote` dari pembaca sampai Rules. Rekap ABSENT menunggu keputusan roster. |
| Pembayaran dan push | `server/src/payments/`, `server/src/notifications/`, `src/features/payment/`, `src/features/notifications/` | Bergantung pada presensi, fine, ownership dan event yang konsisten. Pertahankan order ID, Snap Token, redirect, retry, receipt dan deduplikasi; verifikasi `provider` pada skema target tanpa mengganti konfigurasi Midtrans. |
| Rules, query dan cutover | `firestore.rules`, `firebase.json`, `scripts/test-firestore-rules-emulator.js`, `scripts/verify-all.js`, `server/test/`, fixture di `src/data/dummy.ts` dan `src/features/presensi/seed-sprint4.ts` | Rules dan query harus kompatibel di tiap tahap. Tentukan index dari query aktual. Lepas dual-write, listener, permissive fallback, dan fixture UI hanya setelah konsumen pengganti teruji, termasuk cold start kosong. |

## Tahapan dan acceptance criteria

| Tahap | Hasil yang diterima |
| --- | --- |
| 1. Baseline dan kontrak | Kedua commit baseline menjadi ancestor HEAD. Spesifikasi tersedia utuh, gap dan keputusan dicatat, hasil tes baseline dicatat. Commit tahap ini hanya dokumentasi. |
| 2. Normalisasi master | Tiga role tetap resmi dan UID tidak berubah. Course, room, lab, membership memenuhi tipe, referensi aktif, validasi nama/kode unik, dan soft delete yang disepakati. Native/web dan Bulk 1 memakai room yang sama. Bulk anggota tetap bekerja. Maps membaca lokasi room; adapter sementara tercatat. |
| 3. Model sesi tunggal | Journey jadwal membaca/menulis `sessions` sebagai sumber utama. Buka dan tutup tervalidasi, aktor tepat, snapshot tidak berubah setelah OPEN, audit atomik. Nomor sesi unik dan batas pertemuan teruji. Cabang kebijakan pengganti, bentrok, dan roster tidak diubah sebelum disetujui. |
| 4. Presensi, izin, finansial dan push | Non-member dan duplikasi ditolak; presensi dan fine konsisten. Approval izin mempertahankan histori, menangani unpaid/pending/paid sesuai kontrak. Sandbox retry/webhook tetap idempotent. Notifikasi dan push lolos regresi. |
| 5. Cutover legacy | Tidak ada konsumen aktif untuk `classes`, `schedules`, `attendance`, `permissions`, atau `status_logs`. `session_status_logs` tetap tersedia. Cold start kosong tidak menampilkan fixture sebagai data nyata. Rules dan index cocok dengan query; hasil tes dan daftar adapter yang dilepas dicatat. |
| 6. Review dan rilis | Seluruh tahap telah diuji sebelum push. Siapkan review tim, urutan rollout, backup/rollback, panduan input master dan uji perangkat Maps/GPS, Midtrans Sandbox, serta push. Deploy menunggu persetujuan tersendiri. |

Seluruh test yang menulis data berjalan dengan project emulator `demo-labora` dan fixture lokal. Pengembangan tidak menulis ke `ppklabsession`, melakukan seed, atau mengubah konfigurasi layanan.

Baseline pada `31cb809`: TypeScript, unit test backend, dan integrasi backend lulus. Rules Emulator 109/109 dan verify-all 82/82. ESLint 0 error dengan 3 warning UI yang sudah ada. Hasil ini memverifikasi baseline sebelum refactor V2. Pengujian perangkat fisik masih berada pada tahap review dan rilis.

## Keputusan bisnis yang perlu disetujui

| Topik | Baseline dan dampak | Pilihan untuk tim |
| --- | --- | --- |
| `lateMinutes` | Backend memakai `startAt + grace`, tepat di batas masih on time, selisih positif dibulatkan ke atas. Perubahan akan memengaruhi tampilan dan pemicu denda. | Kunci acuan `startAt`/aktual buka, inklusivitas batas, menit sejak awal/setelah toleransi, pembulatan dan cutoff check-in. Opsi perubahan minimum adalah mempertahankan perhitungan backend kecuali tim memilih berbeda. |
| Roster historis dan ABSENT | Dashboard dapat menyimpulkan ABSENT untuk tampilan. V2 membutuhkan representasi historis yang tidak berubah ketika anggota pindah atau aktif kembali. | Tetapkan batas waktu roster, perilaku transfer saat OPEN, snapshot versus rekonstruksi, serta momen materialisasi ABSENT dan koreksi izin. Jika butuh schema tambahan, review kontrak dahulu. |
| Presensi manual | Marker/jalur `MANUAL` ada di kode lama. Jalur check-in backend saat ini memvalidasi GPS. | Putuskan apakah manual diperlukan, siapa berwenang, alasan dan audit, serta kondisi pengecualian lokasi. Tunda perluasan otorisasi sampai disepakati. |
| Asprak pengganti | Log mendukung `isSubstitute`; jalur Rules aktif memeriksa assignment pembuka/penutup. | Pilih tetap assignment-only, atau delegasi eksplisit dengan batas waktu dan audit. Pisahkan UID aktor aktual dari UID penugasan. |
| Bentrok jadwal | Kontrak memberi rumus overlap tetapi belum menetapkan penolakan. | Pilih peringatan atau blokir per dimensi room/kelas/Asprak. Jika blokir, sepakati mekanisme atomik dan tes paralel. Pertemuan yang hanya bersinggungan di batas mengikuti rumus kontrak. |
