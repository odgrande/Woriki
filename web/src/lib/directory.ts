// The /market directory: filters and the "top" lists. Ranking uses real
// numbers only (paid orders and deliveries in the last 90 days).

export const CATEGORIES = [
  'Jewellery', 'Fashion & fabrics', 'Shoes & bags', 'Beauty & hair', 'Phones & gadgets',
  'Food & drinks', 'Home & kitchen', 'Kids & baby', 'Building & hardware',
  'Digital products', 'Courses & e-books', 'Other',
] as const;

/** A store sells in up to two categories, kept as "Jewellery · Beauty & hair" (or its own words, from Other). */
export const MAX_CATEGORIES = 2;
const SEP = ' · ';
export const categoriesOf = (c: string | null | undefined): string[] => (c ?? '').split('·').map((x) => x.trim()).filter(Boolean).slice(0, MAX_CATEGORIES);
export const joinCategories = (parts: string[]): string | null => {
  const clean = [...new Set(parts.map((p) => p.replace(/·/g, ' ').replace(/\s+/g, ' ').trim()).filter(Boolean))].slice(0, MAX_CATEGORIES);
  return clean.length ? clean.join(SEP).slice(0, 40) : null;
};
/** Words the seller typed for "Other" (anything that is not one of the categories). */
export const isOwnCategory = (c: string) => !(CATEGORIES as readonly string[]).includes(c);

export const KINDS = { wholesale: 'Wholesaler', retail: 'Retailer', both: 'Wholesale & retail' } as const;
export type Kind = keyof typeof KINDS;

export type DirectoryStore = {
  slug: string; name: string; logo_path: string | null; market: string | null; city: string | null;
  kind: Kind; category: string | null; tagline: string | null; products: number;
  paid_orders_90d: number; delivered_90d: number; featured: boolean; is_example: boolean;
  locations: number; joined: string;
  /** Owner's identity checked (Market lists verified stores only). */ verified?: boolean;
  /** Sells in bulk only. */ wholesale_only?: boolean;
};

export type Filters = { loc: string; type: '' | 'wholesale' | 'retail'; cat: string; q: string };

/** "Balogun" and "Lagos" for a store in Balogun, Lagos: the places a buyer would search by. */
export const placesOf = (s: Pick<DirectoryStore, 'market' | 'city'>) =>
  [s.market, s.city].filter((x): x is string => !!x && !!x.trim()).map((x) => x.trim());

const norm = (s: string) => s.toLowerCase().normalize('NFKD').replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim();

export function locations(stores: DirectoryStore[]): string[] {
  const seen = new Map<string, string>();
  for (const s of stores) for (const p of placesOf(s)) if (!seen.has(norm(p))) seen.set(norm(p), p);
  return [...seen.values()].sort((a, b) => a.localeCompare(b));
}

export function filterStores(stores: DirectoryStore[], f: Filters): DirectoryStore[] {
  const q = norm(f.q);
  return stores.filter((s) =>
    (!f.loc || placesOf(s).some((p) => norm(p) === norm(f.loc))) &&
    // A store that does both shows up under wholesale and under retail.
    (!f.type || s.kind === f.type || s.kind === 'both') &&
    // A store with two categories shows under both; "Other" finds stores that wrote their own.
    (!f.cat || categoriesOf(s.category).some((c) => c === f.cat || (f.cat === 'Other' && isOwnCategory(c)))) &&
    (!q || norm([s.name, s.tagline, s.category, ...placesOf(s)].filter(Boolean).join(' ')).includes(q)));
}

/** Top stores of a kind by paid orders, then deliveries. Stores with no sales are never "top". */
export function topStores(stores: DirectoryStore[], type: 'wholesale' | 'retail', n = 3): DirectoryStore[] {
  return stores
    .filter((s) => !s.is_example && s.paid_orders_90d > 0 && (s.kind === type || s.kind === 'both'))
    .sort((a, b) => b.paid_orders_90d - a.paid_orders_90d || b.delivered_90d - a.delivered_90d || a.name.localeCompare(b.name))
    .slice(0, n);
}

export function readFilters(params: URLSearchParams): Filters {
  const type = params.get('type');
  return {
    loc: params.get('loc') ?? '',
    type: type === 'wholesale' || type === 'retail' ? type : '',
    cat: params.get('cat') ?? '',
    q: params.get('q') ?? '',
  };
}
