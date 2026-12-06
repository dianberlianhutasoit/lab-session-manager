import React from 'react';
import { Image, StyleSheet, View } from 'react-native';

// Latar motif batik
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
