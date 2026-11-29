import React, { useState } from 'react';
import { Stack, useRouter, type Href } from 'expo-router';
import {
  Alert,
  Dimensions,
  Image,
  Modal,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { StatusBar } from 'expo-status-bar';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useAuth } from '@/context/auth-context';

const { width: SCREEN_WIDTH } = Dimensions.get('window');
const SCALE = Math.min(Math.max(SCREEN_WIDTH / 402, 0.85), 1.25);
const s = (val: number) => Math.round(val * SCALE);

// Color tokens matching modern brand system
const COLOR_BG = '#FFFFFF';
const COLOR_MAROON = '#64102A';
const COLOR_BUTTON = '#791636';
const COLOR_TEXT_DARK = '#1E293B';
const COLOR_TEXT_MUTED = '#64748B';

interface MenuItem {
  id: string;
  title: string;
  icon: keyof typeof Ionicons.glyphMap;
  onPress: () => void;
}

export default function PraktikanProfilScreen() {
  const router = useRouter();
  const safeAreaInsets = useSafeAreaInsets();
  const { profile, logout } = useAuth();

  const [showLogoutModal, setShowLogoutModal] = useState(false);
  const [showAboutModal, setShowAboutModal] = useState(false);
  const [isLoggingOut, setIsLoggingOut] = useState(false);

  const displayName = profile?.name || 'Citra Lestari';
  const displayNim = profile?.nim ? `NIM ${profile.nim}` : 'NIM 2210110234';
  const displayEmail = profile?.email || 'citra.lestari@campus.ac.id';
  const displayRole =
    profile?.role === 'asisten' ? 'Asisten Praktikum' : 'Praktikan';

  const handleBack = () => {
    if (router.canGoBack()) {
      router.back();
    } else {
      router.replace('/praktikan' as Href);
    }
  };

  const handleConfirmLogout = async () => {
    try {
      setIsLoggingOut(true);
      setShowLogoutModal(false);
      await logout();
    } catch {
      setIsLoggingOut(false);
      Alert.alert('Gagal Keluar', 'Terjadi kesalahan saat memproses logout.');
    }
  };

  const menuItems: MenuItem[] = [
    {
      id: 'edit-profile',
      title: 'Edit Profil',
      icon: 'person-outline',
      onPress: () => {
        Alert.alert(
          'Edit Profil',
          `Nama: ${displayName}\n${displayNim}\nEmail: ${displayEmail}\n\nUntuk memperbarui data akademik, silakan hubungi bagian administrasi laboratorium.`,
          [{ text: 'Tutup' }]
        );
      },
    },
    {
      id: 'change-password',
      title: 'Ubah Kata Sandi',
      icon: 'lock-closed-outline',
      onPress: () => {
        Alert.alert(
          'Ubah Kata Sandi',
          'Tautan reset kata sandi dapat dikirimkan ke email terdaftar Anda (' +
            displayEmail +
            ').',
          [
            { text: 'Batal', style: 'cancel' },
            {
              text: 'Kirim Tautan',
              onPress: () => {
                Alert.alert(
                  'Tautan Terkirim',
                  'Silakan periksa kotak masuk atau folder spam email Anda.'
                );
              },
            },
          ]
        );
      },
    },
    {
      id: 'notifications',
      title: 'Pengaturan Notifikasi',
      icon: 'notifications-outline',
      onPress: () => {
        router.push('/praktikan/notifikasi' as Href);
      },
    },
    {
      id: 'privacy',
      title: 'Privasi & Keamanan',
      icon: 'shield-checkmark-outline',
      onPress: () => {
        Alert.alert(
          'Privasi & Keamanan',
          'Data presensi dan aktivitas laboratorium Anda dilindungi dengan enkripsi standar kampus dan verifikasi geofencing.',
          [{ text: 'Mengerti' }]
        );
      },
    },
    {
      id: 'about',
      title: 'Tentang Labora',
      icon: 'information-circle-outline',
      onPress: () => {
        setShowAboutModal(true);
      },
    },
  ];

  return (
    <View style={styles.screen}>
      <StatusBar style="light" />
      <Stack.Screen options={{ headerShown: false }} />

      {/* ================= 1. HEADER BATIK DENGAN TOMBOL BACK ================= */}
      <View
        style={[
          styles.headerBackground,
          { paddingTop: Math.max(safeAreaInsets.top, s(20)) + s(10) },
        ]}
      >
        <Image
          source={require('@/assets/images/bg_batik.png')}
          style={StyleSheet.absoluteFill}
          resizeMode="cover"
        />

        <View style={styles.headerContentRow}>
          <TouchableOpacity
            style={styles.backButton}
            onPress={handleBack}
            activeOpacity={0.7}
            hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}
          >
            <Ionicons name="arrow-back" size={24} color="#FFFFFF" />
          </TouchableOpacity>

          <Text style={styles.headerTitle}>Profil</Text>

          <View style={styles.headerRightPlaceholder} />
        </View>
      </View>

      {/* ================= 2. CONTENT ================= */}
      <ScrollView
        contentContainerStyle={[
          styles.scrollContent,
          { paddingBottom: Math.max(safeAreaInsets.bottom, s(20)) + s(30) },
        ]}
        showsVerticalScrollIndicator={false}
      >
        {/* ================= PROFILE CARD ================= */}
        <View style={styles.profileCard}>
          <View style={styles.avatarWrap}>
            <View style={styles.avatarCircle}>
              <Image
                source={require('@/assets/images/maskot_labora_login.png')}
                style={styles.avatarImg}
                resizeMode="cover"
              />
            </View>
            <TouchableOpacity
              style={styles.editBadgeBtn}
              activeOpacity={0.8}
              onPress={() => {
                Alert.alert('Foto Profil', 'Ingin mengubah foto profil?', [
                  { text: 'Batal', style: 'cancel' },
                  { text: 'Pilih dari Galeri', onPress: () => {} },
                ]);
              }}
            >
              <Ionicons name="pencil" size={11} color="#FFFFFF" />
            </TouchableOpacity>
          </View>

          <View style={styles.userInfoCol}>
            <Text style={styles.userName} numberOfLines={1}>
              {displayName}
            </Text>
            <Text style={styles.userNim} numberOfLines={1}>
              {displayNim}
            </Text>
            <Text style={styles.userEmail} numberOfLines={1}>
              {displayEmail}
            </Text>

            <View style={styles.roleBadgePill}>
              <Text style={styles.roleBadgeText}>{displayRole}</Text>
            </View>
          </View>
        </View>

        {/* ================= MENU LIST CARD (INSET GROUPED) ================= */}
        <View style={styles.menuGroupCard}>
          {menuItems.map((item, index) => {
            const isLast = index === menuItems.length - 1;

            return (
              <React.Fragment key={item.id}>
                <TouchableOpacity
                  style={styles.menuItemRow}
                  onPress={item.onPress}
                  activeOpacity={0.7}
                >
                  <View style={styles.menuIconWrap}>
                    <Ionicons name={item.icon} size={20} color={COLOR_TEXT_DARK} />
                  </View>

                  <Text style={styles.menuItemText}>{item.title}</Text>

                  <Ionicons name="chevron-forward" size={18} color="#94A3B8" />
                </TouchableOpacity>

                {!isLast && <View style={styles.menuDivider} />}
              </React.Fragment>
            );
          })}
        </View>

        {/* ================= LOGOUT BUTTON ================= */}
        <TouchableOpacity
          style={styles.logoutBtn}
          onPress={() => setShowLogoutModal(true)}
          activeOpacity={0.8}
        >
          <Ionicons name="log-out-outline" size={20} color="#DC2626" />
          <Text style={styles.logoutBtnText}>Keluar</Text>
        </TouchableOpacity>
      </ScrollView>

      {/* ================= MODAL KONFIRMASI KELUAR ================= */}
      <Modal
        visible={showLogoutModal}
        transparent
        animationType="fade"
        onRequestClose={() => setShowLogoutModal(false)}
      >
        <TouchableOpacity
          style={styles.modalBackdrop}
          activeOpacity={1}
          onPress={() => setShowLogoutModal(false)}
        >
          <View
            style={[
              styles.modalDialogCard,
              { marginBottom: Math.max(safeAreaInsets.bottom, s(20)) + s(14) },
            ]}
            onStartShouldSetResponder={() => true}
          >
            {/* Tombol Tutup X */}
            <TouchableOpacity
              style={styles.modalCloseIconBtn}
              onPress={() => setShowLogoutModal(false)}
              hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
            >
              <Ionicons name="close" size={20} color="#64748B" />
            </TouchableOpacity>

            <Text style={styles.modalDialogTitle}>Keluar dari Labora?</Text>
            <Text style={styles.modalDialogSubtitle}>
              Anda akan keluar dari akun ini.
            </Text>

            <View style={styles.modalDialogBtnRow}>
              <TouchableOpacity
                style={styles.modalCancelBtn}
                onPress={() => setShowLogoutModal(false)}
                activeOpacity={0.8}
                disabled={isLoggingOut}
              >
                <Text style={styles.modalCancelBtnText}>Batal</Text>
              </TouchableOpacity>

              <TouchableOpacity
                style={styles.modalConfirmBtn}
                onPress={handleConfirmLogout}
                activeOpacity={0.8}
                disabled={isLoggingOut}
              >
                <Text style={styles.modalConfirmBtnText}>
                  {isLoggingOut ? 'Memproses...' : 'Ya, Keluar'}
                </Text>
              </TouchableOpacity>
            </View>
          </View>
        </TouchableOpacity>
      </Modal>

      {/* ================= MODAL TENTANG LABORA ================= */}
      <Modal
        visible={showAboutModal}
        transparent
        animationType="fade"
        onRequestClose={() => setShowAboutModal(false)}
      >
        <TouchableOpacity
          style={styles.modalBackdrop}
          activeOpacity={1}
          onPress={() => setShowAboutModal(false)}
        >
          <View
            style={styles.aboutDialogCard}
            onStartShouldSetResponder={() => true}
          >
            <View style={styles.aboutIconWrap}>
              <Ionicons name="flask" size={32} color={COLOR_MAROON} />
            </View>

            <Text style={styles.aboutTitle}>Labora</Text>
            <Text style={styles.aboutVersion}>Versi 1.0.0 (Build 2026)</Text>
            <Text style={styles.aboutDescription}>
              Aplikasi Manajemen Sesi Praktikum dan Presensi Cerdas Terintegrasi
              Departemen Ilmu Komputer / Informatika, Universitas Diponegoro.
            </Text>

            <TouchableOpacity
              style={styles.aboutCloseBtn}
              onPress={() => setShowAboutModal(false)}
              activeOpacity={0.8}
            >
              <Text style={styles.aboutCloseBtnText}>Tutup</Text>
            </TouchableOpacity>
          </View>
        </TouchableOpacity>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: COLOR_BG,
  },
  scrollContent: {
    paddingHorizontal: s(16),
    paddingTop: s(16),
    gap: s(14),
  },

  /* ================= 1. HEADER ================= */
  headerBackground: {
    width: '100%',
    backgroundColor: COLOR_MAROON,
    paddingHorizontal: s(16),
    paddingBottom: s(18),
    position: 'relative',
    overflow: 'hidden',
  },
  headerContentRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  backButton: {
    padding: s(6),
    borderRadius: s(12),
  },
  headerTitle: {
    fontSize: s(17),
    fontWeight: '700',
    color: '#FFFFFF',
    textAlign: 'center',
    includeFontPadding: false,
  },
  headerRightPlaceholder: {
    width: s(36),
  },

  /* ================= PROFILE CARD ================= */
  profileCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: s(16),
    padding: s(16),
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1,
    borderColor: '#F1F5F9',
    shadowColor: '#64748B',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.05,
    shadowRadius: 8,
    elevation: 2,
  },
  avatarWrap: {
    position: 'relative',
    width: s(72),
    height: s(72),
    marginRight: s(14),
  },
  avatarCircle: {
    width: s(72),
    height: s(72),
    borderRadius: s(36),
    backgroundColor: '#FDE8EC',
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  avatarImg: {
    width: s(68),
    height: s(68),
    borderRadius: s(34),
  },
  editBadgeBtn: {
    position: 'absolute',
    bottom: s(1),
    right: s(1),
    width: s(22),
    height: s(22),
    borderRadius: s(11),
    backgroundColor: COLOR_BUTTON,
    borderWidth: 2,
    borderColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
  },
  userInfoCol: {
    flex: 1,
    justifyContent: 'center',
  },
  userName: {
    fontSize: s(16),
    fontWeight: '700',
    color: COLOR_TEXT_DARK,
    marginBottom: s(2),
    includeFontPadding: false,
  },
  userNim: {
    fontSize: s(12.5),
    fontWeight: '500',
    color: COLOR_TEXT_MUTED,
    marginBottom: s(2),
    includeFontPadding: false,
  },
  userEmail: {
    fontSize: s(12),
    fontWeight: '400',
    color: COLOR_TEXT_MUTED,
    marginBottom: s(6),
    includeFontPadding: false,
  },
  roleBadgePill: {
    alignSelf: 'flex-start',
    backgroundColor: '#FDE8EC',
    paddingHorizontal: s(10),
    paddingVertical: s(4),
    borderRadius: s(12),
  },
  roleBadgeText: {
    fontSize: s(11.5),
    fontWeight: '600',
    color: COLOR_MAROON,
    includeFontPadding: false,
  },

  /* ================= MENU GROUP CARD ================= */
  menuGroupCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: s(16),
    borderWidth: 1,
    borderColor: '#F1F5F9',
    shadowColor: '#64748B',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.05,
    shadowRadius: 8,
    elevation: 2,
    overflow: 'hidden',
  },
  menuItemRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: s(14),
    paddingHorizontal: s(16),
  },
  menuIconWrap: {
    width: s(26),
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: s(12),
  },
  menuItemText: {
    flex: 1,
    fontSize: s(13.5),
    fontWeight: '600',
    color: COLOR_TEXT_DARK,
    includeFontPadding: false,
  },
  menuDivider: {
    height: 1,
    backgroundColor: '#F1F5F9',
    marginLeft: s(54),
  },

  /* ================= LOGOUT BUTTON ================= */
  logoutBtn: {
    backgroundColor: '#FFFFFF',
    borderRadius: s(14),
    borderWidth: 1,
    borderColor: '#FECACA',
    paddingVertical: s(13),
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: s(8),
    marginTop: s(4),
  },
  logoutBtnText: {
    fontSize: s(14),
    fontWeight: '700',
    color: '#DC2626',
    includeFontPadding: false,
  },

  /* ================= MODAL BACKDROP & DIALOG ================= */
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.45)',
    justifyContent: 'flex-end',
    alignItems: 'center',
    paddingHorizontal: s(16),
  },
  modalDialogCard: {
    width: '100%',
    backgroundColor: '#FFFFFF',
    borderRadius: s(20),
    paddingVertical: s(20),
    paddingHorizontal: s(18),
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.15,
    shadowRadius: 12,
    elevation: 6,
    position: 'relative',
  },
  modalCloseIconBtn: {
    position: 'absolute',
    top: s(14),
    right: s(14),
    zIndex: 10,
    padding: s(4),
  },
  modalDialogTitle: {
    fontSize: s(17),
    fontWeight: '700',
    color: COLOR_TEXT_DARK,
    textAlign: 'center',
    marginTop: s(6),
    marginBottom: s(4),
    includeFontPadding: false,
  },
  modalDialogSubtitle: {
    fontSize: s(13),
    color: COLOR_TEXT_MUTED,
    textAlign: 'center',
    marginBottom: s(20),
    includeFontPadding: false,
  },
  modalDialogBtnRow: {
    flexDirection: 'row',
    gap: s(12),
  },
  modalCancelBtn: {
    flex: 1,
    paddingVertical: s(11),
    borderRadius: s(12),
    borderWidth: 1,
    borderColor: '#E2E8F0',
    backgroundColor: '#F8FAFC',
    alignItems: 'center',
    justifyContent: 'center',
  },
  modalCancelBtnText: {
    fontSize: s(13.5),
    fontWeight: '600',
    color: '#334155',
    includeFontPadding: false,
  },
  modalConfirmBtn: {
    flex: 1,
    paddingVertical: s(11),
    borderRadius: s(12),
    backgroundColor: COLOR_BUTTON,
    alignItems: 'center',
    justifyContent: 'center',
  },
  modalConfirmBtnText: {
    fontSize: s(13.5),
    fontWeight: '700',
    color: '#FFFFFF',
    includeFontPadding: false,
  },

  /* ================= ABOUT DIALOG ================= */
  aboutDialogCard: {
    width: '100%',
    maxWidth: s(340),
    backgroundColor: '#FFFFFF',
    borderRadius: s(20),
    padding: s(22),
    alignItems: 'center',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.15,
    shadowRadius: 12,
    elevation: 6,
    marginBottom: 'auto',
    marginTop: 'auto',
  },
  aboutIconWrap: {
    width: s(60),
    height: s(60),
    borderRadius: s(30),
    backgroundColor: '#FDE8EC',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: s(12),
  },
  aboutTitle: {
    fontSize: s(18),
    fontWeight: '700',
    color: COLOR_TEXT_DARK,
    marginBottom: s(2),
  },
  aboutVersion: {
    fontSize: s(12),
    color: COLOR_TEXT_MUTED,
    marginBottom: s(12),
  },
  aboutDescription: {
    fontSize: s(12.5),
    color: '#475569',
    textAlign: 'center',
    lineHeight: s(18),
    marginBottom: s(18),
  },
  aboutCloseBtn: {
    backgroundColor: COLOR_BUTTON,
    paddingVertical: s(10),
    paddingHorizontal: s(28),
    borderRadius: s(12),
  },
  aboutCloseBtnText: {
    color: '#FFFFFF',
    fontSize: s(13),
    fontWeight: '600',
  },
});
