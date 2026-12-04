# Labora — Final Database Design Specification

| Metadata | Nilai |
|---|---|
| Versi | 2.0 — Final Design Draft |
| Status | Kontrak target yang disepakati; belum diimplementasikan |
| Database | Cloud Firestore |
| Firebase project | `ppklabsession`, database `(default)` |
| Autentikasi | Firebase Authentication |
| Backend | Express + Firebase Admin SDK |
| Pembayaran | Midtrans |
| Baseline referensi | Commit `31cb809` (`fix/canonical-role-cleanup`); verifikasi integrasi ke `dev` sebelum implementasi |

> **Instruksi untuk Codex:** dokumen ini adalah kontrak desain target, bukan deskripsi schema yang telah aktif. Jangan melakukan penulisan database produksi, deploy, seeding, atau perubahan infrastruktur berdasarkan dokumen ini saja. Ikuti instruksi per tahap. Keputusan bisnis yang masih terbuka pada bagian 13 harus dikonfirmasi, bukan ditentukan diam-diam. Apabila ada ketidaksesuaian antara kode dan kontrak, laporkan dan sesuaikan kode dalam scope tahap yang disetujui.

## 1. Tujuan dan konteks

Labora mengelola praktikum → kelas → pertemuan → presensi, termasuk pengajuan izin, denda keterlambatan, pembayaran, dan notifikasi. `rooms` merupakan master lokasi GPS/Maps, bukan modul reservasi ruangan.

Controlled reset telah dilaporkan selesai: Firestore menyisakan tiga profil `users` dan satu dokumen `push_devices`; Authentication menyisakan Dian (`aslab`), Axel (`asprak`), Argifari (`praktikan`). UID dan akun asli dipertahankan. Backup Firestore telah diuji melalui emulator; pemulihan Auth belum diuji. Tidak ada master praktikum atau histori bisnis yang perlu dimigrasikan berdasarkan laporan reset tersebut. Verifikasi kondisi aktual secara read-only sebelum release; jangan mengulangi reset.

## 2. Prinsip desain

1. Single source of truth: lokasi di `rooms`, aturan efektif presensi di `labs`, jadwal dan pertemuan di `sessions`, token push di `push_devices`.
2. Single session model: tidak ada model jadwal dan sesi yang berjalan paralel setelah cutover.
3. Controlled denormalization: salinan referensi untuk query atau histori diizinkan dengan aturan sinkronisasi yang eksplisit.
4. Immutable snapshot: konfigurasi efektif dan titik GPS disalin saat sesi dibuka, tidak diubah sesudahnya.
5. ID deterministik untuk relasi unik; transaksi atau create-if-absent tetap diperlukan untuk mencegah race condition.
6. Canonical role: `aslab`, `asprak`, `praktikan` saja.
7. Auditability: pertahankan `session_status_logs` untuk transisi sesi dan aktor, termasuk Asprak pengganti jika diizinkan.
8. Soft delete master yang memiliki histori; gunakan `isActive: false`.
9. Backend-authoritative: identitas, otorisasi, presensi, denda dan pembayaran tidak boleh ditentukan sembarang oleh client.
10. Hentikan model legacy hanya setelah seluruh konsumennya dimigrasikan dan pengujian lulus.

### Lima koreksi yang telah disetujui

- Pertahankan audit log sesi.
- Pisahkan status kehadiran dari keterlambatan (`status`, `isLate`, `lateMinutes`).
- Pertahankan kontrak pembayaran Midtrans yang diperlukan, termasuk transaksi aktif, Snap Token, dan idempotensi.
- Snapshot mengurangi pembacaan master, tetapi check-in tetap memvalidasi Auth, profil, membership, sesi, dan duplikasi.
- Hindari rename field/enum tanpa manfaat nyata; pertahankan `aslabId`, `courses.attendanceConfig`, `leave_requests.userId`, `reviewNote`, `LOCATION`, status finansial lowercase.

## 3. Daftar collection target (15 pada V2.1)

| Kategori | Collection | Fungsi | Document ID |
|---|---|---|---|
| Master | `users` | Profil dan role | Auth UID |
| Master | `courses` | Mata praktikum | ID unik stabil |
| Master | `rooms` | Lokasi GPS | ID unik stabil |
| Master | `labs` | Kelas praktikum | ID unik stabil |
| Master | `labMembers` | Keanggotaan | `${labId}_${userId}` |
| Operasional | `sessions` | Jadwal dan pertemuan | ID unik sesi |
| Operasional | `session_qr` | Token QR aktif | ID sesi |
| Operasional | `attendances` | Kehadiran | `${sessionId}_${studentId}` |
| Operasional | `leave_requests` | Izin | ID unik pengajuan |
| Operasional | `fines` | Denda | `${sessionId}_${studentId}` |
| Operasional | `payments` | Transaksi | Midtrans order ID |
| Operasional | `notifications` | Notifikasi in-app | ID unik event/notifikasi |
| Operasional | `session_status_logs` | Audit sesi | ID unik aktivitas |
| Infrastruktur | `push_devices` | Token perangkat | Auth UID |
| Infrastruktur | `push_jobs` | Antrean push | ID unik pekerjaan |

**Total: 5 master + 8 operasional + 2 infrastruktur.** Collection kosong tidak perlu dibuat di Firestore.

## 4. Konvensi data

- R = required saat pembuatan dokumen; O = optional; C = conditional, wajib saat kondisi bisnis terkait terpenuhi.
- ID/referensi: String. ID stabil meskipun nama berubah; contoh ID yang mudah dibaca boleh digunakan untuk input awal.
- Integer: Firestore Number bernilai bulat; nominal uang dalam rupiah, nonnegatif. Koordinat/radius/jarak: Number.
- Waktu aplikasi: String ISO-8601 UTC yang konsisten, contoh `2026-12-08T02:00:00.000Z`; konversi zona waktu hanya untuk tampilan. Waktu otoritatif untuk presensi/pembayaran berasal dari server. Worker menggunakan Number epoch milliseconds.
- Map untuk konfigurasi; Boolean untuk status aktif dan flag. Null hanya pada field yang memperbolehkannya; field opsional yang tidak tersedia dapat dihilangkan.
- Tidak ada foreign key otomatis di Firestore. Aplikasi, backend, dan Rules wajib menjaga referensi, tipe, ownership, dan keunikan.
- Data contoh dalam dokumen ini adalah ilustrasi, bukan seed yang disetujui. Ganti UID placeholder dengan UID Auth asli, koordinat dengan lokasi terverifikasi, dan nilai kebijakan dengan kesepakatan tim.

## 5. Master data

### 5.1 `users/{authUid}`

| Field | Tipe | Ketentuan | Keterangan |
|---|---|---|---|
| `name` | string | R | Nama asli |
| `email` | string | R | Email Auth |
| `role` | string | R | `aslab` / `asprak` / `praktikan` |
| `nim` | string/null | O | NIM |
| `createdAt` | string ISO | R | Waktu profil dibuat |
| `updatedAt` | string ISO | O | Waktu pembaruan |

Document ID = UID Auth; tidak menyimpan password. Pengguna tidak boleh menaikkan role sendiri. Pengelolaan role harus terotorisasi. `id`, `uid`, `expoPushToken` tidak menjadi field target; hentikan dependensi sebelum membersihkannya dari profil existing. Jangan mengganti UID atau menghapus akun utama.

