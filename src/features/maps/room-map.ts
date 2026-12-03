import type { Lab, LabClass, RoomDoc, Schedule, Session } from '@/types';
import { formatClassTitle } from '@/utils/class-title';

/** Satu titik di peta: ruangan dari `rooms`, bukan kelas. */
export interface MapRoom {
  id: string;
  name: string;
  building: string;
  address?: string;
  latitude: number;
  longitude: number;
  radiusMeters: number;
  capacity?: number;
  /** Kelas aktif yang memakai ruangan ini, mis. "Sistem Operasi A1". */
  classTitles: string[];
}

export interface RoomActivityItem {
  session: Session;
  schedule: Schedule;
  /** "Sistem Operasi A1" */
  classTitle: string;
}

export interface RoomActivity {
  ongoing: RoomActivityItem | null;
  next: RoomActivityItem | null;
}

/** Pencarian ruangan: nama, gedung, alamat, atau kelas yang memakai ruangan itu. */
export function matchesRoomQuery(room: MapRoom, query: string): boolean {
  const needle = query.trim().toLowerCase();
  if (!needle) return true;
  return [room.name, room.building, room.address ?? '', ...room.classTitles]
    .some((value) => value.toLowerCase().includes(needle));
}

/** Ruangan aktif dengan daftar kelas yang memakainya. */
export function buildMapRooms(rooms: RoomDoc[], labs: Lab[], classes: LabClass[]): MapRoom[] {
  return rooms
    .filter((room) => room.isActive !== false)
    .map((room) => {
      const classTitles = labs
        .filter((lab) => lab.roomId === room.id && lab.isActive !== false)
        .map((lab) => {
          const info = classes.find((item) => item.id === lab.id);
          return formatClassTitle(info?.title, lab.name, lab.name);
        })
        .filter(Boolean)
        .sort((a, b) => a.localeCompare(b, 'id'));
      return {
        id: room.id,
        name: room.name,
        building: room.building,
        address: room.address?.trim() || undefined,
        latitude: room.latitude,
        longitude: room.longitude,
        radiusMeters: room.radiusMeters,
        capacity: room.capacity,
        classTitles,
      };
    })
    .sort((a, b) => a.name.localeCompare(b.name, 'id'));
}

/**
 * Sesi berlangsung dan berikutnya di satu ruangan, dikelompokkan lewat `session.roomId`
 * (sesi yang dipindah ruangan ikut ruangan barunya). Hanya OPEN dan SCHEDULED yang belum berakhir.
 */
export function getRoomActivity(
  roomId: string,
  sessions: Session[],
  schedules: Schedule[],
  now: number
): RoomActivity {
  const items = sessions.flatMap((session): RoomActivityItem[] => {
    if (session.roomId !== roomId) return [];
    if (session.status !== 'OPEN' && session.status !== 'SCHEDULED') return [];
    const schedule = schedules.find((item) => item.id === session.scheduleId);
    if (!schedule) return [];
    return [{ session, schedule, classTitle: formatClassTitle(schedule.courseName, schedule.className, schedule.title) }];
  });
  const startOf = (item: RoomActivityItem) => Date.parse(item.session.startAt ?? '') || 0;
  const endOf = (item: RoomActivityItem) => Date.parse(item.session.endAt ?? '');

  const ongoing = items
    .filter((item) => item.session.status === 'OPEN')
    .sort((a, b) => startOf(a) - startOf(b))[0] ?? null;
  const next = items
    .filter((item) => item.session.status === 'SCHEDULED' && !(endOf(item) <= now))
    .sort((a, b) => startOf(a) - startOf(b))[0] ?? null;
  return { ongoing, next };
}
