import { getApp, getApps } from "@react-native-firebase/app";
import { connectAuthEmulator, getAuth } from "@react-native-firebase/auth";
import { connectFirestoreEmulator, getFirestore } from "@react-native-firebase/firestore";

const app = getApps().length ? getApp() : undefined;
const emulatorMode = process.env.EXPO_PUBLIC_LABORA_EMULATOR === '1';

if (app?.options.projectId === 'demo-labora' && !emulatorMode) {
  throw new Error('APK demo-labora harus dibuka dari Metro dalam mode emulator.');
}

if (emulatorMode && (!__DEV__ || app?.options.projectId !== 'demo-labora' ||
  process.env.EXPO_PUBLIC_FIREBASE_PROJECT_ID !== 'demo-labora' ||
  process.env.EXPO_PUBLIC_PAYMENT_API_URL !== 'http://127.0.0.1:4002')) {
  throw new Error('Mode emulator memerlukan development build demo-labora dan backend lokal port 4002.');
}

export const firebaseAuth = app ? getAuth(app) : getAuth();
export const firestore = app ? getFirestore(app) : getFirestore();

if (emulatorMode) {
  connectAuthEmulator(firebaseAuth, 'http://127.0.0.1:9099');
  connectFirestoreEmulator(firestore, '127.0.0.1', 8080);
}
