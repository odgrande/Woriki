import { useEffect, useState } from 'react';

/** Seconds left until `until`, ticking every second; 0 once it has passed. */
export function useSecondsLeft(until: string | number | null | undefined) {
  const end = until == null ? null : typeof until === 'number' ? until : Date.parse(until);
  const calc = () => (end === null ? 0 : Math.max(0, Math.ceil((end - Date.now()) / 1000)));
  const [left, setLeft] = useState(calc);
  useEffect(() => {
    setLeft(calc());
    if (end === null) return;
    const id = window.setInterval(() => setLeft(calc()), 1000);
    return () => window.clearInterval(id);
  }, [end]); // eslint-disable-line react-hooks/exhaustive-deps
  return left;
}

export const mmss = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
