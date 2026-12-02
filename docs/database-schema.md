# Skema Firestore Labora

Gunakan skema ini untuk membuat data uji di Firebase Console. ID relasi adalah **String**, koordinat dan radius adalah **Number**, dan konfigurasi adalah **Map**. Gunakan string ISO-8601 untuk waktu sesi, terutama `startAt` yang dibaca backend. Role profil hanya `aslab`, `asprak`, dan `praktikan`.

## Master dan relasi

| Koleksi / ID dokumen | Field | Relasi |
| --- | --- | --- |
| `users/{authUid}` | `name`, `email`, `role`: string. Opsional `id`, `uid`, `nim`, `expoPushToken`, `createdAt`, `updatedAt`. | ID profil aktif sama dengan UID Auth. |
| `courses/{courseId}` | `code`, `name`: string. Opsional `totalMeetings`: integer, `attendanceConfig`: map, dan waktu pembuatan/pembaruan. | Master mata praktikum. |
| `rooms/{roomId}` | `name`, `building`: string wajib. `latitude` dan `longitude`: number dalam rentang koordinat. `radiusMeters`: number > 0 dan ≤ 100000. Opsional `id`, `address`: string, `capacity`: number, `isActive`: boolean, dan waktu pembuatan/pembaruan. | Master fisik. Semua pengguna login dapat membaca. Aslab dapat membuat, mengedit, dan menonaktifkan melalui `isActive: false`. |
| `labs/{labId}` | `name`, `courseId`, `roomId`, `aslabId`: string untuk kelas baru. `location`: map `name`, `address`, `latitude`, `longitude`. Mirror `building`: string, `latitude`, `longitude`, `radiusMeters`, `radius`: number. `attendanceConfig`: map dengan `gracePeriodMinutes` dan `lateFineAmount` bertipe number. Opsional `id`, `code`, `capacity`, `description`, `isActive`, dan metadata waktu. | Kelas praktikum menunjuk course dan room aktif. `aslabId` adalah UID pembuat, bukan pemilik akses eksklusif. Rule masih mengizinkan lab legacy tanpa `roomId` dengan radius valid. |
| `labMembers/{labId}_{userId}` | `labId`, `userId`, `role`: string. Opsional `id`, `isActive`: boolean, `assignedAt`: waktu, `removedAt`: string atau null. | Menunjuk kelas dan profil. Role membership `asprak` atau `praktikan` harus cocok dengan profil saat dibuat. |

## Operasional

| Koleksi / ID dokumen | Field inti dan relasi |
| --- | --- |
| `sessions/{sessionId}` | `labId`, `courseId`, `asprakId`, `assistantId`, `title`, `status`: string, `sessionNumber`: number, `startAt` dan `endAt`: string ISO. `classId` dan `scheduleId` opsional untuk jalur lama. Status `SCHEDULED`, `OPEN`, atau `CLOSED`. |
| `sessions/{sessionId}.geofenceSnapshot` | Map `latitude`, `longitude`, `radiusMeters` (semuanya number). Untuk lab tertaut, aplikasi membentuknya saat buka sesi dan rules mencocokkannya dengan room aktif. Saat ditutup snapshot tetap sama. `configSnapshot` adalah map terpisah untuk toleransi dan denda. |
| `session_status_logs/{logId}` | `sessionId`, `previousStatus`, `newStatus`, `changedBy`: string. `changedAt`: waktu. Metadata nama pelaku/pengganti opsional. |
| `attendances/{sessionId}_{studentId}` | `sessionId`, `labId`, `studentId`, `status`, `method`: string. Waktu check-in, `isLate`: boolean, koordinat, akurasi, jarak, dan menit terlambat. `leaveRequestId` menautkan izin jika berlaku. |
| `leave_requests/{requestId}` | `sessionId`, `userId`, `reason`, `status`: string. Opsional kategori, waktu pengajuan, serta metadata review. Status `PENDING`, `APPROVED`, atau `REJECTED`. |
| `fines/{sessionId}_{studentId}` | `sessionId`, `labId`, `studentId`, `reason`, `status`: string, `amount`: number, `createdAt`: waktu. Backend dapat mengisi `activePaymentId` sementara. |
| `payments/{orderId}` | `fineId`, `studentId`, `orderId`, `status`: string, `amount`: number, `createdAt`: waktu. Token Snap, redirect URL, dan waktu penyelesaian dikelola backend. |
| `notifications/{notificationId}` | `userId`, `title`, `body`, `type`: string, `isRead`: boolean, `createdAt`: waktu, `data`: map opsional. |
| `push_devices/{authUid}`, `push_jobs/{jobId}` | Perangkat menyimpan `token`: string. Job dikelola backend dengan `userId`, `title`, `body`, `state`: string, `data`: map, `attempts`: number, dan `nextAt`: epoch ms atau null. Jangan isi token atau job nyata sebagai fixture manual. |

