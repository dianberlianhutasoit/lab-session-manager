import { Feather } from '@expo/vector-icons';
import * as Location from 'expo-location';
import React, { useState } from 'react';
import {
  ActivityIndicator,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';

import { LaboraColors } from '@/constants/theme';
import type { RoomDoc } from '@/types';
import type { RoomFormInput } from '../types';

interface AslabRoomFormModalProps {
  visible: boolean;
  /** Diisi untuk mode Edit; kosong untuk Tambah. */
  initialData?: RoomDoc | null;
  /** Nama lab aktif lain, untuk mencegah nama ganda. */
  existingNames: string[];
  onClose: () => void;
  onSubmit: (input: RoomFormInput) => Promise<void>;
}

const DEFAULT_RADIUS = 30;

export function AslabRoomFormModal(props: AslabRoomFormModalProps) {
  const { visible, initialData, onClose } = props;
  const formKey = `${visible ? 'open' : 'closed'}-${initialData?.id ?? 'new'}`;
  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <View style={styles.overlay}>
        <Pressable style={styles.backdrop} onPress={onClose} />
        <RoomFormContent key={formKey} {...props} />
      </View>
    </Modal>
  );
}

/** Hanya angka (tanpa titik/koma/spasi) */
function digitsOnly(text: string) {
  return text.replace(/[^0-9]/g, '');
}

