/**
 * Judul kelas untuk tampilan: "Sistem Operasi A1" (praktikum + nama kelas).
 * Tidak ditulis dobel bila nama kelas sudah diawali nama praktikum.
 */
export function formatClassTitle(courseName: string | undefined, className: string | undefined, fallback = ''): string {
  const course = courseName?.trim();
  const name = className?.trim() ?? '';
  if (!course) return name || fallback;
  if (!name || name.toLowerCase().startsWith(course.toLowerCase())) return name || course;
  return `${course} ${name}`;
}
