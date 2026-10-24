// Numbers for the Today charts, from the orders the dashboard already has.
// Days are Lagos days (UTC+1, no daylight saving).

export const PAID = ['paid', 'packaged', 'dispatched', 'arrived', 'delivered'];
const HOUR = 36e5, DAY = 864e5;
const lagosDay = (t: number) => Math.floor((t + HOUR) / DAY); // day number in Lagos

type Item = { quantity: number; unit_price_kobo: number; price_tier: string; product_variants: { products: { name: string } | null } | null };
type O = { status: string; created_at: string; subtotal_kobo: number; channel: string; order_items: Item[] };

export type DayTotal = { day: number; label: string; kobo: number; orders: number };

/** Paid sales per day for the last `days` days, oldest first, today last. Empty days are 0. */
export function dailySales(orders: O[], days = 14, now = new Date()): DayTotal[] {
  const today = lagosDay(now.getTime());
  const out: DayTotal[] = Array.from({ length: days }, (_, i) => {
    const day = today - (days - 1 - i);
    const d = new Date(day * DAY + 12 * HOUR);
    return { day, label: d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' }), kobo: 0, orders: 0 };
  });
  for (const o of orders) {
    if (!PAID.includes(o.status)) continue;
    const i = lagosDay(new Date(o.created_at).getTime()) - (today - days + 1);
    if (i >= 0 && i < days) { out[i].kobo += o.subtotal_kobo; out[i].orders++; }
  }
  return out;
}

const within = (o: O, days: number, now: Date) => now.getTime() - new Date(o.created_at).getTime() < days * DAY;

/** Paid sales split by wholesale and retail price, last `days` days. */
export function tierSplit(orders: O[], days = 30, now = new Date()) {
  let wholesale = 0, retail = 0;
  for (const o of orders) {
    if (!PAID.includes(o.status) || !within(o, days, now)) continue;
    for (const i of o.order_items) {
      const k = i.quantity * i.unit_price_kobo;
      if (i.price_tier === 'wholesale') wholesale += k; else retail += k;
    }
  }
  return { wholesale, retail };
}

/** Best sellers by pieces, last `days` days. */
export function topProducts(orders: O[], n = 5, days = 30, now = new Date()) {
  const by = new Map<string, { name: string; pieces: number; kobo: number }>();
  for (const o of orders) {
    if (!PAID.includes(o.status) || !within(o, days, now)) continue;
    for (const i of o.order_items) {
      const name = i.product_variants?.products?.name ?? 'Removed product';
      const row = by.get(name) ?? { name, pieces: 0, kobo: 0 };
      row.pieces += i.quantity; row.kobo += i.quantity * i.unit_price_kobo;
      by.set(name, row);
    }
  }
  return [...by.values()].sort((a, b) => b.pieces - a.pieces || b.kobo - a.kobo).slice(0, n);
}

/** Paid sales for today and the same span the week before, for a "vs last week" line. */
export function weekOnWeek(orders: O[], now = new Date()) {
  const d = dailySales(orders, 14, now);
  const sum = (a: DayTotal[]) => a.reduce((s, x) => s + x.kobo, 0);
  return { thisWeek: sum(d.slice(7)), lastWeek: sum(d.slice(0, 7)) };
}

/** Paid orders by where they came from, last `days` days. */
export function channelSplit(orders: O[], days = 30, now = new Date()) {
  const out = { web: { orders: 0, kobo: 0 }, whatsapp: { orders: 0, kobo: 0 }, stall: { orders: 0, kobo: 0 } };
  for (const o of orders) {
    if (!PAID.includes(o.status) || !within(o, days, now)) continue;
    const c = o.channel === 'whatsapp' ? out.whatsapp : o.channel === 'shop' ? out.stall : out.web;
    c.orders++; c.kobo += o.subtotal_kobo;
  }
  return out;
}
