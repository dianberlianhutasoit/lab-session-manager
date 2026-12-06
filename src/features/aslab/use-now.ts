import { useEffect, useState } from 'react';

// Hook waktu sekarang
export function useNow(intervalMs = 60 * 1000): number {
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), intervalMs);
    return () => clearInterval(id);
  }, [intervalMs]);

  return now;
}
