import { Stack } from "expo-router";

// Navigasi role praktikan
export default function PraktikanLayout() {
  return (
    <Stack
      screenOptions={{
        headerStyle: { backgroundColor: "#1E1E2A" },
        headerTintColor: "#F8F8F2",
        headerTitleStyle: { fontWeight: "bold" },
      }}
    >
      <Stack.Screen name="index" options={{ title: "Beranda Praktikan", headerShown: false }} />
      <Stack.Screen name="jadwal" options={{ title: "Jadwal Praktikum", headerShown: false }} />
      <Stack.Screen name="[id]" options={{ title: "Detail Praktikum", headerShown: false }} />
      <Stack.Screen name="presensi" options={{ title: "Presensi", headerShown: false }} />
      <Stack.Screen name="riwayat" options={{ title: "Riwayat Kehadiran", headerShown: false }} />
      <Stack.Screen name="tagihan" options={{ title: "Tagihan Denda", headerShown: false }} />
      <Stack.Screen name="status-pembayaran" options={{ title: "Status Pembayaran", headerShown: false }} />
      <Stack.Screen name="monitoring" options={{ title: "Monitoring Presensi", headerShown: false }} />
      <Stack.Screen name="izin" options={{ title: "Pengajuan Izin", headerShown: false }} />
      <Stack.Screen name="detail-izin" options={{ title: "Detail Pengajuan Izin", headerShown: false }} />
      <Stack.Screen name="notifikasi" options={{ title: "Notifikasi", headerShown: false }} />
      <Stack.Screen name="profil" options={{ title: "Profil", headerShown: false }} />
    </Stack>
  );
}
