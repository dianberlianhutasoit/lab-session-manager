import { doc, runTransaction, setDoc } from '@react-native-firebase/firestore';
import { firebaseAuth, firestore } from '@/services/firebase';

let registeredToken: string | null = null;

// Simpan token push
export async function savePushDevice(uid: string, token: string) {
  if (firebaseAuth.currentUser?.uid !== uid) return;
  await setDoc(doc(firestore, 'push_devices', uid), { token });
  registeredToken = token;
}

// Hapus token push
export async function removePushDevice(uid: string) {
  if (!registeredToken) return;
  const token = registeredToken;
  const ref = doc(firestore, 'push_devices', uid);
  await runTransaction(firestore, async (tx) => {
    const current = await tx.get(ref);
    if (current.data()?.token === token) tx.delete(ref);
  });
  registeredToken = null;
}
