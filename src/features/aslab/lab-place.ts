import type { LabDoc } from '@/types';

import type { RoomOption } from './components/AslabSessionFormModal';

/**
 * Tempat kelas pada dokumen `labs`:
 * - gedung disimpan di `building` (sama dengan `location.name`)
 * - nama lab/ruang disimpan di `location.address`
 * Data lama yang belum memisahkan keduanya memakai nilai gedung untuk lab.
 */
export function getLabPlace(lab: LabDoc): { building: string; labName: string } {
  const building = (lab.building || lab.location?.name || '').trim();
  const labName = (lab.location?.address || building).trim();
  return { building, labName };
}

/** "Gedung A · Lab Komputer 1" (nilai yang sama tidak diulang). */
export function formatLabPlace(lab: LabDoc): string {
  const { building, labName } = getLabPlace(lab);
  const parts = building && labName && building !== labName ? [building, labName] : [labName || building];
  return parts.filter(Boolean).join(' · ') || '-';
}

/** Daftar lab terdaftar (unik per nama lab) beserta gedung & titik geofence-nya. */
export function buildRoomOptions(labs: LabDoc[]): RoomOption[] {
  const map = new Map<string, RoomOption>();
  for (const lab of labs) {
    const { building, labName } = getLabPlace(lab);
    const latitude = lab.location?.latitude ?? lab.latitude;
    const longitude = lab.location?.longitude ?? lab.longitude;
    if (!labName || !Number.isFinite(latitude) || !Number.isFinite(longitude)) continue;
    const key = labName.toLowerCase();
    if (map.has(key)) continue;
    map.set(key, {
      key,
      name: labName,
      building,
      latitude,
      longitude,
      radiusMeters: lab.radiusMeters ?? lab.radius ?? 30,
    });
  }
  return Array.from(map.values()).sort((a, b) => a.name.localeCompare(b.name));
}

/** Lab dari satu kelas dalam bentuk RoomOption (untuk mode Tambah Sesi). */
export function toRoomOption(lab: LabDoc): RoomOption | null {
  const { building, labName } = getLabPlace(lab);
  const latitude = lab.location?.latitude ?? lab.latitude;
  const longitude = lab.location?.longitude ?? lab.longitude;
  if (!labName || !Number.isFinite(latitude) || !Number.isFinite(longitude)) return null;
  return {
    key: labName.toLowerCase(),
    name: labName,
    building,
    latitude,
    longitude,
    radiusMeters: lab.radiusMeters ?? lab.radius ?? 30,
  };
}
