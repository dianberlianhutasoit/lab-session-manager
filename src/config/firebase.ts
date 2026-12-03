import { initializeApp, getApps, getApp, type FirebaseApp } from 'firebase/app';
import { connectFirestoreEmulator, getFirestore, type Firestore } from 'firebase/firestore';

const firebaseConfig = {
  apiKey: process.env.EXPO_PUBLIC_FIREBASE_API_KEY ?? '',
  authDomain: process.env.EXPO_PUBLIC_FIREBASE_AUTH_DOMAIN ?? '',
  projectId: process.env.EXPO_PUBLIC_FIREBASE_PROJECT_ID ?? '',
  storageBucket: process.env.EXPO_PUBLIC_FIREBASE_STORAGE_BUCKET ?? '',
  messagingSenderId: process.env.EXPO_PUBLIC_FIREBASE_MESSAGING_SENDER_ID ?? '',
  appId: process.env.EXPO_PUBLIC_FIREBASE_APP_ID ?? '',
};
const emulatorMode = process.env.EXPO_PUBLIC_LABORA_EMULATOR === '1';
if (emulatorMode && firebaseConfig.projectId !== 'demo-labora') {
  throw new Error('Mode emulator hanya menerima project demo-labora.');
}

/**
 * Mengecek apakah kredensial Firebase Firestore sudah dikonfigurasi di environment (.env)
 */
export const isFirebaseConfigured = Boolean(
  firebaseConfig.apiKey &&
    firebaseConfig.projectId &&
    firebaseConfig.apiKey !== 'YOUR_API_KEY'
);

let app: FirebaseApp | null = null;
let firestoreDb: Firestore | null = null;

if (isFirebaseConfigured) {
  try {
    app = getApps().length > 0 ? getApp() : initializeApp(firebaseConfig);
    firestoreDb = getFirestore(app);
    if (emulatorMode) connectFirestoreEmulator(firestoreDb, '127.0.0.1', 8080);
  } catch (error) {
    console.warn('[Firebase] Gagal menginisialisasi Firebase Firestore:', error);
    firestoreDb = null;
  }
}

export const db: Firestore | null = firestoreDb;
export { app };

