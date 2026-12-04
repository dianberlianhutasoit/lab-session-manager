import React from 'react';
import { Tabs, useRouter, usePathname, type Href } from 'expo-router';
import {
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useAuth } from '@/context/auth-context';
import { useSessionContext } from '@/context/session-context';
import { findMyOpenSession } from '@/features/praktikan/session-display';

const COLOR_MAROON = '#64102A';
const COLOR_BUTTON = '#791636';
const COLOR_MUTED = '#8E7F7F';

function CustomLaboraTabBar() {
  const router = useRouter();
  const pathname = usePathname();
  const safeAreaInsets = useSafeAreaInsets();
  const { profile } = useAuth();
  const { sessions } = useSessionContext();

  const isPraktikan = profile?.role === 'praktikan';

  // Sembunyikan navbar pada sub-halaman tertentu (detail sesi [id], detail izin, notifikasi)
  // Tetap tampilkan navbar di Beranda, Jadwal, Izin, Profil, dan Scan Presensi (sesuai mockup)
  const isSubPage =
    pathname.startsWith('/praktikan/') &&
    pathname !== '/praktikan' &&
    pathname !== '/praktikan/jadwal' &&
    pathname !== '/praktikan/izin' &&
    pathname !== '/praktikan/profil' &&
    pathname !== '/praktikan/presensi';

  if (isSubPage) {
    return null;
  }

  const isBeranda = isPraktikan ? pathname === '/praktikan' : pathname === '/';
  const isJadwal =
    pathname === '/praktikan/jadwal' ||
    pathname === '/praktikan/riwayat' ||
    pathname === '/explore';
  const isMaps = pathname === '/maps';
  const isIzin = isPraktikan ? pathname === '/praktikan/izin' : pathname === '/izin';
  const isProfil = pathname === '/praktikan/profil';

  const handleQRScan = () => {
    // Sesi OPEN yang roster-nya memuat praktikan ini (sama dengan syarat check-in di server)
    const openSession = findMyOpenSession(sessions, profile?.id);
    if (openSession) {
      router.push(`/praktikan/presensi?sessionId=${openSession.id}` as Href);
    } else {
      router.push('/praktikan/presensi' as Href);
    }
  };

  const handleProfilPress = () => {
    router.push('/praktikan/profil' as Href);
  };

  // Tab bar untuk Praktikan (5 tab dengan tombol QR melayang)
  if (isPraktikan) {
    return (
      <View
        style={[
          styles.tabBarContainer,
          { paddingBottom: Math.max(safeAreaInsets.bottom, 8) },
        ]}
      >
        {/* 1. Beranda */}
        <TouchableOpacity
          style={styles.tabItem}
          onPress={() => router.push('/praktikan' as Href)}
          activeOpacity={0.7}
        >
          <Ionicons
            name={isBeranda ? 'home' : 'home-outline'}
            size={22}
            color={isBeranda ? COLOR_MAROON : COLOR_MUTED}
          />
          <Text style={[styles.tabLabel, isBeranda && styles.tabLabelActive]}>
            Beranda
          </Text>
        </TouchableOpacity>

        {/* 2. Jadwal */}
        <TouchableOpacity
          style={styles.tabItem}
          onPress={() => router.push('/praktikan/jadwal' as Href)}
          activeOpacity={0.7}
        >
          <Ionicons
            name={isJadwal ? 'calendar' : 'calendar-outline'}
            size={22}
            color={isJadwal ? COLOR_MAROON : COLOR_MUTED}
          />
          <Text style={[styles.tabLabel, isJadwal && styles.tabLabelActive]}>
            Jadwal
          </Text>
        </TouchableOpacity>

        {/* 3. Tombol Melayang Tengah (QR Scanner) */}
        <View style={styles.floatingButtonWrapper}>
          <TouchableOpacity
            style={styles.floatingCenterButton}
            onPress={handleQRScan}
            activeOpacity={0.85}
          >
            <Ionicons name="qr-code-outline" size={30} color="#FFFFFF" />
          </TouchableOpacity>
        </View>

        {/* 4. Maps */}
        <TouchableOpacity
          style={styles.tabItem}
          onPress={() => router.push('/maps' as Href)}
          activeOpacity={0.7}
        >
          <Ionicons
            name={isMaps ? 'location' : 'location-outline'}
            size={22}
            color={isMaps ? COLOR_MAROON : COLOR_MUTED}
          />
          <Text style={[styles.tabLabel, isMaps && styles.tabLabelActive]}>
            Maps
          </Text>
        </TouchableOpacity>

        {/* 5. Profil */}
        <TouchableOpacity
          style={styles.tabItem}
          onPress={handleProfilPress}
          activeOpacity={0.7}
        >
          <Ionicons
            name={isProfil ? 'person' : 'person-outline'}
            size={22}
            color={isProfil ? COLOR_MAROON : COLOR_MUTED}
          />
          <Text style={[styles.tabLabel, isProfil && styles.tabLabelActive]}>
            Profil
          </Text>
        </TouchableOpacity>
      </View>
    );
  }

  // Tab bar untuk Asisten Praktikum: 4 tab biasa tanpa bulatan melayang (QR diganti Izin)
  return (
    <View
      style={[
        styles.tabBarContainer,
        { paddingBottom: Math.max(safeAreaInsets.bottom, 8) },
      ]}
    >
      {/* 1. Beranda */}
      <TouchableOpacity
        style={styles.tabItem}
        onPress={() => router.push('/' as Href)}
        activeOpacity={0.7}
      >
        <Ionicons
          name={pathname === '/' ? 'home' : 'home-outline'}
          size={22}
          color={pathname === '/' ? COLOR_MAROON : COLOR_MUTED}
        />
        <Text style={[styles.tabLabel, pathname === '/' && styles.tabLabelActive]}>
          Beranda
        </Text>
      </TouchableOpacity>

      {/* 2. Jadwal */}
      <TouchableOpacity
        style={styles.tabItem}
        onPress={() => router.push('/explore' as Href)}
        activeOpacity={0.7}
      >
        <Ionicons
          name={pathname === '/explore' ? 'calendar' : 'calendar-outline'}
          size={22}
          color={pathname === '/explore' ? COLOR_MAROON : COLOR_MUTED}
        />
        <Text style={[styles.tabLabel, pathname === '/explore' && styles.tabLabelActive]}>
          Jadwal
        </Text>
      </TouchableOpacity>

      {/* 3. Maps (berada di antara Jadwal dan Izin) */}
      <TouchableOpacity
        style={styles.tabItem}
        onPress={() => router.push('/maps' as Href)}
        activeOpacity={0.7}
      >
        <Ionicons
          name={isMaps ? 'location' : 'location-outline'}
          size={22}
          color={isMaps ? COLOR_MAROON : COLOR_MUTED}
        />
        <Text style={[styles.tabLabel, isMaps && styles.tabLabelActive]}>
          Maps
        </Text>
      </TouchableOpacity>

      {/* 4. Izin (biasa seperti navbar lainnya, tidak dibungkus bulatan QR) */}
      <TouchableOpacity
        style={styles.tabItem}
        onPress={() => router.push('/izin' as Href)}
        activeOpacity={0.7}
      >
        <Ionicons
          name={isIzin ? 'clipboard' : 'clipboard-outline'}
          size={22}
          color={isIzin ? COLOR_MAROON : COLOR_MUTED}
        />
        <Text style={[styles.tabLabel, isIzin && styles.tabLabelActive]}>
          Izin
        </Text>
      </TouchableOpacity>

      {/* 5. Profil */}
      <TouchableOpacity
        style={styles.tabItem}
        onPress={handleProfilPress}
        activeOpacity={0.7}
      >
        <Ionicons
          name={isProfil ? 'person' : 'person-outline'}
          size={22}
          color={isProfil ? COLOR_MAROON : COLOR_MUTED}
        />
        <Text style={[styles.tabLabel, isProfil && styles.tabLabelActive]}>
          Profil
        </Text>
      </TouchableOpacity>
    </View>
  );
}

