import { Ionicons } from '@expo/vector-icons';
import type { BottomTabBarProps } from 'expo-router/tabs';
import React from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

const COLOR_MAROON = '#64102A';
const COLOR_MUTED = '#8E7F7F';

type IconName = keyof typeof Ionicons.glyphMap;

const TAB_ITEMS: { name: string; label: string; icon: IconName; iconActive: IconName }[] = [
  { name: 'index', label: 'Beranda', icon: 'home-outline', iconActive: 'home' },
  { name: 'labs', label: 'Praktikum', icon: 'flask-outline', iconActive: 'flask' },
  { name: 'members', label: 'Anggota', icon: 'people-outline', iconActive: 'people' },
  { name: 'bulk', label: 'Import', icon: 'cloud-upload-outline', iconActive: 'cloud-upload' },
  { name: 'profil', label: 'Profil', icon: 'person-outline', iconActive: 'person' },
];

/** Rute (aslab) yang merupakan sub-halaman: navbar disembunyikan, sama seperti sub-halaman asprak. */
const HIDDEN_ON_ROUTES = new Set([
  'notifikasi',
  'keuangan',
  'lab/[id]',
  'jadwal',
  'laboratorium/index',
  'laboratorium/[id]',
]);

/**
 * Sub-halaman yang navbar-nya tetap tampil, dengan tab induk tetap ditandai aktif
 * (pola drill-down: pengguna tetap tahu sedang di bagian mana).
 */
const PARENT_TAB_OF_ROUTE: Record<string, string> = {
  'praktikum/[id]': 'labs',
  'kelas/[id]': 'labs',
};

/**
 * Navbar Aslab — gaya identik dengan navbar Asisten Praktikum
 * (5 tab datar, tanpa tombol melayang).
 */
export function AslabTabBar({ state, emitter, navigateToTab }: BottomTabBarProps) {
  const insets = useSafeAreaInsets();
  const activeRouteName = state.routes[state.index]?.name;

  if (activeRouteName && HIDDEN_ON_ROUTES.has(activeRouteName)) {
    return null;
  }

  return (
    <View style={[styles.tabBarContainer, { paddingBottom: Math.max(insets.bottom, 8) }]}>
      {TAB_ITEMS.map((item) => {
        const route = state.routes.find((r) => r.name === item.name);
        if (!route) return null;
        const isCurrentRoute = activeRouteName === item.name;
        const isActive =
          isCurrentRoute ||
          (activeRouteName !== undefined && PARENT_TAB_OF_ROUTE[activeRouteName] === item.name);

        const onPress = () => {
          const event = emitter.emit({
            type: 'tabPress',
            target: route.key,
            canPreventDefault: true,
          });
          // Dari sub-halaman, menekan tab induk kembali ke halaman utamanya
          if (!isCurrentRoute && !event.defaultPrevented) {
            navigateToTab(route.key);
          }
        };

        return (
          <TouchableOpacity
            key={item.name}
            style={styles.tabItem}
            onPress={onPress}
            activeOpacity={0.7}
            accessibilityRole="tab"
            accessibilityState={{ selected: isActive }}
            accessibilityLabel={item.label}
          >
            <Ionicons
              name={isActive ? item.iconActive : item.icon}
              size={22}
              color={isActive ? COLOR_MAROON : COLOR_MUTED}
            />
            <Text style={[styles.tabLabel, isActive && styles.tabLabelActive]}>{item.label}</Text>
          </TouchableOpacity>
        );
      })}
    </View>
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
});