### 5.2 `courses/{courseId}`

| Field | Tipe | Ketentuan | Keterangan |
|---|---|---|---|
| `code` | string | R | Kode unik |
| `name` | string | R | Nama praktikum |
| `totalMeetings` | integer | R | 1–50 |
| `attendanceConfig` | map | O | Default saat membuat kelas |
| `isActive` | boolean | R | Status aktif |
| `createdAt` | string ISO | R | Waktu dibuat |
| `updatedAt` | string ISO | O | Waktu pembaruan |

`attendanceConfig` terdiri dari `gracePeriodMinutes` (integer ≥ 0) dan `lateFineAmount` (integer rupiah ≥ 0). Default disalin saat kelas dibuat; perubahan course tidak otomatis mengubah kelas existing. Jangan mengurangi jumlah pertemuan di bawah nomor pertemuan yang sudah digunakan. Validasi keunikan kode.

Hapus praktikum = soft delete (`isActive: false`, `updatedAt`). Aplikasi menolak penghapusan selama praktikum masih memiliki kelas aktif (Rules mewajibkan course aktif untuk membuat/mengedit kelas) atau sesi berstatus OPEN. Praktikum nonaktif disembunyikan dari daftar; riwayat sesi, presensi, dan denda tetap tersimpan.

Contoh `courses/course-bd`:

```json
{"code":"BD","name":"Basis Data","totalMeetings":8,"attendanceConfig":{"gracePeriodMinutes":15,"lateFineAmount":10000},"isActive":true,"createdAt":"2026-12-03T00:00:00.000Z"}
```

### 5.3 `rooms/{roomId}`

| Field | Tipe | Ketentuan | Keterangan |
|---|---|---|---|
| `name` | string | R | Nama lokasi |
| `building` | string | R | Gedung |
| `address` | string | O | Detail alamat |
| `latitude` | number | R | -90 sampai 90 |
| `longitude` | number | R | -180 sampai 180 |
| `radiusMeters` | number | R | > 0 |
| `capacity` | integer | O | Kapasitas |
| `isActive` | boolean | R | Status aktif |
| `createdAt` | string ISO | R | Waktu dibuat |
| `updatedAt` | string ISO | O | Waktu pembaruan |

Kombinasi nama dan gedung unik. Kelas baru hanya menunjuk lokasi aktif. Perubahan lokasi tidak mengubah snapshot sesi yang sudah dibuka. Lokasi yang memiliki histori tidak dihapus fisik. Batas atas radius pada baseline Rules adalah 100000 meter; pertahankan pengamanan tersebut kecuali ada keputusan baru.

Contoh `rooms/room-lab-a` (koordinat ilustratif, bukan lokasi terverifikasi):

```json
{"name":"Laboratorium A","building":"Gedung Laboratorium","latitude":-7.05,"longitude":110.44,"radiusMeters":30,"isActive":true,"createdAt":"2026-12-03T00:00:00.000Z"}
```

### 5.4 `labs/{labId}`

| Field | Tipe | Ketentuan | Keterangan |
|---|---|---|---|
| `courseId` | string | R | Referensi course |
| `roomId` | string | R | Referensi room |
| `name` | string | R | Nama kelas saja, contoh A1 |
| `aslabId` | string | R | UID Aslab pembuat |
| `attendanceConfig` | map | R | Aturan efektif kelas |
| `capacity` | integer | O | Kapasitas kelas |
| `description` | string | O | Deskripsi |
| `isActive` | boolean | R | Status aktif |
| `createdAt` | string ISO | R | Waktu dibuat |
| `updatedAt` | string ISO | O | Waktu pembaruan |

`attendanceConfig`: `gracePeriodMinutes` dan `lateFineAmount`, integer nonnegatif. Nama kelas unik dalam satu course; UI membentuk label lengkap dari course dan kelas. `aslabId` adalah pembuat, bukan kepemilikan akses eksklusif. Lokasi hanya bersumber dari `rooms`. Hentikan mirror `location`, `building`, `latitude`, `longitude`, `radius`, `radiusMeters`, `code` setelah konsumen dimigrasikan.

Hapus kelas = soft delete (`isActive: false`, `updatedAt`). Aplikasi menolak penghapusan selama kelas masih memiliki sesi `SCHEDULED` atau `OPEN`; sesi terjadwal dibatalkan dulu lewat `POST /api/sessions/cancel`. Sesi `CLOSED` dan `CANCELLED` tidak menghalangi, dan riwayatnya tetap tersimpan.

Contoh `labs/lab-bd-a1`:

```json
{"courseId":"course-bd","roomId":"room-lab-a","name":"A1","aslabId":"UID_DIAN","attendanceConfig":{"gracePeriodMinutes":15,"lateFineAmount":10000},"isActive":true,"createdAt":"2026-12-03T00:00:00.000Z"}
```

### 5.5 `labMembers/{labId}_{userId}`

| Field | Tipe | Ketentuan | Keterangan |
|---|---|---|---|
| `labId` | string | R | ID kelas |
| `userId` | string | R | UID pengguna |
| `role` | string | R | `asprak` / `praktikan` |
| `isActive` | boolean | R | Status keanggotaan |
| `assignedAt` | string ISO | R | Waktu penempatan |
| `removedAt` | string ISO/null | O | Waktu penonaktifan |

Role membership harus sama dengan profil. Tidak ada membership Aslab. Satu membership per pasangan kelas dan pengguna. Perpindahan dilakukan atomik: nonaktifkan yang lama dan buat/aktifkan yang baru. Jangan mengubah atribusi histori presensi, izin, denda. Non-member tidak boleh mengikuti sesi baru. Roster historis mengikuti bagian 13.

Contoh dua dokumen dengan ID `lab-bd-a1_UID_AXEL` dan `lab-bd-a1_UID_ARGIFARI`:

```json
{"labId":"lab-bd-a1","userId":"UID_AXEL","role":"asprak","isActive":true,"assignedAt":"2026-12-03T00:00:00.000Z","removedAt":null}
```

```json
{"labId":"lab-bd-a1","userId":"UID_ARGIFARI","role":"praktikan","isActive":true,"assignedAt":"2026-12-03T00:00:00.000Z","removedAt":null}
```

## 6. Data operasional

### 6.1 `sessions/{sessionId}`

| Field | Tipe | Ketentuan | Keterangan |
|---|---|---|---|
| `labId` | string | R | ID kelas |
| `courseId` | string | R | ID course untuk query |
| `roomId` | string | R | ID lokasi untuk query |
| `asprakId` | string | R | UID Asprak yang ditugaskan |
| `substituteAsprakId` | string/null | O | UID Asprak pengganti yang ditunjuk Aslab |
| `sessionNumber` | integer | R | Nomor pertemuan |
| `title` | string | O | Topik khusus |
| `startAt` | string ISO | R | Mulai terjadwal |
| `endAt` | string ISO | R | Selesai terjadwal |
| `status` | string | R | SCHEDULED / OPEN / CLOSED / CANCELLED |
| `cancelledAt` | string ISO | C | Saat dibatalkan (hanya CANCELLED) |
| `cancelledBy` | string | C | UID Aslab yang membatalkan (hanya CANCELLED) |
| `openedAt` | string ISO | C | Saat dibuka |
| `openedBy` | string | C | UID pembuka |
| `closedAt` | string ISO | C | Saat ditutup |
| `closedBy` | string | C | UID penutup |
| `snapshot` | map | C | Wajib untuk OPEN dan CLOSED |
| `rosterSnapshot` | array<string> | C | UID Praktikan aktif saat sesi dibuka, immutable |
| `createdAt` | string ISO | R | Waktu dibuat |
| `updatedAt` | string ISO | O | Waktu pembaruan |