## Legacy dan kompatibilitas

| Koleksi / ID | Kontrak |
| --- | --- |
| `classes/{classId}` | `courseCode`, `title`, `className`, `room`, `assistantId`: string. `assistantId` menunjuk UID Asprak. |
| `schedules/{scheduleId}` | `title`, `courseCode`, `date` (YYYY-MM-DD), `startTime`, `endTime` (HH:mm), dan `room`: string. Opsional `classId` dan nomor pertemuan. `room` tetap label pencocokan lama, bukan `roomId`. |
| `attendance/{legacyId}` | Mirror dan histori presensi. Backend memakai `attendance-{sessionId}-{studentId}` untuk mirror baru. Pertahankan ID historis. Field inti `sessionId`, `userId`, `method`, `recordedAt`, dan koordinat/jarak bila ada. |
| `permissions/{permissionId}`, `status_logs/{logId}` | Jalur kompatibilitas izin dan riwayat status. Izin baru memakai `leave_requests` dan alur status Sprint 4 memakai `session_status_logs`. |

Maps menampilkan master ruangan terbaru untuk kelas tertaut. GPS dan backend memakai snapshot sesi tertaut yang sudah dibuka. Lab tanpa `roomId` memakai lokasi dan radius pada lab; jalur lama tersebut belum memiliki snapshot lokasi. Selesaikan sesi `OPEN` tanpa snapshot sebelum menautkan lab legacy. Backend menolak check-in jika lab sudah tertaut tetapi sesi masih belum punya snapshot.

## Contoh data uji

Masukkan setiap key sebagai path dokumen terpisah. Ganti UID dan lokasi dengan data uji yang sudah diverifikasi.

```json
{
  "courses/course-bd": {"code":"BD","name":"Basis Data","totalMeetings":8},
  "rooms/room-d203": {"name":"D.203","building":"Gedung D","latitude":-7.048259,"longitude":110.440783,"radiusMeters":30,"isActive":true},
  "labs/lab-bd-a1": {
    "name":"Basis Data A1","courseId":"course-bd","roomId":"room-d203","aslabId":"UID_ASLAB","isActive":true,
    "building":"Gedung D","latitude":-7.048259,"longitude":110.440783,"radiusMeters":30,"radius":30,
    "location":{"name":"Gedung D","address":"D.203","latitude":-7.048259,"longitude":110.440783},
    "attendanceConfig":{"gracePeriodMinutes":15,"lateFineAmount":10000}
  },
  "labMembers/lab-bd-a1_UID_PRAKTIKAN": {"labId":"lab-bd-a1","userId":"UID_PRAKTIKAN","role":"praktikan","isActive":true},
  "sessions/session-bd-a1-01": {
    "labId":"lab-bd-a1","courseId":"course-bd","asprakId":"UID_ASPRAK","assistantId":"UID_ASPRAK",
    "title":"Pertemuan 1","sessionNumber":1,"startAt":"2026-12-08T02:00:00.000Z","endAt":"2026-12-08T04:00:00.000Z","status":"SCHEDULED"
  }
}
```

Buka sesi lewat akun Asprak yang ditugaskan. Contoh snapshot hasil alur buka sesi adalah `{"latitude":-7.048259,"longitude":110.440783,"radiusMeters":30}`. Biarkan aplikasi dan backend menghasilkan presensi, denda, pembayaran, log, dan job push.
