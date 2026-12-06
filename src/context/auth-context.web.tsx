import {
  createUserWithEmailAndPassword,
  getAuth,
  onAuthStateChanged,
  signInWithEmailAndPassword,
  signOut,
  type User as FirebaseAuthUser,
} from 'firebase/auth';
import {
  doc,
  onSnapshot,
  runTransaction,
  setDoc,
  type Firestore,
} from 'firebase/firestore';
import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';

import { isValidAppRole } from '@/features/asprak/role-utils';
import { app, db } from '@/config/firebase';
import type { Role, User } from '@/types';

export type AuthStatus = 'loading' | 'signedOut' | 'authenticated' | 'needsProfile' | 'profileError';

interface AuthContextValue {
  status: AuthStatus;
  profile: User | null;
  error: string | null;
  register: (name: string, email: string, password: string, nim?: string) => Promise<void>;
  completePractitionerProfile: (name: string, nim?: string) => Promise<void>;
  login: (email: string, password: string) => Promise<void>;
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | undefined>(undefined);
const firebaseAuth = app ? getAuth(app) : null;

// Wajibkan Firebase aktif
function requireFirebase(): { auth: NonNullable<typeof firebaseAuth>; firestore: Firestore } {
  if (!firebaseAuth || !db) {
    throw new Error('Firebase belum dikonfigurasi untuk autentikasi web.');
  }
  return { auth: firebaseAuth, firestore: db };
}

// Cek role valid
function isRole(value: unknown): value is Role {
  return isValidAppRole(value);
}

// Penyedia data autentikasi
export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [status, setStatus] = useState<AuthStatus>(firebaseAuth ? 'loading' : 'signedOut');
  const [profile, setProfile] = useState<User | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [authUser, setAuthUser] = useState<FirebaseAuthUser | null>(null);

  useEffect(() => {
    if (!firebaseAuth) return;
    return onAuthStateChanged(firebaseAuth, (user) => {
      setAuthUser(user);
      setProfile(null);
      setError(null);
      setStatus(user ? 'loading' : 'signedOut');
    });
  }, []);

  useEffect(() => {
    if (!authUser || !db) return;
    return onSnapshot(doc(db, 'users', authUser.uid), (snapshot) => {
      if (!snapshot.exists()) {
        setProfile(null);
        setStatus('needsProfile');
        setError(null);
        return;
      }

      const data = snapshot.data();
      if (!isRole(data.role) || typeof data.name !== 'string' || typeof data.email !== 'string') {
        setProfile(null);
        setStatus('needsProfile');
        setError('Profil akun belum lengkap atau memiliki role yang tidak valid. Hubungi administrator.');
        return;
      }

      setProfile({
        id: snapshot.id,
        name: data.name,
        email: data.email,
        role: data.role,
        nim: typeof data.nim === 'string' ? data.nim : undefined,
      });
      setStatus('authenticated');
      setError(null);
    }, (cause) => {
      setProfile(null);
      setStatus('profileError');
      setError(toAuthMessage(cause));
    });
  }, [authUser]);

  // Daftarkan akun baru
  const register = useCallback(async (name: string, email: string, password: string, nim?: string) => {
    setError(null);
    const { auth, firestore } = requireFirebase();
    const credential = await createUserWithEmailAndPassword(auth, email.trim(), password);
    try {
      await setDoc(doc(firestore, 'users', credential.user.uid), {
        name: name.trim(),
        email: credential.user.email ?? email.trim(),
        role: 'praktikan',
        nim: nim?.trim() || undefined,
        createdAt: new Date().toISOString(),
      });
    } catch (cause) {
      setError(`Akun dibuat, tetapi profil belum tersimpan. Coba masuk kembali saat koneksi tersedia. ${toAuthMessage(cause)}`);
      throw cause;
    }
  }, []);

  // Masuk ke akun
  const login = useCallback(async (email: string, password: string) => {
    setError(null);
    const { auth } = requireFirebase();
    await signInWithEmailAndPassword(auth, email.trim(), password);
  }, []);

  // Lengkapi profil praktikan
  const completePractitionerProfile = useCallback(async (name: string, nim?: string) => {
    if (!authUser) throw new Error('Sesi login sudah berakhir. Masuk kembali untuk melanjutkan.');
    const { firestore } = requireFirebase();
    const profileRef = doc(firestore, 'users', authUser.uid);
    const displayName = name.trim();
    if (displayName.length < 2) throw new Error('Masukkan nama lengkap Anda.');
    await runTransaction(firestore, async (transaction) => {
      const existing = await transaction.get(profileRef);
      if (existing.exists()) throw new Error('Profil akun sudah ada tetapi belum valid. Hubungi administrator.');
      transaction.set(profileRef, {
        name: displayName,
        email: authUser.email ?? '',
        role: 'praktikan',
        nim: nim?.trim() || undefined,
        createdAt: new Date().toISOString(),
      });
    });
  }, [authUser]);

  // Keluar dari akun
  const logout = useCallback(async () => {
    setError(null);
    const { auth } = requireFirebase();
    await signOut(auth);
  }, []);

  const value = useMemo(() => ({
    status,
    profile,
    error,
    register,
    completePractitionerProfile,
    login,
    logout,
  }), [status, profile, error, register, completePractitionerProfile, login, logout]);

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

// Hook data autentikasi
export function useAuth() {
  const value = useContext(AuthContext);
  if (!value) throw new Error('useAuth must be used within AuthProvider');
  return value;
}

// Ubah pesan galat
export function toAuthMessage(error: unknown): string {
  const code = typeof error === 'object' && error && 'code' in error ? String(error.code) : '';
  const messages: Record<string, string> = {
    'auth/email-already-in-use': 'Email sudah terdaftar.',
    'auth/invalid-email': 'Format email tidak valid.',
    'auth/weak-password': 'Password minimal terdiri dari 6 karakter.',
    'auth/invalid-credential': 'Email atau password salah.',
    'auth/user-disabled': 'Akun ini dinonaktifkan.',
    'auth/network-request-failed': 'Tidak dapat terhubung. Periksa koneksi internet Anda.',
    'firestore/permission-denied': 'Akses profil ditolak. Periksa konfigurasi keamanan Firestore.',
  };
  return messages[code] ?? (error instanceof Error ? error.message : 'Terjadi kendala. Silakan coba kembali.');
}