Snapshot:

| Field | Tipe |
|---|---|
| `gracePeriodMinutes` | integer |
| `lateFineAmount` | integer |
| `latitude` | number |
| `longitude` | number |
| `radiusMeters` | number |

- Status hanya maju `SCHEDULED → OPEN → CLOSED`, atau `SCHEDULED → CANCELLED` untuk soft delete. Sesi baru SCHEDULED, tanpa snapshot.
- `endAt > startAt`; nomor pertemuan 1..totalMeetings; pasangan labId/sessionNumber unik. Asprak harus terotorisasi pada kelas.
- Saat buka, baca kelas/lokasi aktif dan validasi referensi; bentuk snapshot, ubah status, isi openedAt/openedBy dan buat audit log secara atomik. Snapshot immutable setelah OPEN.
- Sinkronisasi `roomId` dari kelas hanya untuk sesi SCHEDULED. OPEN/CLOSED mempertahankan lokasi dan konfigurasi historis. Jangan mengubah atribusi histori.
- Penutupan menyimpan aktor/waktu dan audit log, serta menyelesaikan ketidakhadiran sesuai kebijakan roster yang disepakati.
- Penghapusan sesi terjadwal memeriksa dependensi. Jangan menghapus sesi berhistori secara fisik.
- **Soft delete sesi (V2.2):** `POST /api/sessions/cancel` dengan body `{sessionId}`. Hanya Aslab, hanya sesi `SCHEDULED`, dan ditolak bila sudah ada presensi, denda, atau pengajuan izin yang belum `REJECTED`. Backend mengubah status menjadi `CANCELLED`, mengisi `cancelledAt`/`cancelledBy`/`updatedAt`/`lastUpdatedBy`, dan menulis `session_status_logs` (`SCHEDULED → CANCELLED`) dalam satu transaksi. Dokumen tidak dihapus fisik.
- Sesi `CANCELLED` tidak ditampilkan di aplikasi, tidak dihitung dalam pemeriksaan bentrok ruangan, tidak dapat dibuka, dan tidak menerima pengajuan izin baru (endpoint izin hanya menerima sesi `SCHEDULED`/`OPEN` yang `endAt`-nya belum lewat, `startAt`-nya paling lambat 7 hari ke depan, dan praktikan belum memiliki presensi selain `ABSENT` di sesi itu). Penjadwalan ulang dengan `labId`/`sessionNumber` yang sama menimpa dokumen `CANCELLED` sehingga field pembatalan hilang.
- Kandidat bentrok pada lokasi sama memenuhi `existing.startAt < proposed.endAt && existing.endAt > proposed.startAt`. Query harus mencakup sesi yang mulai sebelum rentang tetapi masih berlangsung. Jika larangan bentrok diwajibkan, gunakan mekanisme atomik untuk mencegah race condition. Backend menolak bentrok secara atomik sesuai bagian 13.
- Hentikan `assistantId`, `classId`, `scheduleId`, `configSnapshot`, `geofenceSnapshot` setelah semua pembaca/penulis disesuaikan. `asprakId` adalah field penugasan tunggal; aktor aktual disimpan terpisah.

Contoh `sessions/lab-bd-a1_p1` sebelum dibuka:

```json
{"labId":"lab-bd-a1","courseId":"course-bd","roomId":"room-lab-a","asprakId":"UID_AXEL","sessionNumber":1,"startAt":"2026-12-08T02:00:00.000Z","endAt":"2026-12-08T04:00:00.000Z","status":"SCHEDULED","createdAt":"2026-12-03T00:00:00.000Z"}
```

Field tambahan ketika OPEN (dihasilkan aplikasi/backend, bukan input manual):

```json
{"status":"OPEN","openedAt":"2026-12-08T02:00:00.000Z","openedBy":"UID_AXEL","rosterSnapshot":["UID_ARGIFARI"],"snapshot":{"gracePeriodMinutes":15,"lateFineAmount":10000,"latitude":-7.05,"longitude":110.44,"radiusMeters":30}}
```

### QR presensi V2.1

Jadwal baru dan perubahan jadwal harus memiliki `startAt` setelah waktu server dan `endAt` setelah `startAt`. Asprak hanya dapat membuka sesi, dan Praktikan hanya dapat check-in, pada rentang `startAt <= sekarang < endAt`. Waktu disimpan sebagai ISO UTC dan form jadwal memakai WIB.

Express memeriksa sesi kedaluwarsa saat startup dan setiap 30 detik. Sesi OPEN ditutup lewat transaksi finalisasi yang sama dengan penutupan manual. Sesi SCHEDULED yang terlewat menjadi CANCELLED tanpa membuat ABSENT atau denda. Audit mencatat aktor `system`. Izin PENDING tetap dapat ditinjau. Sebelum menjalankan versi backend ini pada Firebase utama, terapkan indeks `sessions(status, endAt)` dan tunggu sampai siap. Sesi OPEN lama tanpa roster historis yang valid perlu diperiksa manual.

`session_qr/{sessionId}` memiliki lima field string wajib: `sessionId`, `labId`, `token`, `issuedBy` (UID) dan `issuedAt` (ISO UTC). Token berisi 32 byte acak dalam base64url. Backend menghapus dokumen QR dalam transaksi penutupan sesi. Lookup langsung tidak memerlukan composite index.

| Endpoint | Akses sesi OPEN | Perilaku |
|---|---|---|
| `POST /api/sessions/qr/generate` | Asprak utama atau pengganti yang masih aktif di kelas | Body `{sessionId}`. Membuat token pertama atau mengembalikan token aktif. |
| `POST /api/sessions/qr/regenerate` | Asprak utama atau pengganti yang masih aktif di kelas | Body `{sessionId}`. Mengganti token dan membatalkan token sebelumnya. |
| `GET /api/sessions/qr/:sessionId` | Aslab atau Asprak yang memenuhi syarat di atas | Membaca token aktif, atau 404 jika token belum dibuat. |

Ketiga endpoint memakai Firebase ID Token dan mengembalikan `{sessionId, token, issuedAt}` dengan `Cache-Control: no-store`. Rules mengizinkan get sesuai scope di atas dan melarang list serta seluruh penulisan klien. QR tidak berotasi otomatis.

`POST /api/attendance/check-in` menerima `{sessionId, qrToken, latitude, longitude, accuracy?}`. Backend memvalidasi QR, geofence snapshot, roster, keanggotaan aktif dan duplikasi dalam transaksi presensi. Status, waktu check-in, nominal denda dan UID berasal dari server. Presensi baru menyimpan `method: "QR_LOCATION"` tanpa token QR. Histori LOCATION tetap terbaca. Presensi manual, scan simulasi, dan fallback GPS-only tidak tersedia.

