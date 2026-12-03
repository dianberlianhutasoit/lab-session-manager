import type { LabDoc, RoomDoc } from '@/types';

import type { RoomOption } from './components/AslabSessionFormModal';
import type { RoomFormInput } from './types';

/**
 * Tempat kelas (gedung & nama lab).
 * - Kelas yang sudah ditempatkan di laboratorium (`roomId`) memakai data ruangan dari koleksi `rooms`.
 * - Data lama tanpa `roomId` memakai salinan di dokumen kelas: gedung di `building`,
 *   nama lab di `location.address` (bila kosong, memakai nilai gedung).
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

/** Daftar laboratorium aktif untuk rekomendasi kolom Lab (diurutkan berdasarkan nama). */
export function buildRoomOptions(rooms: RoomDoc[]): RoomOption[] {
  return rooms
    .filter((room) => room.isActive)
    .map(roomToOption)
    .sort((a, b) => a.name.localeCompare(b.name));
}

/** Data form ruangan dari dokumen ruangan (untuk menyimpan ulang tanpa perubahan). */
export function roomToFormInput(room: RoomDoc): RoomFormInput {
  return {
    name: room.name,
    building: room.building,
    address: room.address,
    latitude: room.latitude,
    longitude: room.longitude,
    radiusMeters: room.radiusMeters,
    capacity: room.capacity,
  };
}

/** Satu laboratorium hasil migrasi beserta kelas lama yang akan ditempatkan di sana. */
export interface LegacyRoomGroup {
  key: string;
  /** Laboratorium yang sudah ada dengan nama sama; bila kosong, laboratorium baru dibuat. */
  existingRoom?: RoomDoc;
  /** Data laboratorium baru (diambil dari kelas pertama dalam kelompok). */
  input: RoomFormInput;
  labIds: string[];
}

export interface LegacyMigrationPlan {
  groups: LegacyRoomGroup[];
  /** Kelas lama yang belum ditempatkan di laboratorium (termasuk yang tidak bisa dimigrasi). */
  legacyCount: number;
  /** Kelas lama tanpa nama lab / koordinat yang valid: harus ditempatkan manual lewat Edit Kelas. */
  skippedLabIds: string[];
}

function isValidCoordinate(lat: number, lng: number): boolean {
  return (
    Number.isFinite(lat) &&
    Number.isFinite(lng) &&
    Math.abs(lat) <= 90 &&
    Math.abs(lng) <= 180 &&
    !(lat === 0 && lng === 0)
  );
}

/**
 * Rencana migrasi kelas lama (tanpa roomId) ke koleksi rooms:
 * kelas dikelompokkan per gedung + nama lab. Bila sudah ada laboratorium aktif dengan
 * nama yang sama, kelas ditempatkan di sana; bila belum, laboratorium baru dibuat dari
 * data lokasi kelas pertama dalam kelompok.
 */
export function planLegacyRoomMigration(labs: LabDoc[], rooms: RoomDoc[]): LegacyMigrationPlan {
  const roomByName = new Map(
    rooms.filter((room) => room.isActive).map((room) => [room.name.trim().toLowerCase(), room])
  );

  const legacy = labs.filter((lab) => lab.isActive !== false && !lab.roomId);
  const groups = new Map<string, LegacyRoomGroup>();
  const skippedLabIds: string[] = [];

  for (const lab of legacy) {
    const { building, labName } = getLabPlace(lab);
    const latitude = lab.location?.latitude ?? lab.latitude;
    const longitude = lab.location?.longitude ?? lab.longitude;
    const existingRoom = labName ? roomByName.get(labName.toLowerCase()) : undefined;

    if (!labName || (!existingRoom && !isValidCoordinate(latitude, longitude))) {
      skippedLabIds.push(lab.id);
      continue;
    }

    const key = existingRoom ? `room:${existingRoom.id}` : `new:${labName.toLowerCase()}`;
    const group = groups.get(key);
    if (group) {
      group.labIds.push(lab.id);
      continue;
    }
    const radius = lab.radiusMeters ?? lab.radius;
    groups.set(key, {
      key,
      existingRoom,
      input: {
        name: labName.slice(0, 100),
        building: (building || 'Gedung Laboratorium').slice(0, 100),
        latitude,
        longitude,
        radiusMeters: Number.isFinite(radius) && radius > 0 ? radius : 30,
      },
      labIds: [lab.id],
    });
  }

  return {
    groups: Array.from(groups.values()).sort((a, b) => a.input.name.localeCompare(b.input.name)),
    legacyCount: legacy.length,
    skippedLabIds,
  };
}

/** Lab dari satu kelas dalam bentuk RoomOption (untuk mode Tambah Sesi & Edit Kelas). */
export function toRoomOption(lab: LabDoc, roomsById?: Map<string, RoomDoc>): RoomOption | null {
  const room = lab.roomId ? roomsById?.get(lab.roomId) : undefined;
  if (room) return roomToOption(room);

  // Data lama tanpa roomId
  const { building, labName } = getLabPlace(lab);
  const latitude = lab.location?.latitude ?? lab.latitude;
  const longitude = lab.location?.longitude ?? lab.longitude;
  if (!labName || !Number.isFinite(latitude) || !Number.isFinite(longitude)) return null;
  return {
    key: `legacy:${labName.toLowerCase()}`,
    name: labName,
    building,
    latitude,
    longitude,
    radiusMeters: lab.radiusMeters ?? lab.radius ?? 30,
  };
}
