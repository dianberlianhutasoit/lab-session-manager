import type { Coordinates, Lab, RadiusValidationResult, RoomDoc } from "@/types";

// Normalkan data ruangan
export function normalizeRoomDoc(id: string, raw: Record<string, unknown>): RoomDoc | null {
  const { name, building, latitude, longitude, radiusMeters, isActive, createdAt } = raw;
  if (typeof name !== 'string' || !name.trim() || typeof building !== 'string' ||
      !building.trim() || typeof latitude !== 'number' || !Number.isFinite(latitude) ||
      Math.abs(latitude) > 90 || typeof longitude !== 'number' || !Number.isFinite(longitude) ||
      Math.abs(longitude) > 180 || typeof radiusMeters !== 'number' ||
      !Number.isFinite(radiusMeters) || radiusMeters <= 0 || radiusMeters > 100000 ||
      typeof isActive !== 'boolean' || typeof createdAt !== 'string' ||
      !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,9})?(Z|[+-]\d{2}:\d{2})$/.test(createdAt)) return null;
  return { id, name, building, latitude, longitude, radiusMeters,
    address: typeof raw.address === 'string' ? raw.address : undefined,
    capacity: typeof raw.capacity === 'number' ? raw.capacity : undefined,
    createdAt,
    updatedAt: typeof raw.updatedAt === 'string' ? raw.updatedAt : undefined,
    isActive };
}

// Ambil ruangan aktif
export function resolveActiveRoom(rooms: RoomDoc[], id?: string): RoomDoc | undefined {
  return rooms.find(room => room.id === id && room.isActive !== false);
}

// Ambil ruangan impor
export function resolveImportedRoom(rooms: RoomDoc[], roomId?: string, name?: string, building?: string) {
  if (roomId?.trim()) return resolveActiveRoom(rooms, roomId.trim());
  if (!name?.trim()) return undefined;
  const matches = rooms.filter(room => room.isActive !== false &&
    normalizeRoom(room.name) === normalizeRoom(name) &&
    (!building?.trim() || normalizeRoom(room.building) === normalizeRoom(building)));
  return matches.length === 1 ? matches[0] : undefined;
}

// Salin field ruangan
export function roomMirror(room: RoomDoc) {
  const { id, building, latitude, longitude, radiusMeters, name } = room;
  return { roomId: id, building, latitude, longitude, radiusMeters, radius: radiusMeters,
    location: { name: building, address: name, latitude, longitude } };
}

export const EARTH_RADIUS_METERS = 6_371_000;

// Normalkan nama ruangan
export function normalizeRoom(value: string): string {
  return value.trim().toLocaleLowerCase("id-ID");
}

// Cari kelas ruangan
export function findLabForRoom(labs: Lab[], room?: string | null): Lab | undefined {
  if (!room || !room.trim()) return undefined;
  const normalizedRoom = normalizeRoom(room);

  const exact = labs.find(
    (lab) =>
      lab.id === room.trim() ||
      normalizeRoom(lab.name) === normalizedRoom ||
      (lab.code && normalizeRoom(lab.code) === normalizedRoom) ||
      normalizeRoom(lab.building) === normalizedRoom
  );
  if (exact) return exact;

  return labs.find((lab) => {
    const normName = normalizeRoom(lab.name);
    const normCode = lab.code ? normalizeRoom(lab.code) : "";
    return (
      normalizedRoom.includes(normName) ||
      normName.includes(normalizedRoom) ||
      (normCode && (normalizedRoom.includes(normCode) || normCode.includes(normalizedRoom)))
    );
  });
}

// Hitung jarak meter
export function distanceInMeters(
  latitude: number,
  longitude: number,
  targetLatitude: number,
  targetLongitude: number,
  roundForDisplay = true,
): number {
  // Ubah ke radian
  const toRadians = (degrees: number) => (degrees * Math.PI) / 180;
  const latitudeDelta = toRadians(targetLatitude - latitude);
  const longitudeDelta = toRadians(targetLongitude - longitude);
  const startLatitude = toRadians(latitude);
  const endLatitude = toRadians(targetLatitude);
  const haversine =
    Math.sin(latitudeDelta / 2) ** 2 +
    Math.cos(startLatitude) *
      Math.cos(endLatitude) *
      Math.sin(longitudeDelta / 2) ** 2;

  const distance = 2 * EARTH_RADIUS_METERS * Math.atan2(Math.sqrt(haversine), Math.sqrt(1 - haversine));
  return roundForDisplay ? Math.round(distance * 10) / 10 : distance;
}

// Validasi radius presensi
export function validateAttendanceGeofence(
  userCoords: Coordinates,
  lab: Lab
): RadiusValidationResult {
  const distance = distanceInMeters(
    userCoords.latitude,
    userCoords.longitude,
    lab.latitude,
    lab.longitude
  );

  return {
    isWithinRadius: distance <= lab.radius,
    distanceMeters: distance,
    maxRadiusMeters: lab.radius,
    userCoordinates: userCoords,
    labLocation: {
      room: lab.name,
      name: `${lab.name} (${lab.building})`,
      latitude: lab.latitude,
      longitude: lab.longitude,
      radiusMeters: lab.radius,
    },
  };
}