### 6.2 `attendances/{sessionId}_{studentId}`

| Field | Tipe | Ketentuan | Keterangan |
|---|---|---|---|
| `sessionId` | string | R | ID sesi |
| `labId` | string | R | ID kelas |
| `studentId` | string | R | UID Praktikan |
| `status` | string | R | PRESENT / EXCUSED / ABSENT |
| `isLate` | boolean | R | Keterlambatan |
| `lateMinutes` | integer | R | Menit terlambat |
| `checkedInAt` | string ISO/null | C | Waktu check-in |
| `latitude` | number | C | Lokasi GPS |
| `longitude` | number | C | Lokasi GPS |
| `accuracy` | number/null | O | Akurasi GPS |
| `distanceMeters` | number | C | Jarak ke titik sesi |
| `method` | string | C | QR_LOCATION untuk presensi baru. Histori LOCATION tetap terbaca. |
| `leaveRequestId` | string | O | Referensi izin |
| `createdAt` | string ISO | O | Waktu dibuat |
| `updatedAt` | string ISO | O | Waktu pembaruan |

| Kondisi | status | isLate | lateMinutes |
|---|---|---|---|
| Hadir tepat waktu | PRESENT | false | 0 |
| Hadir terlambat | PRESENT | true | Sesuai kebijakan |
| Izin tanpa check-in | EXCUSED | false | 0 |
| Tidak hadir | ABSENT | false | 0 |

Jika check-in terlambat kemudian berubah menjadi EXCUSED, pertahankan metadata check-in asli untuk histori; waiver denda mengikuti kebijakan pembayaran. ABSENT direpresentasikan eksplisit setelah sesi ditutup berdasarkan roster yang berlaku, menggunakan roster historis yang diambil saat sesi dibuka.

Backend memvalidasi Auth, profil/role, keanggotaan aktif sesuai kebijakan, status sesi, konfigurasi snapshot, GPS, dan keberadaan presensi. Gunakan waktu server untuk check-in. Presensi dan denda ditulis atomik; ID deterministik tidak menggantikan transaksi/create-if-absent. Praktikan tidak boleh menentukan sendiri status, nominal atau waktu. GPS client dan backend memakai snapshot yang sama. Jangan mengklaim koordinat GPS client membuktikan lokasi fisik tanpa keterbatasan (spoofing/akurasi).

Contoh presensi terlambat (mengasumsikan menit terlambat dihitung setelah toleransi; belum menjadi kebijakan final):

```json
{"sessionId":"lab-bd-a1_p1","labId":"lab-bd-a1","studentId":"UID_ARGIFARI","status":"PRESENT","isLate":true,"lateMinutes":7,"checkedInAt":"2026-12-08T02:22:00.000Z","latitude":-7.05,"longitude":110.44,"accuracy":8,"distanceMeters":12,"method":"QR_LOCATION"}
```

### 6.3 `leave_requests/{requestId}`

| Field | Tipe | Ketentuan |
|---|---|---|
| `sessionId` | string | R |
| `labId` | string | R |
| `userId` | string | R |
| `userName` | string | O |
| `userEmail` | string | O |
| `category` | string | R |
| `reason` | string | R |
| `attachmentName` | string | O |
| `sentiment` | string | O |
| `aiAnalysis` | string | O |
| `status` | string | R |
| `submittedAt` | string ISO | R |
| `reviewedBy` | string | C |
| `reviewedByName` | string | O |
| `reviewNote` | string | O |
| `reviewedAt` | string ISO | C |

Kategori: `SAKIT`, `DISPENSASI`, `IZIN_AKADEMIK`, `LAINNYA`. Status: `PENDING → APPROVED / REJECTED`.

Lampiran opsional dikirim sebagai `multipart/form-data` melalui endpoint pengajuan yang sama. Field `data` berisi JSON izin dan `attachment` berisi PDF, JPEG atau PNG hingga 5 MiB. Metadata opsional di `leave_requests` adalah `attachmentName` (string), `attachmentPath` (string), `attachmentMimeType` (string) dan `attachmentSize` (integer byte). Data lama dapat memiliki nama tanpa file asli. Review tidak dapat mengubah metadata lampiran.

Atur `FIREBASE_STORAGE_BUCKET` di backend memakai nama bucket Firebase yang sudah diprovisikan, tanpa `gs://`, lalu restart Express. Gunakan identitas server existing yang punya izin baca, tulis dan hapus objek. Pastikan objek `leave-attachments/` privat di IAM Cloud Storage dan Security Rules Storage, termasuk tidak adanya aturan wildcard klien yang mengizinkan akses ke prefix ini. Klien membuka objek melalui `GET /api/attendance/leave-requests/:requestId/attachment` dengan Firebase ID Token. Akses untuk pemilik dan Asprak yang ditugaskan serta masih aktif di kelas. Aslab tidak diberi akses lampiran.

Backend mencoba menghapus lampiran ketika transaksi gagal dan Firestore tidak menunjuk objek tersebut. Jika proses terhenti atau cleanup gagal, cocokkan objek lama di prefix `leave-attachments/` dengan `attachmentPath` sebelum menghapus objek yatim. Jangan menerapkan lifecycle delete ke seluruh prefix karena dapat menghapus lampiran aktif.

Pengajuan baru melalui `POST /api/attendance/leave-requests` dengan Firebase ID Token dan body `{sessionId, reason, category, sentiment?, aiAnalysis?}`. Backend memeriksa membership aktif dan status aktual `SCHEDULED` atau `OPEN`, kemudian menyimpan satu izin per Praktikan–sesi dalam transaksi. Izin lama tetap menggunakan ID asal dan ikut diperiksa untuk mencegah duplikasi. Klien Firestore tidak dapat membuat izin langsung. Asprak yang berwenang tetap dapat meninjau izin `PENDING` setelah sesi `CLOSED`.

Pengaju harus berhak mengikuti sesi. Review dilakukan Asprak yang berwenang; AI hanya bahan pertimbangan. Persetujuan menghasilkan/memperbarui presensi EXCUSED, menjaga metadata check-in, dan mengubah denda unpaid yang memenuhi syarat menjadi waived. Denda pending harus direkonsiliasi; paid tidak otomatis direfund. Status izin, presensi, denda terkait dijaga konsisten dan atomik apabila memungkinkan. Penolakan tidak mengubah presensi/denda yang sah. Pertahankan nama `userId` dan `reviewNote`.

### 6.4 `fines/{sessionId}_{studentId}`

| Field | Tipe | Ketentuan |
|---|---|---|
| `sessionId` | string | R |
| `labId` | string | R |
| `studentId` | string | R |
| `amount` | integer rupiah | R |
| `reason` | string | R |
| `status` | string | R |
| `activePaymentId` | string | C |
| `createdAt` | string ISO | R |
| `paidAt` | string ISO | C |
| `waivedAt` | string ISO | C |
| `updatedAt` | string ISO | O |

Status lowercase: `unpaid`, `pending`, `paid`, `waived`. Satu denda keterlambatan per Praktikan per sesi; nominal berasal dari snapshot, bukan input client. Jangan membuat denda jika nominal nol. Backend/approval terotorisasi mengelola status. `activePaymentId` hanya selama transaksi aktif; paid/waived tidak dapat memulai transaksi baru. Denda tidak boleh dibayar dua kali.

