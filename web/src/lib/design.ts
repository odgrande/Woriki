// Store design: the choices a merchant makes about how their store looks.
// Stored as JSON on the merchant; always read through `readDesign`, which
// fills defaults and drops anything invalid, so a bad value can never break
// a store page.

export type Layout = 'grid' | 'list';
export type ImageShape = 'square' | 'portrait' | 'landscape';
export type SortOrder = 'featured' | 'newest' | 'price_asc' | 'price_desc' | 'name';

export type StoreDesign = {
  layout: Layout;
  colsDesktop: 2 | 3 | 4;
  colsMobile: 1 | 2;
  imageShape: ImageShape;
  sort: SortOrder;
  showStock: boolean;
  showWholesaleHint: boolean;
  announcement: string;
  accent: string;
  /** A few lines about the store, shown in its About section. */
  about: string;
  /** The store's own shipping and returns words; Woriki's defaults when empty. */
  shipping: string;
  returns: string;
};

// Accents that keep text readable on both the concrete ground and white buttons.
export const ACCENTS = ['#FF3300', '#0E3470', '#1F7A4D', '#7A2E8E', '#B8860B', '#000000'];

export const DEFAULT_DESIGN: StoreDesign = {
  layout: 'grid', colsDesktop: 3, colsMobile: 1, imageShape: 'landscape', sort: 'featured',
  showStock: true, showWholesaleHint: true, announcement: '', accent: '#FF3300', about: '', shipping: '', returns: '',
};

const pick = <T,>(v: unknown, allowed: readonly T[], fallback: T): T => (allowed.includes(v as T) ? (v as T) : fallback);

export function readDesign(raw: unknown): StoreDesign {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const d = DEFAULT_DESIGN;
  return {
    layout: pick(r.layout, ['grid', 'list'] as const, d.layout),
    colsDesktop: pick(r.colsDesktop, [2, 3, 4] as const, d.colsDesktop),
    colsMobile: pick(r.colsMobile, [1, 2] as const, d.colsMobile),
    imageShape: pick(r.imageShape, ['square', 'portrait', 'landscape'] as const, d.imageShape),
    sort: pick(r.sort, ['featured', 'newest', 'price_asc', 'price_desc', 'name'] as const, d.sort),
    showStock: typeof r.showStock === 'boolean' ? r.showStock : d.showStock,
    showWholesaleHint: typeof r.showWholesaleHint === 'boolean' ? r.showWholesaleHint : d.showWholesaleHint,
    announcement: typeof r.announcement === 'string' ? r.announcement.slice(0, 140) : d.announcement,
    accent: pick(r.accent, ACCENTS, d.accent),
    about: typeof r.about === 'string' ? r.about.slice(0, 800) : d.about,
    shipping: typeof r.shipping === 'string' ? r.shipping.slice(0, 900) : d.shipping,
    returns: typeof r.returns === 'string' ? r.returns.slice(0, 900) : d.returns,
  };
}

// Literal class names so Tailwind keeps them in the build.
export const GRID_COLS_MOBILE = { 1: 'grid-cols-1', 2: 'grid-cols-2' } as const;
export const GRID_COLS_DESKTOP = { 2: 'md:grid-cols-2', 3: 'md:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4', 4: 'md:grid-cols-3 lg:grid-cols-4 2xl:grid-cols-5' } as const;
// Sections under the shop (about, shops, footer) use the same columns as the
// product grid, so their dividers line up with the product lines.
export const SECTION_COLS = { 2: 'md:grid-cols-2', 3: 'md:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4', 4: 'md:grid-cols-3 lg:grid-cols-4 2xl:grid-cols-5' } as const;
export const SPAN_BUT_LAST = { 2: 'md:col-span-1', 3: 'md:col-span-1 lg:col-span-2 2xl:col-span-3', 4: 'md:col-span-2 lg:col-span-3 2xl:col-span-4' } as const;
export const IMAGE_ASPECT = { square: 'aspect-square', portrait: 'aspect-[4/5]', landscape: 'aspect-[4/3]' } as const;

export type Sortable = { name: string; featured: boolean; sort_order: number; created_at: string; price: number };

/** Orders products for the store. Featured products always lead, except in a price or name sort the buyer chose. */
export function sortProducts<T extends Sortable>(list: T[], order: SortOrder): T[] {
  const byManual = (a: T, b: T) => Number(b.featured) - Number(a.featured) || a.sort_order - b.sort_order || b.created_at.localeCompare(a.created_at);
  const cmp: Record<SortOrder, (a: T, b: T) => number> = {
    featured: byManual,
    newest: (a, b) => b.created_at.localeCompare(a.created_at),
    price_asc: (a, b) => a.price - b.price || a.name.localeCompare(b.name),
    price_desc: (a, b) => b.price - a.price || a.name.localeCompare(b.name),
    name: (a, b) => a.name.localeCompare(b.name),
  };
  return [...list].sort(cmp[order]);
}
