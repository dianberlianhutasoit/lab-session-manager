import { Redirect, Tabs, type Href } from 'expo-router';
import React from 'react';
import { ActivityIndicator, StyleSheet, Text, TouchableOpacity, View } from 'react-native';

import { AslabTabBar } from '@/components/aslab/aslab-tab-bar';
import { LaboraColors } from '@/constants/theme';
import { useAuth } from '@/context/auth-context';
import { AslabProvider } from '@/features/aslab/aslab-context';
import { AslabNotificationsProvider } from '@/features/aslab/aslab-notifications';

export default function AslabLayout() {
  const { status, profile, error, logout } = useAuth();

  if (status === 'loading') {
    return (
      <View style={styles.state}>
        <ActivityIndicator color={LaboraColors.primary} size="large" />
      </View>
    );
  }

  if (status === 'signedOut') {
    return <Redirect href={'/login' as Href} />;
  }

  if (status === 'needsProfile' || status === 'profileError' || !profile) {
    return (
      <View style={styles.state}>
        <Text style={styles.title}>Profil Aslab tidak tersedia</Text>
        <Text style={styles.message}>
          {error ?? 'Akun Anda belum memiliki profil aktif.'}
        </Text>
        <TouchableOpacity style={styles.button} onPress={() => void logout()}>
          <Text style={styles.buttonText}>Keluar</Text>
        </TouchableOpacity>
      </View>
    );
  }

  if (profile.role !== 'aslab') {
    if (profile.role === 'praktikan') {
      return <Redirect href={'/praktikan' as Href} />;
    }
    // Gunakan rute grup eksplisit: '/' ambigu karena (aslab)/index dan (main)/index
    // sama-sama memetakan ke '/', sehingga redirect ke '/' bisa kembali ke layout ini (loop).
    return <Redirect href={'/(main)' as Href} />;
  }

  return (
    <AslabProvider>
      <AslabNotificationsProvider>
        {/*
          Navbar kustom (AslabTabBar) hanya merender 5 tab di TAB_ITEMS, jadi rute lain
          (notifikasi, keuangan, labs, lab/[id]) otomatis tidak tampil di navbar.
          Jangan pakai `href: null`: di Expo Router SDK 58 opsi itu menjadi `hidden: true`
          dan navigasi ke rute tersebut dialihkan (halaman tidak terbuka).
          backBehavior="history" agar tombol kembali pulang ke halaman asal.
        */}
        <Tabs
          backBehavior="history"
          screenOptions={{ headerShown: false }}
          tabBar={(props) => <AslabTabBar {...props} />}
        >
          <Tabs.Screen name="index" options={{ title: 'Beranda' }} />
          <Tabs.Screen name="labs" options={{ title: 'Praktikum' }} />
          <Tabs.Screen name="members" options={{ title: 'Anggota' }} />
          <Tabs.Screen name="bulk" options={{ title: 'Import' }} />
          <Tabs.Screen name="profil" options={{ title: 'Profil' }} />
          <Tabs.Screen name="notifikasi" options={{ title: 'Notifikasi' }} />
          <Tabs.Screen name="keuangan" options={{ title: 'Keuangan' }} />
          <Tabs.Screen name="jadwal" options={{ title: 'Jadwal' }} />
          <Tabs.Screen name="lab/[id]" options={{ title: 'Detail Laboratorium' }} />
          <Tabs.Screen name="praktikum/[id]" options={{ title: 'Detail Praktikum' }} />
          <Tabs.Screen name="kelas/[id]" options={{ title: 'Detail Kelas' }} />
          <Tabs.Screen name="laboratorium/index" options={{ title: 'Laboratorium' }} />
          <Tabs.Screen name="laboratorium/[id]" options={{ title: 'Detail Laboratorium' }} />
        </Tabs>
      </AslabNotificationsProvider>
    </AslabProvider>
  );
}

const styles = StyleSheet.create({
  state: {
    flex: 1,
    backgroundColor: LaboraColors.background,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 28,
    gap: 12,
  },
  title: {
    color: LaboraColors.textPrimary,
    fontSize: 19,
    fontWeight: '700',
    textAlign: 'center',
  },
  message: {
    color: LaboraColors.textSecondary,
    fontSize: 14,
    textAlign: 'center',
    lineHeight: 20,
  },
  button: {
    marginTop: 10,
    backgroundColor: LaboraColors.primary,
    paddingHorizontal: 24,
    paddingVertical: 12,
    borderRadius: 14,
  },
  buttonText: {
    color: '#FFFFFF',
    fontWeight: '700',
  },
});