Contoh:

```json
{"sessionId":"lab-bd-a1_p1","labId":"lab-bd-a1","studentId":"UID_ARGIFARI","amount":10000,"reason":"Keterlambatan presensi","status":"unpaid","createdAt":"2026-12-08T02:22:00.000Z"}
```

### 6.5 `payments/{orderId}`

| Field | Tipe | Ketentuan |
|---|---|---|
| `orderId` | string | R |
| `fineId` | string | R |
| `studentId` | string | R |
| `amount` | integer rupiah | R |
| `status` | string | R |
| `provider` | string (`midtrans`) | R |
| `snapToken` | string | C |
| `redirectUrl` | string | C |
| `transactionId` | string | O |
| `paymentType` | string | O |
| `createdAt` | string ISO | R |
| `updatedAt` | string ISO | O |
| `settledAt` | string ISO | C |
| `failedAt` | string ISO | C |

Status internal lowercase: `pending`, `success`, `failed`. Satu fine dapat memiliki beberapa percobaan payment, tetapi hanya satu penyelesaian kewajiban. Backend memeriksa identitas, ownership, nominal, status fine; gunakan kembali transaksi aktif yang valid atau buat order unik. ID dokumen = orderId. Pertahankan Snap Token dan redirect URL untuk melanjutkan pembayaran. Verifikasi autentisitas serta isi webhook, tangani webhook berulang secara idempotent; payment success dan fine paid konsisten. Payment failed melepaskan activePaymentId hanya bila masih merujuk transaksi tersebut. Jangan mengizinkan callback client menentukan status finansial. Jangan menyimpan kredensial Midtrans di Firestore. Pertahankan lifecycle dan konfigurasi integrasi yang telah bekerja.

### 6.6 `notifications/{notificationId}`

| Field | Tipe | Ketentuan |
|---|---|---|
| `userId` | string | R |
| `title` | string | R |
| `body` | string | R |
| `type` | string | R |
| `data` | map | O |
| `isRead` | boolean | R |
| `createdAt` | string ISO | R |

Jenis existing: `fine_created`, `payment_success`, `payment_failed`; jenis sesi/izin mengikuti kebutuhan implementasi dan enum konsisten. `targetRoute` dapat disimpan dalam `data`. Hanya penerima membaca dan mengubah isRead; isi dan penerima ditentukan sistem. Event diproses ulang tanpa duplikasi notifikasi.

### 6.7 `session_status_logs/{logId}`

| Field | Tipe | Ketentuan |
|---|---|---|
| `sessionId` | string | R |
| `previousStatus` | string | R |
| `newStatus` | string | R |
| `changedBy` | string | R |
| `changedByName` | string | O |
| `isSubstitute` | boolean | R |
| `changedAt` | string ISO | R |

Contoh:

```json
{"sessionId":"lab-bd-a1_p1","previousStatus":"SCHEDULED","newStatus":"OPEN","changedBy":"UID_AXEL","changedByName":"Axel","isSubstitute":false,"changedAt":"2026-12-08T02:00:00.000Z"}
```

Log transisi sah dibuat atomik bersama perubahan status, immutable terhadap pengguna biasa. Sistem menentukan aktor dan isSubstitute berdasarkan penugasan dan otorisasi. Audit log bukan pengganti status terkini di sessions. Otorisasi Asprak pengganti mengikuti bagian 13.

## 7. Infrastruktur

### 7.1 `push_devices/{authUid}`

| Field | Tipe | Ketentuan |
|---|---|---|
| `token` | string | R |

Token Expo aktif per pengguna, diperbarui melalui registrasi perangkat. Tidak boleh dibaca pengguna lain. Tangani token invalid sesuai respons push. Tidak diisi manual atau disalin ke profil sebagai sumber utama. Multi-device di luar scope.

### 7.2 `push_jobs/{jobId}`

| Field | Tipe | Ketentuan |
|---|---|---|
| `userId` | string | R |
| `title` | string | R |
| `body` | string | R |
| `data` | map | O |
| `state` | string | R |
| `attempts` | integer | R |
| `nextAt` | number epoch ms/null | C |
| `ticketId` | string | O |
| `sentToken` | string | O |
| `sentAt` | number epoch ms | O |
| `error` | string | O |

State: `queued`, `receipt`, `delivered`, `failed`, `skipped`, `unconfirmed`. Dikelola backend/worker, tidak dimanipulasi pengguna. Pertahankan retry, receipt, deduplikasi dan batas percobaan. Metadata token sementara hanya untuk pengiriman dan receipt; bersihkan ketika tidak diperlukan. Retensi terminal mengikuti kebijakan yang disepakati; jangan mengarang durasi baru. Job menunjuk pengguna, bukan foreign key wajib ke dokumen perangkat yang mungkin sudah hilang.

## 8. Relasi dan kardinalitas

```mermaid
erDiagram
    courses ||--o{ labs : courseId
    rooms ||--o{ labs : roomId
    users ||--o{ labs : aslabId
    users ||--o{ labMembers : userId
    labs ||--o{ labMembers : labId
    labs ||--o{ sessions : labId
    courses ||--o{ sessions : courseId
    rooms ||--o{ sessions : roomId
    users ||--o{ sessions : asprakId
    sessions ||--o{ attendances : sessionId
    users ||--o{ attendances : studentId
    sessions ||--o{ leave_requests : sessionId
    users ||--o{ leave_requests : userId
    sessions ||--o{ fines : sessionId
    users ||--o{ fines : studentId
    fines ||--o{ payments : fineId
    sessions ||--o{ session_status_logs : sessionId
    users ||--o{ notifications : userId
    users ||--o| push_devices : authUid
    users ||--o{ push_jobs : userId
```

Referensi turunan seperti `labId` pada presensi, izin dan denda, `studentId` pada payment, `openedBy`/`closedBy` pada sesi, dan `changedBy` pada log juga harus valid. Diagram menunjukkan relasi utama, bukan seluruh referensi. Firestore tidak menerapkan kardinalitas atau cascade delete otomatis. Cegah hard delete master yang sudah dirujuk histori.

## 9. Alur bisnis dan batas transaksi

| Alur | Pembacaan/validasi | Penulisan dan invariant |
|---|---|---|
| Master | Auth, role, course/room aktif | Aslab membuat course, room, lab, membership; ID dan referensi konsisten |
| Penjadwalan | Kelas, course, room, Asprak, nomor pertemuan, interval waktu | Satu sessions berstatus SCHEDULED; tidak menulis schedules/classes |
| Buka sesi | Aktor berwenang, SCHEDULED, master dan konfigurasi valid | Atomik: status OPEN + snapshot + openedAt/openedBy + log |
| Check-in | Auth, role, membership, sesi OPEN, snapshot, waktu server, GPS, presensi sebelumnya | Atomik: attendance + fine jika terlambat dan nominal > 0; tidak menulis attendance legacy |
| Izin | Pengaju dan pemeriksa berwenang, status PENDING, kondisi fine/payment | Review; APPROVED menghasilkan EXCUSED dan waiver jika memenuhi syarat; jangan mengabaikan pending payment; notif |
| Pembayaran | Ownership fine, nominal, status, activePaymentId, validitas webhook | Backend mengelola order/Snap; payment success dan fine paid konsisten; retry idempotent |
| Tutup sesi | Aktor berwenang, OPEN, roster sesuai kebijakan | CLOSED + closedAt/closedBy + audit log; snapshot tetap; rekap ABSENT sesuai kebijakan |
| Push | Event dan penerima terverifikasi | Notification/job yang diperlukan; retry dan receipt sesuai kontrak worker |

