import { useEffect, useState } from 'react';

/**
 * Waktu saat ini (epoch ms) yang diperbarui berkala, agar perhitungan
 * berbasis waktu (sesi berikutnya, notifikasi terbaru) tetap murni saat render.
 */
export function useNow(intervalMs = 60 * 1000): number {
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), intervalMs);
    return () => clearInterval(id);
  }, [intervalMs]);

  return now;
}
