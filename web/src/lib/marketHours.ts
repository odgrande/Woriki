// Market hours, like a real market, in Lagos time (WAT): the same hours as the Lagos markets in
// the footer clock (taken from lib/market), Monday to Saturday 8am–6pm. Outside them buyers still order;
// sellers pack from 8am. A store's own hours give its "Open now" or "Closed · opens 8:00am".
// Only lib/market (no browser code), so the tests can load it.
import { CLOSE_HOUR, OPEN_DAYS, OPEN_HOUR } from './market.ts';

export type OpenHours = { days: number[]; from: string; to: string };   // days: 0 Sunday … 6 Saturday
const hhmm = (h: number) => `${String(h).padStart(2, '0')}:00`;
export const MARKET = { from: hhmm(OPEN_HOUR), to: hhmm(CLOSE_HOUR), days: [...OPEN_DAYS] } as const;
export const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'] as const;

/** The day (0–6) and minutes since midnight in Lagos. */
export function lagosNow(now = new Date()): { day: number; minutes: number } {
  const parts = new Intl.DateTimeFormat('en-GB', { timeZone: 'Africa/Lagos', weekday: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(now);
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? '';
  const day = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(get('weekday'));
  return { day: day < 0 ? 0 : day, minutes: Number(get('hour')) * 60 + Number(get('minute')) };
}

const mins = (hhmm: string) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5));

/** "18:00" → "6:00pm". */
export function clock(hhmm: string): string {
  const m = mins(hhmm), h = Math.floor(m / 60), mm = String(m % 60).padStart(2, '0');
  return `${h % 12 === 0 ? 12 : h % 12}:${mm}${h < 12 ? 'am' : 'pm'}`;
}

export const marketOpen = (now = new Date()) => { const { day, minutes } = lagosNow(now); return (MARKET.days as readonly number[]).includes(day) && minutes >= mins(MARKET.from) && minutes < mins(MARKET.to); };
/** Closed because it is night (or early morning), or because it is Sunday daytime. */
export const closedFor = (now = new Date()): 'night' | 'sunday' => { const { day, minutes } = lagosNow(now); return day === 0 && minutes >= mins(MARKET.from) && minutes < mins(MARKET.to) ? 'sunday' : 'night'; };

export type StoreState = { open: true; until: string } | { open: false; opens: string; when: 'today' | 'tomorrow' | number };

/** Is the store open now (its own hours, Lagos time)? When closed, when it opens next. */
export function storeState(h: OpenHours | null | undefined, now = new Date()): StoreState | null {
  if (!h || !h.days?.length) return null;
  const { day, minutes } = lagosNow(now);
  if (h.days.includes(day) && minutes >= mins(h.from) && minutes < mins(h.to)) return { open: true, until: clock(h.to) };
  if (h.days.includes(day) && minutes < mins(h.from)) return { open: false, opens: clock(h.from), when: 'today' };
  for (let i = 1; i <= 7; i++) {
    const d = (day + i) % 7;
    if (h.days.includes(d)) return { open: false, opens: clock(h.from), when: i === 1 ? 'tomorrow' : d };
  }
  return null;
}

/** Typed by a seller: days ticked, from and to as HH:MM. */
export function validHours(h: OpenHours): string | null {
  if (!h.days.length) return 'Tick at least one day.';
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(h.from) || !/^([01]\d|2[0-3]):[0-5]\d$/.test(h.to)) return 'Choose an opening and a closing time.';
  if (h.from >= h.to) return 'The closing time must be after the opening time.';
  return null;
}
