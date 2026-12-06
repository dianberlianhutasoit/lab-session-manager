import { formatDateIndo, toLocalDateStr } from '@/components/aslab/aslab-date-picker-modal';
import type { LabDoc, SprintSessionDoc } from '@/types';

// Cek rentang bertumpuk
export function rangesOverlap(aStart: number, aEnd: number, bStart: number, bEnd: number): boolean {
  return aStart < bEnd && bStart < aEnd;
}

export interface SessionClash {
  session: SprintSessionDoc;
  lab: LabDoc;
  sameClass: boolean;
}

interface FindClashParams {
  labId: string;
  roomId?: string;
  start: number;
  end: number;
  labs: LabDoc[];
  sessions: SprintSessionDoc[];
  excludeSessionIds?: Set<string>;
}

// Cari sesi bentrok
export function findSessionClash({
  labId,
  roomId,
  start,
  end,
  labs,
  sessions,
  excludeSessionIds,
}: FindClashParams): SessionClash | null {
  const labById = new Map(labs.map((lab) => [lab.id, lab]));
  let best: SessionClash | null = null;
  let bestStart = Infinity;

  for (const session of sessions) {
    if (excludeSessionIds?.has(session.id)) continue;
    const lab = labById.get(session.labId);
    if (!lab || lab.isActive === false) continue;

    const sameClass = session.labId === labId;
    const sameRoom = Boolean(roomId) && lab.roomId === roomId;
    if (!sameClass && !sameRoom) continue;

    const sStart = new Date(session.startAt).getTime();
    const sEndRaw = new Date(session.endAt).getTime();
    if (Number.isNaN(sStart)) continue;
    const sEnd = Number.isNaN(sEndRaw) ? sStart : sEndRaw;

    if (rangesOverlap(start, end, sStart, sEnd) && sStart < bestStart) {
      best = { session, lab, sameClass };
      bestStart = sStart;
    }
  }
  return best;
}

// Format jam
function formatClock(date: Date): string {
  return `${String(date.getHours()).padStart(2, '0')}.${String(date.getMinutes()).padStart(2, '0')}`;
}

// Jelaskan sesi bentrok
export function describeSessionClash(clash: SessionClash, roomName?: string): string {
  const start = new Date(clash.session.startAt);
  const end = new Date(clash.session.endAt);
  const when = `${formatDateIndo(toLocalDateStr(start))}, ${formatClock(start)}–${formatClock(end)}`;
  const meeting = `Pertemuan ${clash.session.sessionNumber}`;

  if (clash.sameClass) {
    return `Jadwal bentrok dengan ${meeting} kelas ini (${when}). Pilih jam lain.`;
  }
  const place = roomName ? `${roomName} sudah dipakai` : 'Lab sudah dipakai';
  return `${place} kelas ${clash.lab.name} (${meeting}) pada ${when}. Pilih jam lain.`;
}
