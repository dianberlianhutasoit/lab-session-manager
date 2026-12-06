import type { LabDoc, RoomDoc } from '@/types';

import type { RoomOption } from './components/AslabSessionFormModal';

// Ambil lokasi kelas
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

// Format lokasi kelas
export function formatLabPlace(lab: LabDoc, roomsById?: Map<string, RoomDoc>): string {
  const { building, labName } = getLabPlace(lab, roomsById);
  const parts =
    building && labName && building !== labName ? [building, labName] : [labName || building];
  return parts.filter(Boolean).join(' · ') || '-';
}

// Ubah ke opsi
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

// Susun opsi laboratorium
export function buildRoomOptions(rooms: RoomDoc[]): RoomOption[] {
  return rooms
    .filter((room) => room.isActive !== false)
    .map(roomToOption)
    .sort((a, b) => a.name.localeCompare(b.name));
}

// Opsi lokasi kelas
export function toRoomOption(lab: LabDoc, roomsById?: Map<string, RoomDoc>): RoomOption | null {
  const room = lab.roomId ? roomsById?.get(lab.roomId) : undefined;
  return room ? roomToOption(room) : null;
}