Operasi eksternal Midtrans/Expo tidak menjadi bagian dari transaksi atomik Firestore. Pertahankan mekanisme rekonsiliasi, retry, dan idempotensi yang diperlukan; jangan mengklaim transaksi Firestore menjamin atomisitas lintas layanan.

## 10. Kandidat index dan query

| Collection | Field | Tujuan |
|---|---|---|
| sessions | roomId, startAt | Jadwal lokasi dan kandidat bentrok |
| sessions | labId, startAt | Jadwal kelas |
| sessions | asprakId, startAt | Jadwal Asprak |
| labMembers | userId, isActive | Daftar kelas pengguna |
| labMembers | labId, role, isActive | Roster kelas |
| attendances | studentId, checkedInAt | Histori check-in Praktikan |
| attendances | sessionId, status | Rekap kehadiran |
| leave_requests | sessionId, status | Pengelolaan izin |
| leave_requests | userId, submittedAt | Histori izin |
| fines | studentId, status | Tagihan |
| fines | labId, createdAt | Rekap kelas |
| payments | fineId, createdAt | Percobaan pembayaran |
| notifications | userId, createdAt | Notifikasi |
| session_status_logs | sessionId, changedAt | Audit sesi |
| push_jobs | state, nextAt | Antrean worker |

Daftar ini kandidat, bukan file index siap deploy. Tentukan filter dan arah pengurutan dari query aktual. Tidak semua kombinasi memerlukan composite index. Query berurutan menurut checkedInAt tidak boleh menyebabkan ABSENT/EXCUSED hilang dari rekap; sesuaikan query dengan tujuan layar.

Praktikan membaca membership sendiri lalu sesi kelas yang diikuti (query `in` sesuai batas Firestore dan Rules). Asprak membaca sesi yang ditugaskan dan roster terkait. Aslab membaca master yang diperlukan serta sesi per kelas/lokasi dan rentang waktu. Query client harus dapat dibuktikan aman oleh Rules; Rules bukan filter hasil. Check-in tetap membutuhkan lebih dari sekadar membaca satu dokumen sesi.

## 11. Matriks otorisasi target

| Collection | Aslab | Asprak | Praktikan | Backend |
|---|---|---|---|---|
| users | Kelola sesuai otorisasi | Baca profil terkait | Profil sendiri | Operasi terotorisasi |
| courses | Kelola | Baca terkait | Baca terkait | Validasi |
| rooms | Kelola | Baca | Baca | Validasi |
| labs | Kelola | Baca kelas terkait | Baca kelas terkait | Validasi |
| labMembers | Kelola | Baca roster terkait | Baca sendiri | Validasi |
| sessions | Kelola jadwal | Buka/tutup terkait | Baca terkait | Validasi |
| attendances | Baca rekap | Baca/proses terotorisasi | Baca sendiri | Tulis presensi |
| leave_requests | Baca rekap | Review terkait | Ajukan/baca sendiri | Proses terotorisasi |
| fines | Baca rekap | Baca terkait sesuai kebutuhan | Baca sendiri | Kelola status |
| payments | Baca rekap yang diperlukan | Tidak langsung | Baca sendiri | Kelola transaksi |
| notifications | Milik sendiri | Milik sendiri | Milik sendiri | Buat notifikasi |
| session_status_logs | Baca | Baca terkait | Tidak langsung | Catat audit |
| push_devices | Registrasi token sendiri | Sama | Sama | Kelola pengiriman |
| push_jobs | Tidak langsung | Tidak langsung | Tidak langsung | Kelola worker |

Rules target memvalidasi field, tipe, role, ownership, referensi, transisi status, dan immutable snapshot. Pengguna tidak boleh membuat status transaksi atau presensi secara bebas. Pengguna boleh mengubah isRead notifikasi sendiri, bukan payload atau penerima. Jangan memberi privilege hanya karena UID atau role dikirim oleh client. Firebase Admin SDK melewati Rules; backend wajib memverifikasi Firebase ID token dan otorisasi independen. Jangan menyimpan credential atau token sensitif di log, fixture, atau repository.

## 12. Model legacy yang dihentikan

| Legacy | Pengganti |
|---|---|
| classes | labs |
| schedules | sessions |
| attendance | attendances |
| permissions | leave_requests |
| status_logs | session_status_logs |

`session_status_logs` **tetap dipertahankan**. Hentikan semua pembacaan, penulisan, listener, dual-write, fallback, mapper, query dan Rules legacy hanya setelah konsumen aktif dimigrasikan. Tidak ada fallback data dummy yang boleh ditampilkan sebagai data nyata saat database kosong. Jangan menghapus fitur bisnis yang masih dibutuhkan hanya untuk memenuhi jumlah collection.

## 13. Keputusan bisnis final

- **Terlambat:** backend menghitung deadline dari `startAt + snapshot.gracePeriodMinutes`. Tepat pada deadline masih tepat waktu. Setelah deadline, `lateMinutes = Math.max(0, Math.ceil((checkedInAtMs - deadlineMs) / 60000))`. Waktu check-in berasal dari server. Nominal denda tetap berasal dari snapshot.
- **Roster:** saat dibuka, backend menyimpan `rosterSnapshot` berisi UID Praktikan aktif yang terverifikasi. Check-in mensyaratkan roster dan membership aktif. Penutupan menulis ABSENT hanya bagi anggota roster tanpa dokumen presensi. PRESENT dan EXCUSED tetap utuh. Izin yang disetujui dapat mengoreksi ABSENT menjadi EXCUSED. Sesi dengan roster di atas 450 ditolak saat dibuka agar penutupan muat dalam transaksi.
- **Presensi:** V2.1 mewajibkan QR aktif dan validasi geofence. Tidak ada presensi manual.
- **Pengganti:** Aslab dapat memilih satu Asprak aktif dari kelas sebagai `substituteAsprakId`. Asprak utama dan pengganti diverifikasi saat transisi. `asprakId` tetap menunjuk penanggung jawab, sementara `openedBy`, `closedBy`, dan `session_status_logs.isSubstitute` mencatat aktor aktual.
- **Bentrok:** pembuatan, edit, dan perpindahan ruangan menolak overlap dengan `existing.startAt < proposed.endAt && existing.endAt > proposed.startAt`. Jadwal bersebelahan diizinkan. Sesi yang sama dikecualikan saat edit. Backend mengunci jadwal per ruang melalui transaksi dan perubahan `rooms.scheduleRevision`, field internal yang tidak dapat ditulis oleh klien.

## 14. Rencana implementasi dan checkpoint

Gunakan satu branch `refactor/database-schema-v2` dari `dev` yang sudah memuat perubahan baseline `31cb809` (atau perubahan ekuivalen jika squash merge, diverifikasi isi diff). Commit terpisah per tahap. Jangan merge perubahan parsial yang membuat frontend, backend dan Rules tidak kompatibel.

