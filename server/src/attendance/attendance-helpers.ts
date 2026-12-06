export interface Coordinates {
  latitude: number;
  longitude: number;
}

// Validasi koordinat lokasi
export function validateCoordinates(value: unknown): value is Coordinates {
  if (!value || typeof value !== 'object') return false;
  const coordinates = value as Partial<Coordinates>;
  return typeof coordinates.latitude === 'number' &&
    Number.isFinite(coordinates.latitude) &&
    coordinates.latitude >= -90 && coordinates.latitude <= 90 &&
    typeof coordinates.longitude === 'number' &&
    Number.isFinite(coordinates.longitude) &&
    coordinates.longitude >= -180 && coordinates.longitude <= 180;
}

// Hitung jarak meter
export function distanceInMeters(from: Coordinates, to: Coordinates): number {
  // Ubah ke radian
  const radians = (degrees: number) => degrees * (Math.PI / 180);
  const latitudeDelta = radians(to.latitude - from.latitude);
  const longitudeDelta = radians(to.longitude - from.longitude);
  const value = Math.sin(latitudeDelta / 2) ** 2 +
    Math.cos(radians(from.latitude)) * Math.cos(radians(to.latitude)) *
    Math.sin(longitudeDelta / 2) ** 2;
  return 6_371_000 * 2 * Math.atan2(Math.sqrt(value), Math.sqrt(1 - value));
}

// Cek dalam radius
export function isInsideGeofence(
  user: Coordinates,
  lab: Coordinates,
  radiusMeters: number,
): boolean {
  if (!Number.isFinite(radiusMeters) || radiusMeters <= 0) return false;
  return distanceInMeters(user, lab) <= radiusMeters;
}

// Hitung keterlambatan presensi
export function calculateLateness(
  sessionStartAt: string | Date,
  checkedInAt: string | Date,
  gracePeriodMinutes: number,
): { isLate: boolean; lateMinutes: number } {
  const start = new Date(sessionStartAt).getTime();
  const checkedIn = new Date(checkedInAt).getTime();
  if (!Number.isFinite(start) || !Number.isFinite(checkedIn)) {
    throw new Error('Waktu sesi atau presensi tidak valid.');
  }
  if (!Number.isFinite(gracePeriodMinutes) || gracePeriodMinutes < 0) {
    throw new Error('Grace period laboratorium tidak valid.');
  }
  const lateByMs = checkedIn - (start + gracePeriodMinutes * 60_000);
  return {
    isLate: lateByMs > 0,
    lateMinutes: lateByMs > 0 ? Math.ceil(lateByMs / 60_000) : 0,
  };
}
// Tentukan jendela sesi
export function sessionWindow(session: { startAt?: unknown; endAt?: unknown }, now: number) {
  const start = typeof session.startAt === 'string' ? Date.parse(session.startAt) : NaN;
  const end = typeof session.endAt === 'string' ? Date.parse(session.endAt) : NaN;
  if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) return 'invalid';
  if (now < start) return 'early';
  return now >= end ? 'expired' : 'active';
}
