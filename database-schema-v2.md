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

## 3. Daftar collection target (14)

| Kategori | Collection | Fungsi | Document ID |
|---|---|---|---|
| Master | `users` | Profil dan role | Auth UID |
| Master | `courses` | Mata praktikum | ID unik stabil |
| Master | `rooms` | Lokasi GPS | ID unik stabil |
| Master | `labs` | Kelas praktikum | ID unik stabil |
| Master | `labMembers` | Keanggotaan | `${labId}_${userId}` |
| Operasional | `sessions` | Jadwal dan pertemuan | ID unik sesi |
| Operasional | `attendances` | Kehadiran | `${sessionId}_${studentId}` |
| Operasional | `leave_requests` | Izin | ID unik pengajuan |
| Operasional | `fines` | Denda | `${sessionId}_${studentId}` |
| Operasional | `payments` | Transaksi | Midtrans order ID |
| Operasional | `notifications` | Notifikasi in-app | ID unik event/notifikasi |
| Operasional | `session_status_logs` | Audit sesi | ID unik aktivitas |
| Infrastruktur | `push_devices` | Token perangkat | Auth UID |
| Infrastruktur | `push_jobs` | Antrean push | ID unik pekerjaan |

**Total: 5 master + 7 operasional + 2 infrastruktur.** Collection kosong tidak perlu dibuat di Firestore.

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

Role membership harus sama dengan profil. Tidak ada membership Aslab. Satu membership per pasangan kelas dan pengguna. Perpindahan dilakukan atomik: nonaktifkan yang lama dan buat/aktifkan yang baru. Jangan mengubah atribusi histori presensi, izin, denda. Non-member tidak boleh mengikuti sesi baru. Kebijakan roster untuk sesi berjalan masih perlu diputuskan (bagian 13).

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
| `sessionNumber` | integer | R | Nomor pertemuan |
| `title` | string | O | Topik khusus |
| `startAt` | string ISO | R | Mulai terjadwal |
| `endAt` | string ISO | R | Selesai terjadwal |
| `status` | string | R | SCHEDULED / OPEN / CLOSED |
| `openedAt` | string ISO | C | Saat dibuka |
| `openedBy` | string | C | UID pembuka |
| `closedAt` | string ISO | C | Saat ditutup |
| `closedBy` | string | C | UID penutup |
| `snapshot` | map | C | Wajib untuk OPEN dan CLOSED |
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

- Status hanya maju `SCHEDULED → OPEN → CLOSED`. Sesi baru SCHEDULED, tanpa snapshot.
- `endAt > startAt`; nomor pertemuan 1..totalMeetings; pasangan labId/sessionNumber unik. Asprak harus terotorisasi pada kelas.
- Saat buka, baca kelas/lokasi aktif dan validasi referensi; bentuk snapshot, ubah status, isi openedAt/openedBy dan buat audit log secara atomik. Snapshot immutable setelah OPEN.
- Sinkronisasi `roomId` dari kelas hanya untuk sesi SCHEDULED. OPEN/CLOSED mempertahankan lokasi dan konfigurasi historis. Jangan mengubah atribusi histori.
- Penutupan menyimpan aktor/waktu dan audit log, serta menyelesaikan ketidakhadiran sesuai kebijakan roster yang disepakati.
- Penghapusan sesi terjadwal memeriksa dependensi. Jangan menghapus sesi berhistori secara fisik.
- Kandidat bentrok pada lokasi sama memenuhi `existing.startAt < proposed.endAt && existing.endAt > proposed.startAt`. Query harus mencakup sesi yang mulai sebelum rentang tetapi masih berlangsung. Jika larangan bentrok diwajibkan, gunakan mekanisme atomik untuk mencegah race condition. Kebijakan bentrok masih terbuka.
- Hentikan `assistantId`, `classId`, `scheduleId`, `configSnapshot`, `geofenceSnapshot` setelah semua pembaca/penulis disesuaikan. `asprakId` adalah field penugasan tunggal; aktor aktual disimpan terpisah.

Contoh `sessions/session-bd-a1-01` sebelum dibuka:

```json
{"labId":"lab-bd-a1","courseId":"course-bd","roomId":"room-lab-a","asprakId":"UID_AXEL","sessionNumber":1,"startAt":"2026-12-08T02:00:00.000Z","endAt":"2026-12-08T04:00:00.000Z","status":"SCHEDULED","createdAt":"2026-12-03T00:00:00.000Z"}
```

Field tambahan ketika OPEN (dihasilkan aplikasi/backend, bukan input manual):

```json
{"status":"OPEN","openedAt":"2026-12-08T02:00:00.000Z","openedBy":"UID_AXEL","snapshot":{"gracePeriodMinutes":15,"lateFineAmount":10000,"latitude":-7.05,"longitude":110.44,"radiusMeters":30}}
```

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
| `method` | string | C | LOCATION; MANUAL hanya jika disetujui |
| `leaveRequestId` | string | O | Referensi izin |
| `createdAt` | string ISO | O | Waktu dibuat |
| `updatedAt` | string ISO | O | Waktu pembaruan |

| Kondisi | status | isLate | lateMinutes |
|---|---|---|---|
| Hadir tepat waktu | PRESENT | false | 0 |
| Hadir terlambat | PRESENT | true | Sesuai kebijakan |
| Izin tanpa check-in | EXCUSED | false | 0 |
| Tidak hadir | ABSENT | false | 0 |

