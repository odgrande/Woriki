// Product feed in Meta's catalogue format (CSV), so a store's products can be
// tagged in Instagram and Facebook posts. The merchant adds the feed URL as a
// "scheduled data feed" in Meta Commerce Manager; Meta re-reads it on its
// schedule, so prices and stock stay in step with Woriki.
// Fields: https://www.facebook.com/business/help/120325381656392

export type CatalogRow = {
  product_id: string; product_name: string; description: string | null;
  variant_id: string; sku: string; label: string; options: Record<string, string> | null;
  image_path: string | null; retail_price_kobo: number; available: number;
};

export const FEED_HEADER = ['id', 'item_group_id', 'title', 'description', 'availability', 'condition', 'price',
  'link', 'image_link', 'brand', 'color', 'size', 'quantity_to_sell_on_facebook'];

const cell = (v: unknown) => {
  const s = String(v ?? '').replace(/\r?\n/g, ' ');
  return /[",]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

const price = (kobo: number) => `${Math.floor(kobo / 100)}.${String(kobo % 100).padStart(2, '0')} NGN`;

export function catalogCsv(rows: CatalogRow[], o: { site: string; slug: string; brand: string; photo: (path: string) => string; logo: string | null }): string {
  const site = o.site.replace(/\/+$/, '');
  const lines = [FEED_HEADER.join(',')];
  for (const r of rows) {
    // Meta needs a picture; fall back to the store logo, else skip the item.
    const image = r.image_path ? o.photo(r.image_path) : o.logo;
    if (!image) continue;
    const opt = Object.fromEntries(Object.entries(r.options ?? {}).map(([k, v]) => [k.toLowerCase(), v]));
    const title = r.label ? `${r.product_name} · ${r.label}` : r.product_name;
    lines.push([
      r.sku, r.product_id, title.slice(0, 150), (r.description || r.product_name).slice(0, 5000),
      r.available > 0 ? 'in stock' : 'out of stock', 'new', price(r.retail_price_kobo),
      `${site}/s/${o.slug}/p/${r.product_id}`, image, o.brand,
      opt.colour ?? opt.color ?? (r.label && !opt.size ? r.label : ''), opt.size ?? '', Math.max(0, r.available),
    ].map(cell).join(','));
  }
  return lines.join('\n') + '\n';
}
