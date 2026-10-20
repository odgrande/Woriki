// Search, filter and sort for the dashboard lists (products, stock, orders,
// wholesalers). Pure functions, so a store with hundreds of rows stays quick
// and the rules are tested.

const norm = (s: unknown) => String(s ?? '').toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '');
const digits = (s: unknown) => String(s ?? '').replace(/\D/g, '');

/** Every word typed must appear somewhere. Phone numbers match with or without 0 / 234 and spaces. */
export function matches(q: string, fields: unknown[]): boolean {
  // '0803 123 4567' is one phone number, not three words.
  const phoneLike = /^[\d\s+()-]+$/.test(q.trim()) && digits(q).length >= 7;
  const words = phoneLike ? [digits(q)] : norm(q).split(/\s+/).filter(Boolean);
  if (words.length === 0) return true;
  const hay = norm(fields.join(' '));
  const nums = fields.map(digits).filter((d) => d.length >= 4).map((d) => d.replace(/^234/, '0'));
  return words.every((w) => {
    if (hay.includes(w)) return true;
    const d = digits(w).replace(/^234/, '0');
    return d.length >= 4 && nums.some((n) => n.includes(d) || n.includes(d.replace(/^0/, '')));
  });
}

export type StockState = 'recount' | 'out' | 'low' | 'in';
export const LOW_AT = 5;
export function stockState(v: { stock_on_hand: number; stock_reserved: number }): StockState {
  if (v.stock_on_hand < 0) return 'recount';
  const a = Math.max(v.stock_on_hand - v.stock_reserved, 0);
  return a === 0 ? 'out' : a <= LOW_AT ? 'low' : 'in';
}

type V = { sku: string; label: string; stock_on_hand: number; stock_reserved: number; retail_price_kobo: number };
type P = { name: string; description: string | null; is_active: boolean; featured: boolean; created_at: string; product_variants: V[] };

export type ProductFilters = { q: string; show: '' | 'live' | 'hidden' | 'featured'; stock: '' | StockState; sort: '' | 'new' | 'name' | 'cheap' | 'dear' | 'stock' };

const available = (p: P) => p.product_variants.reduce((s, v) => s + Math.max(v.stock_on_hand - v.stock_reserved, 0), 0);
const fromPrice = (p: P) => Math.min(...p.product_variants.map((v) => v.retail_price_kobo), Number.MAX_SAFE_INTEGER);

export function filterProducts<T extends P>(list: T[], f: ProductFilters): T[] {
  const out = list.filter((p) =>
    matches(f.q, [p.name, p.description, ...p.product_variants.flatMap((v) => [v.sku, v.label])]) &&
    (!f.show || (f.show === 'live' ? p.is_active : f.show === 'hidden' ? !p.is_active : p.featured)) &&
    (!f.stock || p.product_variants.some((v) => stockState(v) === f.stock)));
  const by: Record<string, (a: T, b: T) => number> = {
    new: (a, b) => b.created_at.localeCompare(a.created_at),
    name: (a, b) => a.name.localeCompare(b.name),
    cheap: (a, b) => fromPrice(a) - fromPrice(b),
    dear: (a, b) => fromPrice(b) - fromPrice(a),
    stock: (a, b) => available(a) - available(b),
  };
  return f.sort ? [...out].sort(by[f.sort]) : out; // '' keeps the store's own order
}

export type VariantFilters = { q: string; stock: '' | StockState };
export function filterVariants<T extends V & { product: string }>(rows: T[], f: VariantFilters): T[] {
  return rows.filter((v) => matches(f.q, [v.product, v.label, v.sku]) && (!f.stock || stockState(v) === f.stock));
}

type O = {
  reference: string; channel: string; subtotal_kobo: number; created_at: string;
  customers: { name: string; phone: string } | null;
  order_items: { product_variants: { label: string; sku: string; products: { name: string } | null } | null }[];
  order_events: { waybill_number: string | null; courier: string | null }[];
};
export type OrderFilters = { q: string; channel: '' | 'web' | 'whatsapp'; since: '' | 'today' | '7d' | '30d'; sort: '' | 'old' | 'big' };

export function filterOrders<T extends O>(list: T[], f: OrderFilters, now = new Date()): T[] {
  const start = f.since === 'today' ? lagosMidnight(now)
    : f.since === '7d' ? new Date(now.getTime() - 7 * 864e5) : f.since === '30d' ? new Date(now.getTime() - 30 * 864e5) : null;
  const out = list.filter((o) =>
    matches(f.q, [o.reference, o.customers?.name, o.customers?.phone,
      ...o.order_items.flatMap((i) => [i.product_variants?.products?.name, i.product_variants?.label, i.product_variants?.sku]),
      ...o.order_events.flatMap((e) => [e.waybill_number, e.courier])]) &&
    (!f.channel || o.channel === f.channel) &&
    (!start || new Date(o.created_at) >= start));
  if (f.sort === 'old') return [...out].sort((a, b) => a.created_at.localeCompare(b.created_at));
  if (f.sort === 'big') return [...out].sort((a, b) => b.subtotal_kobo - a.subtotal_kobo);
  return out; // newest first, as loaded
}

// Lagos is UTC+1 all year (no daylight saving).
const HOUR = 36e5;
const lagosMidnight = (now: Date) => new Date(Math.floor((now.getTime() + HOUR) / 864e5) * 864e5 - HOUR);

export function filterCustomers<T extends { name: string; phone: string; business_name: string | null }>(list: T[], q: string): T[] {
  return list.filter((c) => matches(q, [c.name, c.phone, c.business_name]));
}

// ---------------------------------------------------------------------------
// The buyer's store page: search, colour, in stock
// ---------------------------------------------------------------------------
type ShopV = { label: string; sku: string; swatch_hex: string | null; available: number };
type ShopP = { name: string; description: string | null; variants: ShopV[] };

/** Colour names to filter by, most common first, with a swatch for each. */
export function shopColours(list: ShopP[], max = 12): { label: string; hex: string | null }[] {
  const count = new Map<string, { label: string; hex: string | null; n: number }>();
  for (const p of list) for (const v of p.variants) {
    const label = v.label.split('/')[0].trim();
    if (!label) continue;
    const k = norm(label);
    const c = count.get(k) ?? { label, hex: v.swatch_hex, n: 0 };
    c.n++; count.set(k, c);
  }
  return [...count.values()].sort((a, b) => b.n - a.n || a.label.localeCompare(b.label)).slice(0, max).map(({ label, hex }) => ({ label, hex }));
}

export type ShopFilters = { q: string; colour: string; instock: '' | '1' };
export function filterShop<T extends ShopP>(list: T[], f: ShopFilters): T[] {
  const colour = norm(f.colour);
  return list.filter((p) => {
    const vs = p.variants.filter((v) => (!colour || norm(v.label.split('/')[0].trim()) === colour) && (!f.instock || v.available > 0));
    return vs.length > 0 && matches(f.q, [p.name, p.description, ...p.variants.flatMap((v) => [v.label, v.sku])]);
  });
}