export default function AppTabs() {
  return (
    <Tabs
      screenOptions={{
        headerShown: false,
      }}
      tabBar={() => <CustomLaboraTabBar />}
    >
      <Tabs.Screen name="index" />
      <Tabs.Screen name="explore" />
      <Tabs.Screen name="praktikan" />
      <Tabs.Screen name="maps" />
      <Tabs.Screen name="izin" />
    </Tabs>
  );
}

const styles = StyleSheet.create({
  tabBarContainer: {
    backgroundColor: '#FFFFFF',
    borderTopWidth: 1,
    borderTopColor: '#F1E9E9',
    paddingTop: 8,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-around',
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: -2 },
    shadowOpacity: 0.06,
    shadowRadius: 8,
    elevation: 10,
    position: 'relative',
    overflow: 'visible',
    zIndex: 10,
  },
  tabItem: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 4,
  },
  tabLabel: {
    fontSize: 11,
    fontWeight: '500',
    color: COLOR_MUTED,
    marginTop: 3,
  },
  tabLabelActive: {
    color: COLOR_MAROON,
    fontWeight: '700',
  },
  floatingButtonWrapper: {
    width: 68,
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 20,
  },
  floatingCenterButton: {
    width: 64,
    height: 64,
    borderRadius: 32,
    backgroundColor: COLOR_BUTTON,
    alignItems: 'center',
    justifyContent: 'center',
    position: 'absolute',
    top: -54,
    shadowColor: COLOR_BUTTON,
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.35,
    shadowRadius: 6,
    elevation: 12,
    borderWidth: 3.5,
    borderColor: '#FFFFFF',
  },
});
