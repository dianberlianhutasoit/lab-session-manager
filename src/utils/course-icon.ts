import type { Ionicons } from '@expo/vector-icons';

export type CourseIconName = keyof typeof Ionicons.glyphMap;

/**
 * Ikon kartu mata praktikum berdasarkan nama mata praktikum (atau judul kelas yang memuatnya).
 * Tanpa kata kunci yang cocok → `fallback` (bawaan gelas kimia, ikon umum Labora).
 */
export function pickCourseIcon(
  name: string | null | undefined,
  fallback: CourseIconName = 'flask-outline'
): CourseIconName {
  const n = (name ?? '').toLowerCase();
  if (n.includes('basis data') || n.includes('database')) return 'server-outline';
  if (n.includes('web') || n.includes('platform') || n.includes('mobile')) return 'laptop-outline';
  if (n.includes('sistem operasi') || n.includes('jaringan')) return 'settings-outline';
  if (n.includes('machine') || n.includes('kecerdasan') || n.includes('data mining'))
    return 'hardware-chip-outline';
  if (n.includes('struktur') || n.includes('algoritma') || n.includes('pemrograman'))
    return 'code-slash-outline';
  return fallback;
}

/** Versi ikon solid (tanpa "-outline"), untuk kotak ikon berlatar warna. */
export function pickCourseIconSolid(name: string | null | undefined): CourseIconName {
  return pickCourseIcon(name).replace(/-outline$/, '') as CourseIconName;
}
