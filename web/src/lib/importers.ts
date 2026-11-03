// Moves a catalogue from another platform into Woriki. Reads any CSV,
// guesses which column is which (Shopify, WooCommerce and Woriki's own
// template are recognised by name), and turns rows into products with
// variants. The merchant can correct the guesses before importing.

export type Field = 'product' | 'colour' | 'size' | 'price' | 'wholesale_price' | 'wholesale_from' | 'stock' | 'sku' | 'description' | 'image' | 'colour_hex' | 'cost_price';

export const FIELDS: { key: Field; label: string; required: boolean; hint: string }[] = [
  { key: 'product', label: 'Product name', required: true, hint: 'Same name on several rows = one product with several colours' },
  { key: 'colour', label: 'Colour', required: false, hint: 'Leave empty for products with one option' },
  { key: 'size', label: 'Size', required: false, hint: 'Joined to the colour, like Red / M' },
  { key: 'price', label: 'Price (₦)', required: true, hint: 'Normal selling price' },
  { key: 'wholesale_price', label: 'Wholesale price (₦)', required: false, hint: 'If missing, set to the normal price for now' },
  { key: 'wholesale_from', label: 'Wholesale from (pieces)', required: false, hint: 'Defaults to 12' },
  { key: 'stock', label: 'Stock', required: false, hint: 'Defaults to 0' },
  { key: 'sku', label: 'SKU / code', required: false, hint: 'Made for you if missing' },
  { key: 'description', label: 'Description', required: false, hint: 'HTML tags are removed' },
  { key: 'image', label: 'Image link', required: false, hint: 'A web address of the photo' },
  { key: 'colour_hex', label: 'Swatch colour (#hex)', required: false, hint: 'Guessed from the colour name if missing' },
  { key: 'cost_price', label: 'Cost price (₦)', required: false, hint: 'What you paid per piece, for your profit. Buyers never see it' },
];

// Header names other platforms use, lower-cased.
const ALIASES: Record<Field, string[]> = {
  product: ['product', 'name', 'title', 'product name', 'item', 'item name'],
  colour: ['colour', 'color', 'option1 value', 'attribute 1 value(s)', 'variant', 'variant name', 'variation'],
  size: ['size', 'option2 value', 'attribute 2 value(s)', 'variant size'],
  price: ['price', 'variant price', 'regular price', 'selling price', 'retail price', 'sale price'],
  wholesale_price: ['wholesale_price', 'wholesale price', 'wholesale', 'bulk price'],
  wholesale_from: ['wholesale_from', 'moq', 'minimum order', 'minimum quantity', 'wholesale from'],
  stock: ['stock', 'variant inventory qty', 'inventory', 'quantity', 'qty', 'stock quantity', 'quantity_to_sell_on_facebook', 'in stock?'],
  sku: ['sku', 'variant sku', 'code', 'product code', 'retailer_id', 'id'],
  description: ['description', 'body (html)', 'short description', 'details'],
  image: ['image src', 'image', 'images', 'image url', 'image_link', 'image link', 'variant image', 'photo'],
  colour_hex: ['colour_hex', 'color_hex', 'hex', 'swatch'],
  cost_price: ['cost_price', 'cost price', 'cost', 'cost per item', 'unit cost', 'buying price', 'cost_per_item'],
};

export type Mapping = Partial<Record<Field, number>>;

export function detectPlatform(headers: string[]): 'shopify' | 'woocommerce' | 'meta' | 'woriki' | 'other' {
  const h = headers.map((x) => x.trim().toLowerCase());
  if (h.includes('handle') && h.includes('variant price')) return 'shopify';
  if (h.includes('regular price') && (h.includes('parent') || h.includes('type'))) return 'woocommerce';
  if (h.includes('wholesale_price') && h.includes('product')) return 'woriki';
  // Facebook / Instagram shop catalogue (Commerce Manager export).
  if (h.includes('title') && (h.includes('image_link') || h.includes('availability'))) return 'meta';
  return 'other';
}

export function guessMapping(headers: string[]): Mapping {
  const h = headers.map((x) => x.trim().toLowerCase());
  const m: Mapping = {};
  for (const f of FIELDS) {
    for (const alias of ALIASES[f.key]) {
      const i = h.indexOf(alias);
      if (i >= 0 && !Object.values(m).includes(i)) { m[f.key] = i; break; }
    }
  }
  // "stock" in WooCommerce is the quantity column; "in stock?" is yes/no and must not win.
  if (h.includes('stock') && m.stock !== h.indexOf('stock')) m.stock = h.indexOf('stock');
  return m;
}

