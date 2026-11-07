// Lagos wholesale market hours (typical): Mon–Sat, 08:00–18:00 WAT.
export const LAGOS = 'Africa/Lagos';
export const OPEN_HOUR = 8;
export const CLOSE_HOUR = 18;
export const OPEN_DAYS = new Set([1, 2, 3, 4, 5, 6]); // Mon–Sat

function lagosParts(now: Date) {
  const f = new Intl.DateTimeFormat('en-GB', { timeZone: LAGOS, hour: '2-digit', minute: '2-digit', weekday: 'short', hour12: false });
  const parts = Object.fromEntries(f.formatToParts(now).map((p) => [p.type, p.value]));
  const dow = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(parts.weekday);
  return { hour: Number(parts.hour) % 24, minute: Number(parts.minute), dow };
}

/** Minutes until the next open/close boundary, and whether markets are open now. */
export function marketStatus(now: Date) {
  const { hour, minute, dow } = lagosParts(now);
  const mins = hour * 60 + minute;
  const open = OPEN_DAYS.has(dow) && mins >= OPEN_HOUR * 60 && mins < CLOSE_HOUR * 60;
  if (open) return { open, minutes: CLOSE_HOUR * 60 - mins };
  // Next opening: today if before 8am on a market day, otherwise the next market day.
  let days = 0;
  let d = dow;
  if (!(OPEN_DAYS.has(dow) && mins < OPEN_HOUR * 60)) {
    do { d = (d + 1) % 7; days++; } while (!OPEN_DAYS.has(d));
  }
  return { open, minutes: days * 1440 + OPEN_HOUR * 60 - mins };
}