| Tahap | Scope | Commit yang direncanakan |
|---|---|---|
| 1 | Baseline, simpan kontrak ini, buat `docs/database-v2-implementation-plan.md`, pemetaan dependensi, baseline test, identifikasi keputusan terbuka | `docs(database): tetapkan kontrak skema database v2` |
| 2 | Normalisasi lima master, TypeScript, native/web services, bulk import, Maps, Rules terkait; adapter sementara bila diperlukan | `refactor(database): normalisasi master data labora` |
| 3 | Single session model, snapshot, penugasan dan aktor, audit, penjadwalan, sinkronisasi roomId; migrasi pembaca/penulis jadwal | `refactor(session): unifikasi model jadwal dan snapshot sesi` |
| 4 | Presensi tunggal, izin, waiver, payment, notifikasi/push; migrasi konsumen operasional | `refactor(database): integrasikan presensi izin denda dan pembayaran v2` |
| 5 | Hapus dependensi legacy yang terbukti tidak dipakai, Rules/index aktual, cold start kosong, regression test, sinkronisasi dokumentasi | `refactor(database): finalisasi rules indexes dan hapus model legacy` |
| 6 | Review diff, push branch dan siapkan PR ke dev, release/rollback checklist, panduan pengisian manual | PR setelah pengujian; tidak merge/deploy otomatis |

Urutan dependensi teknis boleh disesuaikan dan dicatat dalam implementation plan tanpa mengubah kontrak bisnis. Tiap tahap melaporkan branch, commit, file terdampak, hasil test aktual, blocker, dan adapter sementara. Jangan melanjutkan tahap yang bergantung pada keputusan bisnis belum disepakati. Baseline test yang gagal harus dilaporkan dan ditangani secara terukur; jangan menyatakan lulus tanpa bukti.

### Batasan pengembangan

- Pengujian development menggunakan emulator terisolasi dengan fixture lokal, bukan akun/kredensial produksi. Pastikan project/host target emulator sebelum setiap skrip yang menulis data.
- Firebase utama tidak di-reset ulang, tidak diisi seed, dan tidak diubah selama refactor.
- Jangan deploy Rules/index hingga release disetujui. Pertahankan UID dan role tiga akun utama.
- Jangan mengubah Ngrok, Midtrans, Firebase project, service account, kredensial, atau infrastruktur di luar scope.
- Jangan commit `.env`, credential, token, backup, atau file sementara. Pertahankan UI/UX dan fungsi existing, kecuali perubahan yang diperlukan model data.
- Uji pemulihan/rollback terhadap versi data dan kode; rollback Rules saja belum tentu cukup setelah schema berubah.

## 15. Acceptance criteria

- [ ] Hanya tiga role canonical digunakan; UID Auth tetap sama.
- [ ] Seluruh fitur aktif memakai 15 collection target V2.1; lima model legacy tidak digunakan.
- [ ] Jadwal dan pertemuan bersumber dari sessions; penugasan memakai asprakId saja.
- [ ] Lokasi efektif bersumber dari rooms; aturan efektif berasal dari labs.
- [ ] Snapshot terbentuk atomik dan tidak dapat berubah setelah OPEN; audit log tersedia dan benar.
- [ ] Transisi sesi ilegal, manipulasi snapshot, dan role escalation ditolak.
- [ ] Non-member dan presensi ganda ditolak; check-in dan fine konsisten secara atomik.
- [ ] Rekap PRESENT/EXCUSED/ABSENT dan keterlambatan konsisten; perpindahan anggota tidak merusak histori.
- [ ] Izin APPROVED terintegrasi dengan presensi dan waiver; pending/paid direkonsiliasi tanpa refund otomatis.
- [ ] Pembayaran mempertahankan Snap dan transaksi aktif; percobaan gagal, retry, dan webhook berulang tidak menyebabkan double payment.
- [ ] Notifikasi dan push worker tidak mengalami regresi; metadata token ditangani dengan aman.
- [ ] Tidak ada data dummy tersamar pada cold start database kosong.
- [ ] TypeScript, ESLint, unit tests, backend integration, Rules Emulator, verify-all, serta pemeriksaan referensi legacy dijalankan; hasil aktual dilaporkan.
- [ ] Dokumentasi schema, types, services, backend, Rules dan indexes konsisten.
- [ ] Pengujian fisik Maps/GPS, presensi, izin, Midtrans Sandbox dan push perangkat selesai sebelum menyatakan E2E final lulus. Automated tests bukan bukti uji perangkat fisik.

## 16. Release dan pengisian manual

Setelah PR disetujui dan di-merge, verifikasi commit dev lokal, backup terbaru dan kesiapan rollback. Deploy Firestore Rules/index yang sesuai versi aplikasi setelah persetujuan eksplisit. Restart backend dan Expo menggunakan kode terbaru. Pastikan semua anggota memakai versi yang sama; jangan mengubah konfigurasi Ngrok/Midtrans yang sudah bekerja.

Urutan input master:

1. `users`: pertahankan Dian (aslab), Axel (asprak), Argifari (praktikan). Validasi field target dan tangani field legacy pada profil existing setelah konsumen dipastikan tidak bergantung padanya; jangan membuat akun ulang.
2. `courses`: kode, nama, totalMeetings, default attendanceConfig jika diperlukan, status aktif, waktu.
3. `rooms`: nama/gedung lokasi, koordinat aktual, radius dan status aktif.
4. `labs`: courseId dan roomId yang valid, nama kelas, UID Aslab pembuat, konfigurasi efektif dan status aktif.
5. `labMembers`: ID deterministik, labId, userId, role, status aktif dan waktu penempatan.

Master diisi oleh kelompok secara manual setelah implementasi dan Rules target siap. Nama praktikum, kelas, koordinat, radius, toleransi, nominal denda, dan membership diputuskan kelompok. Jadwal dibuat melalui aplikasi; sesi dibuka/ditutup melalui aktor berwenang. Jangan mengisi histori presensi, izin, fine, payment, audit log, notification, atau push job palsu. Pertahankan push_devices existing selama valid; token baru dikelola aplikasi.

## 17. Status kontrak dan acuan

### Validasi field master

Rules mewajibkan `rooms.isActive` (boolean), `rooms.createdAt` (string ISO), dan `labMembers.assignedAt` (string ISO) pada pembuatan dan perubahan dokumen. Form ruangan dan alur penempatan atau transfer anggota menulis field tersebut. Dokumen ruangan yang belum lengkap tidak dipakai untuk Maps dan snapshot sesi. Periksa ruangan dan membership lama sebelum deployment, lalu lengkapi nilai yang bisa diverifikasi. Field waktu historis memerlukan sumber yang dapat dibuktikan.

### Cold start Android dengan Firebase Emulator

Gunakan USB debugging, Android SDK, dan terminal dari root project. Mode ini memakai APK dengan ID aplikasi terpisah, project `demo-labora`, serta backend yang hanya membuka port loopback. Biarkan APK reguler tertutup selama uji. Gunakan checkout yang direktori `android/`-nya belum dibuat. Jika direktori itu sudah ada, gunakan salinan lokal terpisah yang membawa working tree agar hasil native build reguler tetap aman.

1. Mulai Auth dan Firestore Emulator tanpa impor data. Tunggu Emulator UI siap di `http://127.0.0.1:4001`.

   ```powershell
   firebase emulators:start --only auth,firestore --project demo-labora
   ```

