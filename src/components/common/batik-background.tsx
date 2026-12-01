import React from 'react';
import { Image, StyleSheet, View } from 'react-native';

/**
 * Latar motif batik untuk header (semua role).
 * Letakkan sebagai anak pertama di dalam container header yang `overflow: 'hidden'`.
 *
 * - Pembungkus View `absoluteFill` (top/left/right/bottom: 0) menempel ke keempat sisi
 *   header termasuk area padding, sehingga ukurannya selalu sama dengan latar maroon.
 *   (Persentase langsung pada Image absolut dihitung dari area isi tanpa padding.)
 * - Image mengisi 100% pembungkus (tanpa padding) dengan `cover`: proporsi tetap,
 *   kelebihan dipotong. Gambar sumber 1608x520 agar tetap tajam di tablet.
 */
export function BatikBackground() {
  return (
    <View style={StyleSheet.absoluteFill} pointerEvents="none">
      <Image
        source={require('@/assets/images/bg_batik.png')}
        style={styles.batik}
        resizeMode="cover"
      />
    </View>
  );
}

const styles = StyleSheet.create({
  batik: {
    width: '100%',
    height: '100%',
  },
});
