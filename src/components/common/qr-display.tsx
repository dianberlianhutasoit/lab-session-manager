import createQrCode from 'qrcode-generator';
import { useMemo } from 'react';
import { View } from 'react-native';
import Svg, { Path, Rect } from 'react-native-svg';

interface QRDisplayProps {
  value: string;
  size?: number;
  bgColor?: string;
  fgColor?: string;
  /** Quiet zone (area kosong di tepi QR) dalam satuan modul */
  margin?: number;
}

/**
 * QR digambar sebagai satu <Path> SVG agar ringan: satu elemen untuk seluruh
 * modul gelap, bukan satu View per modul.
 */
export function QRDisplay({
  value,
  size = 200,
  bgColor = '#FFFFFF',
  fgColor = '#000000',
  margin = 2,
}: QRDisplayProps) {
  const qr = useMemo(() => {
    if (!value) return null;
    try {
      // 0 = ukuran otomatis, 'M' = koreksi galat ~15%
      const code = createQrCode(0, 'M');
      code.addData(value);
      code.make();
      const count = code.getModuleCount();
      let path = '';
      for (let row = 0; row < count; row++) {
        for (let col = 0; col < count; col++) {
          if (code.isDark(row, col)) path += `M${col + margin} ${row + margin}h1v1h-1z`;
        }
      }
      return { path, total: count + margin * 2 };
    } catch {
      return null;
    }
  }, [value, margin]);

  if (!qr) {
    return <View style={{ width: size, height: size, backgroundColor: bgColor }} />;
  }

  return (
    <Svg width={size} height={size} viewBox={`0 0 ${qr.total} ${qr.total}`}>
      <Rect width={qr.total} height={qr.total} fill={bgColor} />
      <Path d={qr.path} fill={fgColor} />
    </Svg>
  );
}