// A few common colour names, so imported swatches are not all grey.
const NAMED: Record<string, string> = {
  gold: '#D4AF37', silver: '#C9CCD1', 'rose gold': '#C98B8B', black: '#1A1A1A', white: '#F5F5F5', red: '#C62828',
  blue: '#1E4FB8', navy: '#0E3470', green: '#2E7D32', yellow: '#F2C230', orange: '#F57C00', pink: '#E91E63',
  purple: '#7B1FA2', brown: '#6D4C41', grey: '#8A8A8A', gray: '#8A8A8A', beige: '#E8D9B5', cream: '#F3E9D2',
  turquoise: '#30B5A8', coral: '#E8584A', wine: '#7B1E3A', gunmetal: '#4A4D52', bronze: '#A6763C', nude: '#E3BC9A',
};
export function guessHex(colour: string): string {
  const c = colour.trim().toLowerCase();
  if (/^#[0-9a-f]{6}$/.test(c)) return c;
  if (NAMED[c]) return NAMED[c];
  const word = Object.keys(NAMED).sort((a, b) => b.length - a.length).find((k) => c.includes(k));
  return word ? NAMED[word] : '#999999';
}

const stripHtml = (s: string) => s.replace(/<[^>]*>/g, ' ').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();

export type ImportedVariant = { label: string; swatch: string; sku: string; retail: string; wholesale: string; stock: string; image: string | null; cost?: string };
export type ImportedProduct = { name: string; description: string; moq: string; variants: ImportedVariant[] };

/** Rows (header first) + mapping -> products, plus notes the merchant should read. */
export function buildProducts(rows: string[][], mapping: Mapping): { products: ImportedProduct[]; notes: string[] } {
  const [headers = [], ...body] = rows;
  const h = headers.map((x) => x.trim().toLowerCase());
  const at = (r: string[], f: Field) => (mapping[f] !== undefined ? (r[mapping[f]!] ?? '').trim() : '');
  const notes = new Set<string>();

  // WooCommerce variations point at their parent by id or SKU.
  const parentCol = h.indexOf('parent');
  const idCol = h.indexOf('id');
  const nameById = new Map<string, string>();
  if (parentCol >= 0) for (const r of body) {
    const name = at(r, 'product');
    if (idCol >= 0 && r[idCol]) nameById.set(`id:${r[idCol].trim()}`, name);
    const sku = at(r, 'sku'); if (sku) nameById.set(sku, name);
  }

  const byName = new Map<string, ImportedProduct>();
  let lastName = '';
  for (const r of body) {
    if (!r.some((c) => c.trim())) continue;
    let name = at(r, 'product');
    if (parentCol >= 0 && r[parentCol]?.trim()) {
      const parent = nameById.get(r[parentCol].trim()) ?? nameById.get(`id:${r[parentCol].trim().replace(/^id:/, '')}`);
      if (parent) name = parent;
    }
    if (!name) name = lastName; // Shopify leaves the title empty on extra variant rows
    if (!name) continue;
    lastName = name;
    const price = at(r, 'price');
    // A WooCommerce "variable" parent row has no price: it only names the product.
    if (!price && parentCol >= 0) { if (!byName.has(name.toLowerCase())) byName.set(name.toLowerCase(), { name, description: stripHtml(at(r, 'description')), moq: at(r, 'wholesale_from') || '12', variants: [] }); continue; }

    const p = byName.get(name.toLowerCase()) ?? { name, description: stripHtml(at(r, 'description')), moq: at(r, 'wholesale_from') || '12', variants: [] };
    if (!p.description) p.description = stripHtml(at(r, 'description'));
    const tone = at(r, 'colour');
    const colour = [tone, at(r, 'size')].filter(Boolean).join(' / ') || (p.variants.length ? `Option ${p.variants.length + 1}` : 'Standard');
    let wholesale = at(r, 'wholesale_price');
    if (!wholesale) { wholesale = price; notes.add('Some rows had no wholesale price, so it was set to the normal price. Change it after importing.'); }
    const image = at(r, 'image').split(/[,\s]+/).find((u) => /^https?:\/\//.test(u)) ?? null;
    p.variants.push({
      label: colour, swatch: at(r, 'colour_hex') || guessHex(tone || colour), sku: at(r, 'sku'),
      retail: price, wholesale, stock: String(Math.max(0, Math.floor(Number(at(r, 'stock')) || 0))), image, cost: at(r, 'cost_price'),
    });
    byName.set(name.toLowerCase(), p);
  }
  const products = [...byName.values()].filter((p) => p.variants.length > 0);
  return { products, notes: [...notes] };
}

/** The merchant's catalogue as a CSV in Woriki's template format (re-importable). */
export function toCsv(rows: (string | number)[][]): string {
  const cell = (v: string | number) => {
    let s = String(v ?? '');
    // Text that a spreadsheet would run as a formula (a buyer named "=HYPERLINK(...)") is kept as plain text.
    if (typeof v === 'string' && /^[=+\-@\t\r]/.test(s)) s = `'${s}`;
    return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  return '﻿' + rows.map((r) => r.map(cell).join(',')).join('\r\n') + '\r\n';
}

// cost_price last: older Woriki spreadsheets (without it) still import the same.
export const EXPORT_HEADER = ['product', 'colour', 'colour_hex', 'price', 'wholesale_price', 'wholesale_from', 'stock', 'sku', 'description', 'image', 'cost_price'];
