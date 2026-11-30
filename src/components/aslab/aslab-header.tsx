import { Ionicons } from '@expo/vector-icons';
import React from 'react';
import { Dimensions, Image, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

const { width: SCREEN_WIDTH } = Dimensions.get('window');
const SCALE = Math.min(Math.max(SCREEN_WIDTH / 402, 0.85), 1.25);
const s = (val: number) => Math.round(val * SCALE);

const COLOR_MAROON = '#64102A';

type GreetingHeaderProps = {
  variant: 'greeting';
  title: string;
  subtitle: string;
  onNotificationPress: () => void;
  hasUnread?: boolean;
};

type PageHeaderProps = {
  variant: 'page';
  title: string;
  onBack?: () => void;
  rightIcon?: keyof typeof Ionicons.glyphMap;
  onRightPress?: () => void;
};

export type AslabHeaderProps = GreetingHeaderProps | PageHeaderProps;

/**
 * Header batik Aslab — gaya identik dengan header beranda Asisten Praktikum.
 * `greeting`: sapaan + lonceng notifikasi. `page`: tombol kembali + judul halaman.
 */
export function AslabHeader(props: AslabHeaderProps) {
  const insets = useSafeAreaInsets();

  return (
    <View
      style={[
        styles.headerBackground,
        props.variant === 'page' && styles.headerBackgroundCompact,
        { paddingTop: Math.max(insets.top, s(20)) + s(10) },
      ]}
    >
      <Image
        source={require('@/assets/images/bg_batik.png')}
        style={StyleSheet.absoluteFill}
        resizeMode="cover"
      />

      {props.variant === 'greeting' ? (
        <View style={styles.headerContentRow}>
          <View style={styles.headerTextGroup}>
            <Text style={styles.greetingTitle} numberOfLines={1}>
              {props.title}
            </Text>
            <Text style={styles.greetingSubtitle}>{props.subtitle}</Text>
          </View>

          <TouchableOpacity
            style={styles.iconButton}
            onPress={props.onNotificationPress}
            activeOpacity={0.7}
            hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
            accessibilityRole="button"
            accessibilityLabel="Buka notifikasi"
          >
            <Ionicons name="notifications" size={24} color="#FFFFFF" />
            {props.hasUnread ? <View style={styles.notificationBadgeDot} /> : null}
          </TouchableOpacity>
        </View>
      ) : (
        <View style={styles.headerContentRow}>
          {props.onBack ? (
            <TouchableOpacity
              style={styles.iconButton}
              onPress={props.onBack}
              activeOpacity={0.7}
              hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}
              accessibilityRole="button"
              accessibilityLabel="Kembali"
            >
              <Ionicons name="arrow-back" size={24} color="#FFFFFF" />
            </TouchableOpacity>
          ) : (
            <View style={styles.iconSpacer} />
          )}

          <Text style={styles.pageTitle} numberOfLines={1}>
            {props.title}
          </Text>

          {props.rightIcon && props.onRightPress ? (
            <TouchableOpacity
              style={styles.iconButton}
              onPress={props.onRightPress}
              activeOpacity={0.7}
              hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}
            >
              <Ionicons name={props.rightIcon} size={24} color="#FFFFFF" />
            </TouchableOpacity>
          ) : (
            <View style={styles.iconSpacer} />
          )}
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  headerBackground: {
    width: '100%',
    backgroundColor: COLOR_MAROON,
    paddingHorizontal: s(20),
    paddingBottom: s(22),
    position: 'relative',
    overflow: 'hidden',
  },
  headerBackgroundCompact: {
    paddingHorizontal: s(16),
    paddingBottom: s(18),
  },
  headerContentRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  headerTextGroup: {
    flex: 1,
  },
  greetingTitle: {
    fontSize: s(22),
    fontWeight: '700',
    color: '#FFFFFF',
    letterSpacing: 0.3,
  },
  greetingSubtitle: {
    fontSize: s(13.5),
    fontWeight: '400',
    color: 'rgba(255, 255, 255, 0.9)',
    marginTop: s(3),
  },
  iconButton: {
    padding: s(6),
    position: 'relative',
  },
  iconSpacer: {
    width: s(36),
  },
  notificationBadgeDot: {
    position: 'absolute',
    top: s(4),
    right: s(4),
    width: s(8),
    height: s(8),
    borderRadius: s(4),
    backgroundColor: '#EF4444',
    borderWidth: 1.5,
    borderColor: COLOR_MAROON,
  },
  pageTitle: {
    flex: 1,
    fontSize: s(17),
    fontWeight: '700',
    color: '#FFFFFF',
    textAlign: 'center',
  },
});
