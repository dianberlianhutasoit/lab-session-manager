import React, { useState } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { LaboraColors } from '@/constants/theme';
import { useSessionContext } from '@/context/session-context';
import type { RoomDoc } from '@/types';
import { saveRoomInFirestore } from '../aslab-firestore';

const fields = ['name', 'building', 'address', 'latitude', 'longitude', 'radiusMeters'] as const;
const labels = ['Nama ruangan', 'Gedung', 'Alamat (opsional)', 'Latitude', 'Longitude', 'Radius (m)'];
const empty = { name: '', building: '', address: '', latitude: '', longitude: '', radiusMeters: '' };

// Modal master laboratorium
export function RoomMasterModal({ onClose }: { onClose: () => void }) {
  const { rooms } = useSessionContext();
  const [selected, setSelected] = useState<RoomDoc | null>(null);
  const [form, setForm] = useState(empty);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  // Pilih laboratorium
  const select = (room: RoomDoc | null) => {
    setSelected(room);
    setError('');
    setForm(room ? {
      name: room.name, building: room.building, address: room.address ?? '',
      latitude: String(room.latitude), longitude: String(room.longitude), radiusMeters: String(room.radiusMeters),
    } : empty);
  };
  // Simpan status laboratorium
  const save = async (isActive: boolean) => {
    setBusy(true);
    setError('');
    try {
      if (fields.slice(3).some(field => !form[field].trim())) throw new Error('Koordinat dan radius wajib diisi.');
      await saveRoomInFirestore({
        id: selected?.id ?? `room-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`,
        name: form.name.trim(), building: form.building.trim(), address: form.address.trim(),
        createdAt: selected ? selected.createdAt : new Date().toISOString(),
        latitude: Number(form.latitude), longitude: Number(form.longitude),
        radiusMeters: Number(form.radiusMeters), isActive,
      });
      select(null);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Gagal menyimpan ruangan.');
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal visible transparent animationType="fade" onRequestClose={onClose}>
      <View style={styles.overlay}>
        <ScrollView style={styles.dialog} keyboardShouldPersistTaps="handled">
          <Text style={styles.title}>Master Ruangan</Text>
          <Pressable disabled={busy} onPress={() => select(null)}><Text style={styles.action}>Tambah ruangan</Text></Pressable>
          {rooms.map(room => (
            <Pressable key={room.id} disabled={busy} onPress={() => select(room)}>
              <Text style={styles.action}>{room.name} · {room.building}{room.isActive === false ? ' (nonaktif)' : ''}</Text>
              <Text selectable>{room.id}</Text>
            </Pressable>
          ))}
          <Text style={styles.title}>{selected ? 'Edit ruangan' : 'Ruangan baru'}</Text>
          {fields.map((field, index) => (
            <View key={field}>
              <Text>{labels[index]}</Text>
              <TextInput style={styles.input} editable={!busy} value={form[field]}
                keyboardType={index >= 3 ? 'numbers-and-punctuation' : 'default'}
                onChangeText={value => setForm(current => ({ ...current, [field]: value }))} />
            </View>
          ))}
          {error ? <Text accessibilityRole="alert" style={styles.error}>{error}</Text> : null}
          <Pressable disabled={busy} onPress={() => void save(selected?.isActive !== false)}>
            <Text style={styles.action}>{busy ? 'Menyimpan…' : 'Simpan'}</Text>
          </Pressable>
          {selected && (
            <Pressable disabled={busy} onPress={() => void save(selected.isActive === false)}>
              <Text style={styles.action}>{selected.isActive === false ? 'Aktifkan' : 'Nonaktifkan'}</Text>
            </Pressable>
          )}
          <Pressable disabled={busy} onPress={onClose}><Text style={styles.action}>Tutup</Text></Pressable>
        </ScrollView>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  overlay: { flex: 1, backgroundColor: '#0007', justifyContent: 'center', padding: 20 },
  dialog: { backgroundColor: '#fff', borderRadius: 18, padding: 20, maxHeight: '90%' },
  title: { fontSize: 18, fontWeight: '700', marginVertical: 10 },
  input: { borderColor: '#CBD5E1', borderWidth: 1, borderRadius: 8, minHeight: 44, padding: 8, marginBottom: 8 },
  action: { color: LaboraColors.primary, fontWeight: '700', paddingVertical: 12 },
  error: { color: LaboraColors.danger },
});
