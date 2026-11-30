import { Ionicons } from '@expo/vector-icons';
import { StatusBar } from 'expo-status-bar';
import React, { useMemo } from 'react';
import {
  Alert,
  Dimensions,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';

import { AslabHeader } from '@/components/aslab/aslab-header';
import { useAuth } from '@/context/auth-context';
import { useAslab } from '@/features/aslab/aslab-context';

const { width: SCREEN_WIDTH } = Dimensions.get('window');
const SCALE = Math.min(Math.max(SCREEN_WIDTH / 402, 0.85), 1.25);
const s = (val: number) => Math.round(val * SCALE);

const COLOR_MAROON = '#64102A';
const COLOR_TEXT_DARK = '#1E293B';
const COLOR_TEXT_MUTED = '#64748B';

function getInitials(name?: string): string {
  if (!name) return 'A';
  const parts = name.trim().split(/\s+/).slice(0, 2);
  return parts.map((p) => p.charAt(0).toUpperCase()).join('') || 'A';
}

export default function AslabProfilScreen() {
  const { profile, logout } = useAuth();
  const { labs, courses, isLiveConnected } = useAslab();

  const activeLabs = useMemo(() => labs.filter((l) => l.isActive !== false).length, [labs]);

  const confirmLogout = () => {
    if (Platform.OS === 'web') {
      void logout();
      return;
    }
    Alert.alert('Keluar Akun', 'Yakin ingin keluar dari akun Aslab?', [
      { text: 'Batal', style: 'cancel' },
      { text: 'Keluar', style: 'destructive', onPress: () => void logout() },
    ]);
  };

  const infoRows: { icon: keyof typeof Ionicons.glyphMap; label: string; value: string }[] = [
    { icon: 'mail-outline', label: 'Email', value: profile?.email ?? '-' },
    { icon: 'id-card-outline', label: 'NIM / NIP', value: profile?.nim || '-' },
    { icon: 'shield-checkmark-outline', label: 'Peran', value: 'Asisten Laboratorium' },
    { icon: 'flask-outline', label: 'Laboratorium dikelola', value: `${activeLabs} lab` },
    { icon: 'book-outline', label: 'Mata kuliah', value: `${courses.length} mata kuliah` },
  ];

  return (
    <View style={styles.screen}>
      <StatusBar style="light" />
      <AslabHeader variant="page" title="Profil" />

      <ScrollView contentContainerStyle={styles.scrollContent} showsVerticalScrollIndicator={false}>
        <View style={styles.identityCard}>
          <View style={styles.avatar}>
            <Text style={styles.avatarText}>{getInitials(profile?.name)}</Text>
          </View>
          <View style={{ flex: 1 }}>
            <Text style={styles.name} numberOfLines={1}>
              {profile?.name ?? 'Aslab'}
            </Text>
            <Text style={styles.role}>Asisten Laboratorium - Informatika</Text>
            <View style={[styles.syncPill, isLiveConnected ? styles.syncOn : styles.syncOff]}>
              <View style={[styles.syncDot, { backgroundColor: isLiveConnected ? '#16A34A' : '#94A3B8' }]} />
              <Text style={[styles.syncText, { color: isLiveConnected ? '#16A34A' : '#64748B' }]}>
                {isLiveConnected ? 'Tersinkron real-time' : 'Menghubungkan...'}
              </Text>
            </View>
          </View>
        </View>

        <View style={styles.infoCard}>
          {infoRows.map((row, idx) => (
            <React.Fragment key={row.label}>
              <View style={styles.infoRow}>
                <View style={styles.infoIcon}>
                  <Ionicons name={row.icon} size={18} color={COLOR_MAROON} />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={styles.infoLabel}>{row.label}</Text>
                  <Text style={styles.infoValue} numberOfLines={1}>
                    {row.value}
                  </Text>
                </View>
              </View>
              {idx < infoRows.length - 1 ? <View style={styles.divider} /> : null}
            </React.Fragment>
          ))}
        </View>

        <TouchableOpacity style={styles.logoutBtn} onPress={confirmLogout} activeOpacity={0.85}>
          <Ionicons name="log-out-outline" size={20} color="#DC2626" />
          <Text style={styles.logoutText}>Keluar Akun</Text>
        </TouchableOpacity>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: '#FFFFFF',
  },
  scrollContent: {
    padding: s(16),
    gap: s(14),
    paddingBottom: s(40),
  },
  identityCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: s(14),
    padding: s(16),
    borderRadius: s(18),
    backgroundColor: '#FDF2F4',
    borderWidth: 1,
    borderColor: '#F3D8DF',
  },
  avatar: {
    width: s(60),
    height: s(60),
    borderRadius: s(30),
    backgroundColor: COLOR_MAROON,
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarText: {
    fontSize: s(22),
    fontWeight: '800',
    color: '#FFFFFF',
  },
  name: {
    fontSize: s(17),
    fontWeight: '700',
    color: COLOR_TEXT_DARK,
  },
  role: {
    fontSize: s(12.5),
    color: COLOR_TEXT_MUTED,
    marginTop: s(2),
  },
  syncPill: {
    alignSelf: 'flex-start',
    flexDirection: 'row',
    alignItems: 'center',
    gap: s(5),
    paddingHorizontal: s(8),
    paddingVertical: s(3),
    borderRadius: s(10),
    marginTop: s(6),
  },
  syncOn: {
    backgroundColor: '#EAF8EC',
  },
  syncOff: {
    backgroundColor: '#F1F5F9',
  },
  syncDot: {
    width: s(6),
    height: s(6),
    borderRadius: s(3),
  },
  syncText: {
    fontSize: s(10.5),
    fontWeight: '700',
  },
  infoCard: {
    borderRadius: s(16),
    paddingHorizontal: s(14),
    paddingVertical: s(4),
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#F1F5F9',
    shadowColor: '#64748B',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.05,
    shadowRadius: 6,
    elevation: 2,
  },
  infoRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: s(12),
    paddingVertical: s(12),
  },
  infoIcon: {
    width: s(36),
    height: s(36),
    borderRadius: s(18),
    backgroundColor: '#FDF2F4',
    alignItems: 'center',
    justifyContent: 'center',
  },
  infoLabel: {
    fontSize: s(11.5),
    color: COLOR_TEXT_MUTED,
  },
  infoValue: {
    fontSize: s(14),
    fontWeight: '600',
    color: COLOR_TEXT_DARK,
    marginTop: s(1),
  },
  divider: {
    height: 1,
    backgroundColor: '#F1F5F9',
  },
  logoutBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: s(8),
    paddingVertical: s(14),
    borderRadius: s(14),
    backgroundColor: '#FEF2F2',
    borderWidth: 1,
    borderColor: '#FECACA',
  },
  logoutText: {
    fontSize: s(14.5),
    fontWeight: '700',
    color: '#DC2626',
  },
});
