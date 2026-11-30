# Catatan Integrasi Database & Evaluasi Alur Praktikan / Asisten

Dokumen ini merangkum pembaruan alur presensi, monitoring, dan pengajuan izin yang telah diubah dari data *hardcode* UI menjadi 100% terhubung ke database (Firestore / `SessionContext`), serta daftar keterbatasan dan catatan teknis untuk pengembangan selanjutnya.

---

## 1. Rincian Pembaruan File

### A. Layar Monitoring Presensi (`src/app/(main)/praktikan/monitoring.tsx`)
- **Penghapusan Hardcode:** Menghapus seluruh array data statis `BASE_STUDENTS` (36 data sampel).
- **Integrasi Database:** Daftar mahasiswa kini diambil murni dari data pengguna riil:
  ```ts
  const realPraktikan = users.filter((u) => u.role === "praktikan");
  ```
- **Penentuan Status Dinamis:** Status setiap mahasiswa dicocokkan langsung dengan tabel `attendance` dan `leaveRequests` berdasarkan `sessionId`:
  - **Hadir:** Tercatat sebelum atau tepat waktu jadwal mulai (`schedule.startTime`).
  - **Terlambat:** Waktu presensi melewati batas jam mulai jadwal sesi (denda Rp5.000 otomatis tercatat).
  - **Izin:** Mahasiswa memiliki catatan permohonan izin pada sesi terkait.
  - **Belum Presensi:** Belum melakukan presensi dan tidak mengajukan izin.
- **Statistik & Progres Riil:** Kotak statistik (*Total, Hadir, Terlambat, Izin, Belum Presensi*) dan persentase *progress bar* dihitung murni dari hasil agregasi data database.

### B. Layar Daftar Pengajuan Izin (`src/app/(main)/praktikan/izin.tsx`)
- **Penghapusan Hardcode:** Menghapus seluruh array sampel `INITIAL_SAMPLE_LEAVES` (19 data sampel).
- **Integrasi Database:** Menggunakan data permohonan izin dari `leaveRequests` (`useSessionContext`).
- **Relasi Entitas Terpadu:**
  - Nama dan NIM mahasiswa diambil melalui pencocokan `users` berdasarkan `req.userId`.
  - Mata kuliah dan nama kelas diambil melalui pencocokan `sessions`, `schedules`, dan `classes`.
- **Badge Tab Dinamis:** Angka penghitung pada tab *Pending*, *Disetujui*, dan *Ditolak* mencerminkan jumlah aktual dokumen di database.

### C. Layar Detail Pengajuan Izin (`src/app/(main)/praktikan/detail-izin.tsx`)
- **Penghapusan Hardcode:** Menghapus pemetaan fallback `SAMPLE_DETAILS_MAP`.
- **Pengambilan Data Riil:** Mengambil dokumen izin langsung dari `leaveRequests.find(l => l.id === id)`.
- **Status Kehadiran & Potensi Denda:** Memeriksa apakah mahasiswa yang bersangkutan sudah melakukan presensi di sesi tersebut melalui data `attendance`. Jika belum hadir dan izin belum disetujui, potensi denda ditampilkan Rp5.000.
- **Penyimpanan Keputusan Langsung:** Tombol **Setujui** dan **Tolak** memanggil fungsi `reviewLeaveRequest()`, yang langsung memperbarui status dan catatan asisten di Firestore.
- **Handling Not Found:** Menyediakan tampilan penanganan khusus dengan tombol kembali jika ID pengajuan izin tidak ditemukan di database.

### D. Seed Data Awal & Offline Cache (`src/data/dummy.ts`)
- Memperbarui data pengguna dengan 10 praktikan riil lengkap beserta NIM valid (`2204200123` s/d `2204200160`).
- Menyediakan riwayat presensi dan permohonan izin realistis yang terdistribusi ke dalam status *Pending*, *Disetujui*, dan *Ditolak* agar aplikasi dapat diuji optimal baik secara daring maupun luring.

---

## 2. Daftar Masalah, Keterbatasan Data, & Rekomendasi Pengembangan

Berikut adalah poin-poin keterbatasan arsitektur data saat ini serta rekomendasi solusi untuk pengembangan ke depan:

### 1. Jumlah Mahasiswa Mengikuti Data Aktual Database
- **Kondisi Saat Ini:** Sebelumnya UI menampilkan simulasi 36 praktikan secara statis. Setelah dihubungkan 100% ke database, jumlah mahasiswa yang muncul pada layar monitoring adalah jumlah praktikan yang benar-benar tersimpan di tabel `users` (saat ini tersedia 10 akun praktikan).
- **Rekomendasi:** Untuk pengujian beban penuh (misal 36–40 mahasiswa per kelas), tambahkan data akun baru ber-role `praktikan` ke koleksi `users` di Firestore.

### 2. Ketiadaan Tabel Relasi Enrollment Kelas (`class_enrollments`)
- **Kondisi Saat Ini:** Skema database saat ini belum memiliki tabel relasi pendaftaran kelas (*enrollment*) antara mahasiswa dan kelas praktikum tertentu. Akibatnya, sistem menganggap semua akun ber-role `praktikan` terdaftar di seluruh kelas praktikum.
- **Rekomendasi:** Tambahkan koleksi baru `class_enrollments` dengan struktur:
  ```ts
  interface ClassEnrollment {
    id: string;
    classId: string;
    studentId: string;
    enrolledAt: string;
  }
  ```
  Dengan tabel ini, monitoring presensi dapat difilter hanya untuk mahasiswa yang mengambil kelas praktikum tersebut.

### 3. Penyimpanan Berkas Lampiran Izin (*Cloud Storage*)
- **Kondisi Saat Ini:** Field `attachmentName` pada `leaveRequests` hanya menyimpan nama teks dokumen pendukung (contoh: `Surat Dokter.pdf`). Modal pratinjau surat saat ini masih merender lembaran simulasi berdasarkan nama dokumen tersebut.
- **Rekomendasi:** Integrasikan Firebase Cloud Storage untuk menyimpan berkas asli (PDF / JPG / PNG) yang diunggah mahasiswa dari aplikasi mobile, lalu simpan tautan unduhan publik pada field `attachmentUrl`.

### 4. Ketergantungan Format Jam Mulai Jadwal
- **Kondisi Saat Ini:** Status *Terlambat* dihitung otomatis dengan membandingkan timestamp presensi mahasiswa (`recordedAt`) terhadap jam mulai sesi (`schedule.startTime` format `HH:mm`).
- **Catatan:** Pastikan setiap pembuatan jadwal praktikum selalu menyertakan format jam yang valid (`HH:mm`) agar kalkulasi keterlambatan dan pengenaan denda berjalan presisi tanpa memicu fallback status *Hadir*.
