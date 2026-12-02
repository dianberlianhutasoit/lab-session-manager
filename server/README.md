# Labora backend

Backend Express ini menangani presensi terverifikasi, pembayaran Midtrans Sandbox,
dan antrean Expo Push. Proses harus berjalan sebagai layanan jangka panjang karena
worker push memeriksa antrean secara berkala.

## Menjalankan layanan

Gunakan versi Node.js yang memenuhi `engines` pada `package.json` root (saat ini
`>=24.12.0`).

```sh
npm ci
npm run build
npm start
```

Untuk pengembangan lokal, gunakan `npm run dev`. Health check tersedia pada
`GET /health`.

## Environment

Salin `server/.env.example` menjadi `server/.env` untuk penggunaan lokal. Nilai
rahasia tidak boleh disimpan di Git.

- `PORT` dan `HOST` menentukan alamat listener. Hosting harus meneruskan port yang
  disediakan platform.
- `MIDTRANS_SERVER_KEY` digunakan untuk Snap dan Status API.
- `MIDTRANS_SIGNATURE_SECRET_KEY` digunakan untuk memverifikasi webhook.
- `FIREBASE_PROJECT_ID` menentukan project Firebase.
- Gunakan Application Default Credentials pada hosting. Alternatifnya,
  `FIREBASE_CLIENT_EMAIL` dan `FIREBASE_PRIVATE_KEY` harus diisi bersama dengan
  `FIREBASE_PROJECT_ID`.
- `PUSH_NOTIFICATIONS_ENABLED=true` mengaktifkan worker push. Worker membutuhkan
  instance yang tetap hidup.
- `EXPO_PUSH_ACCESS_TOKEN` diperlukan apabila Expo Push Security diaktifkan.

Aplikasi mobile menggunakan `EXPO_PUBLIC_PAYMENT_API_URL` untuk mengakses backend.
Pada perangkat fisik, URL lokal harus memakai alamat LAN komputer. Untuk deployment,
gunakan endpoint HTTPS publik.

## Midtrans webhook

Atur Payment Notification URL Midtrans Sandbox ke endpoint HTTPS publik:

```text
https://BACKEND_HOST/api/payment/notification
```

Endpoint harus dapat diakses dari internet. Jangan arahkan webhook ke `localhost`
atau alamat LAN. Backend memverifikasi signature dan mengecek ulang status transaksi
ke Status API sebelum memperbarui Firestore.

Dockerfile belum diperlukan sebelum target hosting ditetapkan. Platform yang dapat
menjalankan `npm run build` lalu `npm start`, menyediakan HTTPS, dan menjaga instance
tetap hidup sudah memenuhi kebutuhan layanan ini.