Jika check-in terlambat kemudian berubah menjadi EXCUSED, pertahankan metadata check-in asli untuk histori; waiver denda mengikuti kebijakan pembayaran. ABSENT direpresentasikan eksplisit setelah sesi ditutup berdasarkan roster yang berlaku, tetapi mekanisme roster historis belum diputuskan.

Backend memvalidasi Auth, profil/role, keanggotaan aktif sesuai kebijakan, status sesi, konfigurasi snapshot, GPS, dan keberadaan presensi. Gunakan waktu server untuk check-in. Presensi dan denda ditulis atomik; ID deterministik tidak menggantikan transaksi/create-if-absent. Praktikan tidak boleh menentukan sendiri status, nominal atau waktu. GPS client dan backend memakai snapshot yang sama. Jangan mengklaim koordinat GPS client membuktikan lokasi fisik tanpa keterbatasan (spoofing/akurasi).

Contoh presensi terlambat (mengasumsikan menit terlambat dihitung setelah toleransi; belum menjadi kebijakan final):

```json
{"sessionId":"session-bd-a1-01","labId":"lab-bd-a1","studentId":"UID_ARGIFARI","status":"PRESENT","isLate":true,"lateMinutes":7,"checkedInAt":"2026-12-08T02:22:00.000Z","latitude":-7.05,"longitude":110.44,"accuracy":8,"distanceMeters":12,"method":"LOCATION"}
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
{"sessionId":"session-bd-a1-01","labId":"lab-bd-a1","studentId":"UID_ARGIFARI","amount":10000,"reason":"Keterlambatan presensi","status":"unpaid","createdAt":"2026-12-08T02:22:00.000Z"}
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
{"sessionId":"session-bd-a1-01","previousStatus":"SCHEDULED","newStatus":"OPEN","changedBy":"UID_AXEL","changedByName":"Axel","isSubstitute":false,"changedAt":"2026-12-08T02:00:00.000Z"}
```

Log transisi sah dibuat atomik bersama perubahan status, immutable terhadap pengguna biasa. Sistem menentukan aktor dan isSubstitute berdasarkan penugasan dan otorisasi. Audit log bukan pengganti status terkini di sessions. Kebijakan Asprak pengganti masih perlu dikunci.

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

## 13. Keputusan bisnis yang masih terbuka (checkpoint Tahap 1)

Dokumen ini tidak mengotorisasi Codex menetapkan kebijakan berikut secara sepihak. Identifikasi perilaku existing, dampak, alternatif, dan usulan minimal untuk persetujuan tim sebelum implementasi terkait.

| Keputusan | Pertanyaan yang harus dikunci |
|---|---|
| Keterlambatan | Acuan startAt atau openedAt; batas toleransi inklusif; lateMinutes sejak mulai atau setelah toleransi; pembulatan; batas waktu check-in. Contoh 7 menit di atas bukan keputusan final. |
| Roster historis / ABSENT | Roster berlaku pada saat apa; bagaimana menangani perpindahan/aktivasi ulang anggota ketika sesi OPEN; mekanisme menyimpan atau merekonstruksi roster; pembuatan ABSENT dan koreksi izin. |
| Presensi manual | Apakah diperlukan; siapa berwenang; alasan/audit; apakah dapat melewati geofence. Jangan mengaktifkan MANUAL tanpa persetujuan. |
| Asprak pengganti | Siapa boleh membuka/menutup sesi dan bagaimana otorisasi pengganti diberikan tanpa mengganti histori penugasan. |
| Bentrok jadwal | Apakah bentrok lokasi, kelas, dan/atau Asprak wajib dicegah atau hanya diperingatkan; strategi atomik jika wajib. Jangan menambah modul reservasi. |

Jika penyelesaian kebijakan memerlukan field/collection baru, ajukan perubahan kontrak secara eksplisit sebelum coding. Untuk ABSENT, jangan hanya memakai membership saat ini sebagai histori semua sesi. Untuk check-in, pertahankan keamanan dan validasi backend meskipun snapshot mengurangi query master.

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
- [ ] Seluruh fitur aktif memakai 14 collection target; lima model legacy tidak digunakan.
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

Spesifikasi ini mengemas draf V2 dan lima koreksi yang disepakati dalam diskusi. Field/enum baru, penghapusan mirror, dan penghentian legacy adalah target refactor, bukan sesuatu yang diasumsikan sudah didukung oleh Rules aktif. Baseline teknis: [docs/database-schema.md pada commit 31cb809](https://github.com/dianberlianhutasoit/lab-session-manager/blob/31cb809/docs/database-schema.md). Jangan menyatakan baseline sudah terintegrasi ke dev tanpa verifikasi.

Catatan pengemasan: rencana implementasi mengikuti enam tahap yang terakhir disepakati (normalisasi master sebelum unifikasi sesi, dengan adapter bila diperlukan). Penjelasan keterbatasan transaksi lintas layanan, query Rules, dan kasus roster/GPS dicantumkan untuk mencegah interpretasi implementasi yang keliru; tidak menetapkan kebijakan bisnis baru. Dokumen ini belum merupakan hasil audit ulang seluruh kode atau bukti pengujian.