function RoomFormContent({ initialData, existingNames, onClose, onSubmit }: AslabRoomFormModalProps) {
  const isEditing = Boolean(initialData);

  const [name, setName] = useState(initialData?.name ?? '');
  const [building, setBuilding] = useState(initialData?.building ?? '');
  const [address, setAddress] = useState(initialData?.address ?? '');
  const [latitude, setLatitude] = useState(
    initialData ? String(initialData.latitude) : ''
  );
  const [longitude, setLongitude] = useState(
    initialData ? String(initialData.longitude) : ''
  );
  const [radiusMeters, setRadiusMeters] = useState(
    String(initialData?.radiusMeters ?? DEFAULT_RADIUS)
  );
  const [capacity, setCapacity] = useState(
    initialData?.capacity !== undefined ? String(initialData.capacity) : ''
  );

  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [fetchingGps, setFetchingGps] = useState(false);

  const handleFetchGps = async () => {
    try {
      setFetchingGps(true);
      setError(null);
      const { status } = await Location.requestForegroundPermissionsAsync();
      if (status !== 'granted') {
        setError('Izin akses lokasi tidak diberikan.');
        return;
      }
      const pos = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.High });
      setLatitude(pos.coords.latitude.toFixed(6));
      setLongitude(pos.coords.longitude.toFixed(6));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal mengambil koordinat GPS.');
    } finally {
      setFetchingGps(false);
    }
  };

  const handleSave = async () => {
    const trimmedName = name.trim();
    const lat = Number.parseFloat(latitude);
    const lng = Number.parseFloat(longitude);
    const radius = Number.parseInt(radiusMeters, 10);
    const cap = capacity.trim() ? Number.parseInt(capacity, 10) : undefined;

    if (!trimmedName) {
      setError('Nama laboratorium wajib diisi.');
      return;
    }
    const isDuplicate = existingNames.some(
      (n) => n.trim().toLowerCase() === trimmedName.toLowerCase()
    );
    if (isDuplicate) {
      setError(`Laboratorium "${trimmedName}" sudah ada.`);
      return;
    }
    if (!building.trim()) {
      setError('Nama gedung wajib diisi.');
      return;
    }
    if (Number.isNaN(lat) || lat < -90 || lat > 90 || Number.isNaN(lng) || lng < -180 || lng > 180) {
      setError('Koordinat belum valid. Gunakan tombol GPS atau isi latitude dan longitude.');
      return;
    }
    if (Number.isNaN(radius) || radius <= 0) {
      setError('Radius presensi harus lebih dari 0 meter.');
      return;
    }
    if (cap !== undefined && (Number.isNaN(cap) || cap <= 0)) {
      setError('Kapasitas harus berupa angka positif.');
      return;
    }

    setError(null);
    setBusy(true);
    try {
      await onSubmit({
        name: trimmedName,
        building: building.trim(),
        address: address.trim() || undefined,
        latitude: lat,
        longitude: lng,
        radiusMeters: radius,
        capacity: cap,
      });
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal menyimpan laboratorium.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <View style={styles.dialog}>
      <View style={styles.header}>
        <View style={{ flex: 1 }}>
          <Text style={styles.title}>{isEditing ? 'Edit Laboratorium' : 'Tambah Laboratorium'}</Text>
          <Text style={styles.subtitle}>
            Ruangan tempat kelas praktikum dilaksanakan, beserta titik lokasi presensinya.
          </Text>
        </View>
        <TouchableOpacity onPress={onClose} style={styles.closeBtn}>
          <Feather name="x" size={18} color={LaboraColors.textSecondary} />
        </TouchableOpacity>
      </View>

      <ScrollView
        style={styles.body}
        contentContainerStyle={styles.bodyContent}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
      >
        {error ? (
          <View style={styles.errorBox}>
            <Feather name="alert-circle" size={14} color={LaboraColors.danger} />
            <Text style={styles.errorText}>{error}</Text>
          </View>
        ) : null}

        <View style={styles.fieldGroup}>
          <Text style={styles.label}>Nama Laboratorium *</Text>
          <TextInput
            style={styles.input}
            placeholder="Contoh: Lab A"
            placeholderTextColor={LaboraColors.textMuted}
            value={name}
            onChangeText={setName}
          />
        </View>

        <View style={styles.row}>
          <View style={[styles.fieldGroup, { flex: 1 }]}>
            <Text style={styles.label}>Gedung *</Text>
            <TextInput
              style={styles.input}
              placeholder="Gedung A"
              placeholderTextColor={LaboraColors.textMuted}
              value={building}
              onChangeText={setBuilding}
            />
          </View>
          <View style={[styles.fieldGroup, { flex: 1 }]}>
            <Text style={styles.label}>Lantai / Ruang</Text>
            <TextInput
              style={styles.input}
              placeholder="Lt. 2, R. 201"
              placeholderTextColor={LaboraColors.textMuted}
              value={address}
              onChangeText={setAddress}
            />
          </View>
        </View>

        {/* Titik lokasi presensi */}
        <View style={styles.locationCard}>
          <View style={styles.locationHeader}>
            <Feather name="map-pin" size={15} color={LaboraColors.primary} />
            <Text style={styles.locationTitle}>Lokasi Presensi</Text>
          </View>

          <TouchableOpacity
            style={styles.gpsBtn}
            onPress={() => void handleFetchGps()}
            disabled={fetchingGps}
            activeOpacity={0.8}
          >
            {fetchingGps ? (
              <ActivityIndicator size="small" color={LaboraColors.primary} />
            ) : (
              <>
                <Feather name="crosshair" size={15} color={LaboraColors.primary} />
                <Text style={styles.gpsBtnText}>Isi Otomatis Koordinat GPS Saat Ini</Text>
              </>
            )}
          </TouchableOpacity>

          <View style={styles.row}>
            <View style={[styles.fieldGroup, { flex: 1 }]}>
              <Text style={styles.label}>Latitude *</Text>
              <TextInput
                style={styles.input}
                keyboardType="numeric"
                placeholder="-7.048253"
                placeholderTextColor={LaboraColors.textMuted}
                value={latitude}
                onChangeText={setLatitude}
              />
            </View>
            <View style={[styles.fieldGroup, { flex: 1 }]}>
              <Text style={styles.label}>Longitude *</Text>
              <TextInput
                style={styles.input}
                keyboardType="numeric"
                placeholder="110.440842"
                placeholderTextColor={LaboraColors.textMuted}
                value={longitude}
                onChangeText={setLongitude}
              />
            </View>
          </View>

          <View style={styles.row}>
            <View style={[styles.fieldGroup, { flex: 1 }]}>
              <Text style={styles.label}>Radius (m) *</Text>
              <TextInput
                style={styles.input}
                keyboardType="number-pad"
                placeholder="30"
                placeholderTextColor={LaboraColors.textMuted}
                value={radiusMeters}
                onChangeText={(t) => setRadiusMeters(digitsOnly(t))}
                maxLength={5}
              />
            </View>
            <View style={[styles.fieldGroup, { flex: 1 }]}>
              <Text style={styles.label}>Kapasitas Kursi</Text>
              <TextInput
                style={styles.input}
                keyboardType="number-pad"
                placeholder="40"
                placeholderTextColor={LaboraColors.textMuted}
                value={capacity}
                onChangeText={(t) => setCapacity(digitsOnly(t))}
                maxLength={5}
              />
            </View>
          </View>

          {isEditing ? (
            <Text style={styles.hint}>
              Perubahan lokasi dan radius otomatis diterapkan ke semua kelas di laboratorium ini.
            </Text>
          ) : null}
        </View>
      </ScrollView>

      <View style={styles.footer}>
        <TouchableOpacity style={styles.cancelBtn} onPress={onClose} disabled={busy}>
          <Text style={styles.cancelText}>Batal</Text>
        </TouchableOpacity>
        <TouchableOpacity
          style={[styles.saveBtn, busy && { opacity: 0.7 }]}
          onPress={() => void handleSave()}
          disabled={busy}
        >
          {busy ? (
            <ActivityIndicator size="small" color="#FFFFFF" />
          ) : (
            <Text style={styles.saveText}>{isEditing ? 'Simpan Perubahan' : 'Simpan'}</Text>
          )}
        </TouchableOpacity>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    backgroundColor: 'rgba(31, 21, 26, 0.5)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 16,
  },
  backdrop: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    left: 0,
    right: 0,
  },
  dialog: {
    width: '100%',
    maxWidth: 520,
    maxHeight: '90%',
    backgroundColor: LaboraColors.surface,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: LaboraColors.cardBorder,
    overflow: 'hidden',
  },
  header: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    padding: 18,
    borderBottomWidth: 1,
    borderBottomColor: LaboraColors.cardBorder,
    gap: 12,
  },
  title: {
    fontSize: 17,
    fontWeight: '700',
    color: LaboraColors.textPrimary,
  },
  subtitle: {
    fontSize: 12.5,
    color: LaboraColors.textSecondary,
    marginTop: 2,
  },
  closeBtn: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: LaboraColors.surfaceMuted,
    alignItems: 'center',
    justifyContent: 'center',
  },
  body: {
    maxHeight: 520,
  },
  bodyContent: {
    padding: 18,
    gap: 14,
  },
  errorBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    padding: 10,
    borderRadius: 10,
    backgroundColor: LaboraColors.dangerSoft,
    borderWidth: 1,
    borderColor: LaboraColors.dangerBorder,
  },
  errorText: {
    flex: 1,
    fontSize: 12.5,
    color: LaboraColors.danger,
    fontWeight: '500',
  },
  fieldGroup: {
    gap: 6,
  },
  label: {
    fontSize: 12.5,
    fontWeight: '600',
    color: LaboraColors.textPrimary,
  },
  input: {
    borderWidth: 1,
    borderColor: LaboraColors.inputBorder,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 14,
    color: LaboraColors.textPrimary,
    backgroundColor: LaboraColors.background,
  },
  row: {
    flexDirection: 'row',
    gap: 10,
  },
  hint: {
    fontSize: 11.5,
    color: LaboraColors.textSecondary,
  },
  locationCard: {
    padding: 14,
    borderRadius: 14,
    backgroundColor: LaboraColors.primarySoft,
    borderWidth: 1,
    borderColor: LaboraColors.primaryBorder,
    gap: 10,
  },
  locationHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
  },
  locationTitle: {
    fontSize: 13,
    fontWeight: '700',
    color: LaboraColors.primary,
  },
  gpsBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingVertical: 11,
    borderRadius: 12,
    borderWidth: 1,
    borderStyle: 'dashed',
    borderColor: LaboraColors.primary,
    backgroundColor: '#FFFFFF',
  },
  gpsBtnText: {
    fontSize: 13,
    fontWeight: '600',
    color: LaboraColors.primary,
  },
  footer: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    gap: 10,
    padding: 16,
    borderTopWidth: 1,
    borderTopColor: LaboraColors.cardBorder,
  },
  cancelBtn: {
    paddingHorizontal: 16,
    paddingVertical: 11,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: LaboraColors.inputBorder,
  },
  cancelText: {
    fontSize: 13.5,
    fontWeight: '600',
    color: LaboraColors.textSecondary,
  },
  saveBtn: {
    paddingHorizontal: 18,
    paddingVertical: 11,
    borderRadius: 12,
    backgroundColor: LaboraColors.primary,
    minWidth: 124,
    alignItems: 'center',
  },
  saveText: {
    fontSize: 13.5,
    fontWeight: '700',
    color: '#FFFFFF',
  },
});