2. Di terminal kedua, dari root project, build backend. Jalankan hasil build dengan working directory sementara agar `dotenv` tidak mengambil `server/.env`.

   ```powershell
   npm --prefix server run build
   if ($LASTEXITCODE -ne 0) { throw 'Build backend gagal' }
   $laboraEntry = (Resolve-Path server/dist/index.js).Path
   $laboraRunDir = Join-Path ([IO.Path]::GetTempPath()) ('labora-emu-' + [guid]::NewGuid())
   New-Item -ItemType Directory -Path $laboraRunDir | Out-Null
   $env:FIREBASE_PROJECT_ID = 'demo-labora'
   $env:LABORA_COLD_START = '1'
   $env:GCLOUD_PROJECT = 'demo-labora'
   $env:FIRESTORE_EMULATOR_HOST = '127.0.0.1:8080'
   $env:FIREBASE_AUTH_EMULATOR_HOST = '127.0.0.1:9099'
   $env:PUSH_NOTIFICATIONS_ENABLED = 'false'
   $env:HOST = '127.0.0.1'
   $env:PORT = '4002'
   foreach ($laboraVar in @('FIREBASE_CONFIG', 'GOOGLE_APPLICATION_CREDENTIALS',
       'FIREBASE_CLIENT_EMAIL', 'FIREBASE_PRIVATE_KEY', 'DOTENV_CONFIG_PATH',
       'MIDTRANS_SERVER_KEY', 'MIDTRANS_SIGNATURE_SECRET_KEY')) {
     Remove-Item "Env:$laboraVar" -ErrorAction SilentlyContinue
   }
   Push-Location $laboraRunDir
   try { node $laboraEntry } finally { Pop-Location }
   ```

3. Di terminal ketiga, set konfigurasi proses dan buat descriptor Android dummy di direktori sementara. Jalankan perintah dari root project.

   ```powershell
   $env:EXPO_NO_DOTENV = '1'
   $env:EXPO_PUBLIC_LABORA_EMULATOR = '1'
   $env:EXPO_PUBLIC_FIREBASE_PROJECT_ID = 'demo-labora'
   $env:EXPO_PUBLIC_FIREBASE_API_KEY = 'demo-key'
   $env:EXPO_PUBLIC_PAYMENT_API_URL = 'http://127.0.0.1:4002'
   $env:GOOGLE_SERVICES_JSON = Join-Path ([IO.Path]::GetTempPath()) ('labora-demo-' + [guid]::NewGuid() + '.json')
   @{
     project_info = @{ project_number = '123456789012'; project_id = 'demo-labora' }
     client = @(@{
       client_info = @{
         mobilesdk_app_id = '1:123456789012:android:abcdef0123456789'
         android_client_info = @{ package_name = 'com.dianberlianhutasoit.labsessionmanager.emulator' }
       }
       api_key = @(@{ current_key = 'demo-key' })
     })
     configuration_version = '1'
   } | ConvertTo-Json -Depth 8 | Set-Content -Encoding ascii -LiteralPath $env:GOOGLE_SERVICES_JSON
   adb devices
   foreach ($laboraPort in 8080, 8081, 9099, 4002) {
     adb reverse "tcp:$laboraPort" "tcp:$laboraPort"
     if ($LASTEXITCODE -ne 0) { throw "ADB reverse gagal untuk port $laboraPort" }
   }
   npx expo run:android --device --no-bundler
   if ($LASTEXITCODE -eq 0) { npx expo start --dev-client --localhost --clear }
   ```

4. Buka **Labora Emulator** di HP. Untuk uji login dan empty state setelah login, buat akun uji di Auth Emulator UI, lalu buat profil `users/{authUid}` di Firestore Emulator UI dengan email uji, nama, role resmi, dan `createdAt` string ISO. Ulangi untuk tiap role. Biarkan collection bisnis kosong. Pastikan daftar kelas, jadwal, presensi, dan tagihan tidak menampilkan data contoh. Catat layar, role, dan log apabila ada error. Akun dan profil uji hanya berlaku pada instance emulator ini.

5. Setelah selesai, tutup Expo, backend dan emulator. Jika APK reguler perlu digunakan kembali, buka terminal baru dengan environment reguler. Direktori native hasil build demo hanya digunakan untuk APK uji.

### Cutover pada Tahap 5

- Alur aktif menggunakan 15 koleksi: `users`, `courses`, `rooms`, `labs`, `labMembers`, `sessions`, `attendances`, `leave_requests`, `fines`, `payments`, `notifications`, `session_status_logs`, `session_qr`, `push_devices`, dan `push_jobs`.
- Jadwal ketiga role berasal dari `sessions`. Aslab dapat membaca seluruh sesi, Asprak memakai filter `asprakId`, dan Praktikan membaca sesi per kelas dengan keanggotaan aktif. Praktikan dengan presensi milik sendiri masih dapat membaca detail sesi untuk konteks tagihan historis.
- Nama kelas dan jadwal pada model tampilan berasal dari proyeksi data V2. `classes`, `schedules`, `attendance`, `permissions`, dan `status_logs` sudah keluar dari akses runtime dan aturan Firestore. Nama lama masih dapat muncul pada pengujian penolakan atau dokumentasi migrasi.
- Pembukaan sesi menyimpan snapshot dan audit log dalam transaksi yang sama. GPS client dan backend membaca snapshot tersebut. Perubahan ruangan setelah sesi dibuka hanya memengaruhi sesi berikutnya.
- `firestore.indexes.json` mencantumkan indeks untuk filter `labMembers(userId, isActive)` dan `payments(studentId, fineId)`. `firebase.json` menunjuk ke file indeks dan rules yang sama dengan acuan repository.
- Rules memakai role dari profil Firestore. Backend memverifikasi identitas dan otorisasi domain sebelum menggunakan Admin SDK. Presensi PRESENT, pembuatan denda, lifecycle pembayaran, dan antrean push dikelola backend.
- Keputusan final pada bagian 13 berlaku. Uji emulator membuktikan otorisasi dan kontrak data. GPS fisik, kamera, transaksi Sandbox aktual dan push ke perangkat memerlukan uji perangkat atau layanan tersendiri.

Spesifikasi ini mengemas draf V2 dan lima koreksi yang disepakati dalam diskusi. Field/enum baru, penghapusan mirror, dan penghentian legacy adalah target refactor, bukan sesuatu yang diasumsikan sudah didukung oleh Rules aktif. Baseline teknis: [docs/database-schema.md pada commit 31cb809](https://github.com/dianberlianhutasoit/lab-session-manager/blob/31cb809/docs/database-schema.md). Jangan menyatakan baseline sudah terintegrasi ke dev tanpa verifikasi.

Catatan pengemasan: rencana implementasi mengikuti enam tahap yang terakhir disepakati (normalisasi master sebelum unifikasi sesi, dengan adapter bila diperlukan). Penjelasan keterbatasan transaksi lintas layanan, query Rules, dan kasus roster/GPS dicantumkan untuk mencegah interpretasi implementasi yang keliru; tidak menetapkan kebijakan bisnis baru. Dokumen ini belum merupakan hasil audit ulang seluruh kode atau bukti pengujian.
