import 'dotenv/config';
import cors from 'cors';
import express from 'express';
import { cert, getApps, initializeApp } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';

import { paymentRouter } from './payments/payment-routes.js';
import { attendanceRouter } from './attendance/attendance-routes.js';
import { sessionRouter, startSessionWorker } from './attendance/session-routes.js';
import { pushRouter } from './notifications/push-routes.js';
import { startPushWorker } from './notifications/push-queue.js';

const projectId = process.env.FIREBASE_PROJECT_ID?.trim();
const clientEmail = process.env.FIREBASE_CLIENT_EMAIL?.trim();
const privateKey = process.env.FIREBASE_PRIVATE_KEY?.replace(/\\n/g, '\n');
const explicitCredentialParts = [clientEmail, privateKey].filter(Boolean).length;
if (process.env.LABORA_COLD_START === '1' && (
  projectId !== 'demo-labora' || explicitCredentialParts !== 0 ||
  process.env.GOOGLE_APPLICATION_CREDENTIALS || process.env.FIREBASE_CONFIG ||
  process.env.FIRESTORE_EMULATOR_HOST !== '127.0.0.1:8080' ||
  process.env.FIREBASE_AUTH_EMULATOR_HOST !== '127.0.0.1:9099' ||
  process.env.HOST !== '127.0.0.1' || process.env.PORT !== '4002' ||
  process.env.PUSH_NOTIFICATIONS_ENABLED !== 'false' ||
  process.env.MIDTRANS_SERVER_KEY || process.env.MIDTRANS_SIGNATURE_SECRET_KEY
)) {
  throw new Error('Cold start hanya dapat dijalankan dengan backend lokal demo-labora tanpa kredensial.');
}
if (explicitCredentialParts === 1 || (explicitCredentialParts > 0 && !projectId)) {
  throw new Error(
    'FIREBASE_PROJECT_ID, FIREBASE_CLIENT_EMAIL, dan FIREBASE_PRIVATE_KEY harus diisi bersama.',
  );
}

if (getApps().length === 0) {
  if (projectId && clientEmail && privateKey) {
    initializeApp({
      credential: cert({ projectId, clientEmail, privateKey }),
    });
  } else {
    initializeApp({
      ...(projectId ? { projectId } : {}),
    });
  }
}

const app = express();
app.use(cors());
app.use(express.json());

app.get('/health', (_req, res) => {
  res.json({ ok: true, service: 'labora-payment-server' });
});

app.use('/api/payment', paymentRouter);
app.use('/api/attendance', attendanceRouter);
app.use('/api/sessions', sessionRouter);
app.use('/api/push', pushRouter);

const pushSetting = process.env.PUSH_NOTIFICATIONS_ENABLED?.trim().toLowerCase() || 'false';
if (!['true', 'false'].includes(pushSetting)) {
  throw new Error('PUSH_NOTIFICATIONS_ENABLED harus bernilai true atau false.');
}
const portText = process.env.PORT?.trim() || '4000';
const port = Number(portText);
if (!Number.isInteger(port) || port < 0 || port > 65535) {
  throw new Error('PORT harus berupa bilangan bulat antara 0 dan 65535.');
}
const host = process.env.HOST?.trim() || '0.0.0.0';
// Hentikan worker push
let stopPushWorker = () => {};
// Hentikan worker sesi
let stopSessionWorker = () => {};
export const server = app.listen(port, host, () => {
  const address = server.address();
  const activePort = typeof address === 'object' && address ? address.port : port;
  console.log(`[LaboraServer] Berjalan pada port ${activePort}`);
  stopSessionWorker = startSessionWorker();
  console.log(`[Firebase] Project: ${projectId || 'tidak ditetapkan lewat FIREBASE_PROJECT_ID'}`);
  if (pushSetting === 'true') {
    console.log('[Push Worker] ENABLED');
    stopPushWorker = startPushWorker(getFirestore());
  } else {
    console.warn('[Push Worker] DISABLED — antrean push tidak akan diproses.');
  }
});
server.once('close', () => {
  stopSessionWorker();
  stopPushWorker();
});
