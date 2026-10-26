// Where a store's buyers are: paid, delivered-to orders grouped by state and
// city, for the "Where your buyers are" map on Today. Pickups and sales with
// no address (WhatsApp, the stall) are counted apart, never guessed.

export const PAID = ['paid', 'packaged', 'dispatched', 'arrived', 'delivered'];
const DAY = 864e5;

/** Every state and the FCT on a rough grid of Nigeria: [name, short label, column, row]. */
export const TILES: [string, string, number, number][] = [
  ['Sokoto', 'SO', 1, 0], ['Zamfara', 'ZA', 2, 0], ['Katsina', 'KT', 3, 0], ['Kano', 'KN', 4, 0], ['Jigawa', 'JI', 5, 0], ['Yobe', 'YO', 6, 0], ['Borno', 'BO', 7, 0],
  ['Kebbi', 'KE', 1, 1], ['Kaduna', 'KD', 3, 1], ['Bauchi', 'BA', 5, 1], ['Gombe', 'GO', 6, 1], ['Adamawa', 'AD', 7, 1],
  ['Niger', 'NI', 2, 2], ['Abuja (FCT)', 'FC', 3, 2], ['Nasarawa', 'NA', 4, 2], ['Plateau', 'PL', 5, 2], ['Taraba', 'TA', 6, 2],
  ['Oyo', 'OY', 0, 3], ['Kwara', 'KW', 1, 3], ['Kogi', 'KO', 2, 3], ['Benue', 'BE', 3, 3],
  ['Ogun', 'OG', 0, 4], ['Osun', 'OS', 1, 4], ['Ekiti', 'EK', 2, 4], ['Enugu', 'EN', 3, 4], ['Ebonyi', 'EB', 4, 4], ['Cross River', 'CR', 5, 4],
  ['Lagos', 'LA', 0, 5], ['Ondo', 'ON', 1, 5], ['Edo', 'ED', 2, 5], ['Anambra', 'AN', 3, 5], ['Abia', 'AB', 4, 5], ['Akwa Ibom', 'AK', 5, 5],
  ['Bayelsa', 'BY', 1, 6], ['Delta', 'DE', 2, 6], ['Imo', 'IM', 3, 6], ['Rivers', 'RI', 4, 6],
];
const CANON = new Map(TILES.map(([n]) => [n.toLowerCase(), n]));
for (const alias of ['abuja', 'fct', 'f.c.t', 'f.c.t.', 'federal capital territory', 'abuja fct']) CANON.set(alias, 'Abuja (FCT)');
CANON.set('akwa-ibom', 'Akwa Ibom'); CANON.set('cross-river', 'Cross River'); CANON.set('nassarawa', 'Nasarawa');

/** "lagos state", " FCT " -> the state's name, or null when it is not a Nigerian state. */
export function stateName(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const k = raw.trim().toLowerCase().replace(/\s+state$/, '').replace(/\s+/g, ' ');
  return CANON.get(k) ?? null;
}

/** "  ikeja " -> "Ikeja". */
const cityName = (raw: unknown) => typeof raw === 'string' && raw.trim()
  ? raw.trim().toLowerCase().replace(/\s+/g, ' ').replace(/(^|[\s-])\p{L}/gu, (m) => m.toUpperCase()).slice(0, 40) : null;

type O = { status: string; created_at: string; subtotal_kobo: number; delivery?: { method?: string; state?: string; city?: string } | null };
export type Place = { name: string; orders: number; kobo: number };
export type Places = { states: Place[]; cities: (Place & { state: string })[]; byState: Map<string, Place>; delivered: number; pickup: number; noAddress: number };

/** Paid orders in the last `days` days, by where they were sent. */
export function buyerPlaces(orders: O[], days = 90, now = new Date()): Places {
  const byState = new Map<string, Place>();
  const byCity = new Map<string, Place & { state: string }>();
  let delivered = 0, pickup = 0, noAddress = 0;
  for (const o of orders) {
    if (!PAID.includes(o.status) || now.getTime() - new Date(o.created_at).getTime() > days * DAY) continue;
    if (o.delivery?.method === 'pickup') { pickup++; continue; }
    const st = stateName(o.delivery?.state);
    if (!st) { noAddress++; continue; }
    delivered++;
    const s = byState.get(st) ?? { name: st, orders: 0, kobo: 0 };
    s.orders++; s.kobo += o.subtotal_kobo; byState.set(st, s);
    const c = cityName(o.delivery?.city);
    if (c) {
      const key = `${c}|${st}`;
      const row = byCity.get(key) ?? { name: c, state: st, orders: 0, kobo: 0 };
      row.orders++; row.kobo += o.subtotal_kobo; byCity.set(key, row);
    }
  }
  const sort = <T extends Place>(a: T, b: T) => b.orders - a.orders || b.kobo - a.kobo || a.name.localeCompare(b.name);
  return { states: [...byState.values()].sort(sort), cities: [...byCity.values()].sort(sort), byState, delivered, pickup, noAddress };
}
