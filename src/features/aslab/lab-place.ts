import type { LabDoc, RoomDoc } from '@/types';

import type { RoomOption } from './components/AslabSessionFormModal';

/**
 * Gedung & nama lab sebuah kelas. Sumber utama: koleksi `rooms` (roomId).
 * `labs` dari AslabContext sudah dilengkapi roomMirror, jadi fallback ke field kelas tetap aman.
 */
export function getLabPlace(
  lab: LabDoc,
  roomsById?: Map<string, RoomDoc>
): { building: string; labName: string } {
  const room = lab.roomId ? roomsById?.get(lab.roomId) : undefined;
  if (room) return { building: room.building, labName: room.name };
  const building = (lab.building || lab.location?.name || '').trim();
  const labName = (lab.location?.address || building).trim();
  return { building, labName };
}

/** "Gedung A · Lab A" (nilai yang sama tidak diulang). */
export function formatLabPlace(lab: LabDoc, roomsById?: Map<string, RoomDoc>): string {
  const { building, labName } = getLabPlace(lab, roomsById);
  const parts =
    building && labName && building !== labName ? [building, labName] : [labName || building];
  return parts.filter(Boolean).join(' · ') || '-';
}

/** Ruangan dalam bentuk pilihan Lab pada form (key = id ruangan). */
export function roomToOption(room: RoomDoc): RoomOption {
  return {
    key: room.id,
    name: room.name,
    building: room.building,
    address: room.address,
    latitude: room.latitude,
    longitude: room.longitude,
    radiusMeters: room.radiusMeters,
  };
}

/** Laboratorium aktif untuk rekomendasi kolom Lab (diurutkan berdasarkan nama). */
export function buildRoomOptions(rooms: RoomDoc[]): RoomOption[] {
  return rooms
    .filter((room) => room.isActive !== false)
    .map(roomToOption)
    .sort((a, b) => a.name.localeCompare(b.name));
}

/** Lab dari satu kelas sebagai RoomOption (mode Tambah Sesi & Edit Kelas). */
export function toRoomOption(lab: LabDoc, roomsById?: Map<string, RoomDoc>): RoomOption | null {
  const room = lab.roomId ? roomsById?.get(lab.roomId) : undefined;
  return room ? roomToOption(room) : null;
}
