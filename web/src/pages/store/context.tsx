import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { buyer, supabase } from '../../lib/supabase';
import { colourLabel } from '../../lib/colour';
import { readDesign, sortProducts, type StoreDesign } from '../../lib/design';
import type { Socials } from '../../components/Socials';
import { unitPrice, type CardProduct, type CardVariant } from '../../components/StoreCard';

// Everything a store's pages share: who the store is, its products, the cart.

export type Row = {
  product_id: string; product_name: string; description: string | null; wholesale_moq: number;
  featured: boolean; sort_order: number; product_created_at: string;
  variant_id: string; sku: string; label: string; options: Record<string, string>; swatch_hex: string | null;
  image_path: string | null; retail_price_kobo: number; wholesale_price_kobo: number | null;
  available: number; you_are_wholesaler: boolean; is_digital?: boolean;
};
export type Branch = { name: string; area: string; address: string | null; phone: string | null; hours: string | null; pickup: boolean };
export type StoreHead = {
  name: string; slug: string; logo_path: string | null; market: string | null; whatsapp_phone: string | null;
  hold_minutes: number; socials: Socials | null; storefront: unknown; banner_path: string | null;
  plan?: string; kind?: string; city?: string | null; tagline?: string | null; locations?: Branch[];
  /** Open to buyers: at least 3 products on sale. */ ready?: boolean; is_member?: boolean;
  /** 'suspended' when Woriki has put the store on hold. */ status?: string;
  /** Woriki Delivery is on for this store: buyers pick a courier at checkout. */ woriki_delivery?: boolean;
  /** The owner passed the identity check with the payment provider. */ verified?: boolean;
  /** Why buyers cannot shop now: break (on hold), maintenance, coming_soon, restocking, opening_soon; null when open. */
  closed?: 'break' | 'maintenance' | 'coming_soon' | 'restocking' | 'opening_soon' | 'closing' | null;
  mode_note?: string | null; mode_until?: string | null;
  /** The team only: Woriki's review of the store. */ approval?: 'pending' | 'approved' | 'declined' | null;
  /** Card and transfer checkout is open (the store's own Bachs account is active). False: orders go to the store on WhatsApp. */ pays_online?: boolean;
};
export type Product = CardProduct & { sort_order: number; created_at: string; price: number; digital: boolean; variants: (CardVariant & { product_id: string })[] };
export type Cart = Record<string, number>; // variant_id (or b:<bundle id>) -> quantity
/** A set of the store's items at one price. Its pieces leave stock one by one. */
export type Bundle = {
  id: string; name: string; description: string | null; price_kobo: number; image_path: string | null; image_url: string | null;
  value_kobo: number; available: number;
  items: { variant_id: string; quantity: number; product: string; label: string; image_path: string | null; retail_price_kobo: number }[];
};
export type BundleLine = { b: Bundle; q: number };
export const bundleKey = (id: string) => `b:${id}`;
export type CartLine = { v: CardVariant; q: number; unit: number; wholesale: boolean; product: Product };

export const imageUrl = (path: string | null) => {
  if (!path) return null;
  if (path.startsWith('/') || path.startsWith('http')) return path;
  return supabase?.storage.from('products').getPublicUrl(path).data.publicUrl ?? null;
};

export function buildProducts(rows: Row[], sort: StoreDesign['sort']): Product[] {
  const map = new Map<string, Product>();
  for (const r of rows) {
    const p = map.get(r.product_id) ?? {
      id: r.product_id, name: r.product_name, description: r.description, moq: r.wholesale_moq,
      featured: r.featured, sort_order: r.sort_order, created_at: r.product_created_at, price: 0, digital: !!r.is_digital, variants: [],
    };
    p.variants.push({ ...r, image_url: imageUrl(r.image_path) });
    map.set(r.product_id, p);
  }
  const list = [...map.values()].map((p) => ({ ...p, price: Math.min(...p.variants.map((v) => v.retail_price_kobo)) }));
  return sortProducts(list, sort);
}

const cartKey = (slug: string) => `woriki-cart-${slug}`;
const loadCart = (slug: string): Cart => { try { return JSON.parse(localStorage.getItem(cartKey(slug)) ?? '{}'); } catch { return {}; } };

type Ctx = {
  slug: string;
  /** '' on a store's own domain, '/s/<slug>' on Woriki. Every store link starts with it. */
  base: string;
  head: StoreHead | null;
  rows: Row[] | null;
  failed: string | null;
  design: StoreDesign;
  products: Product[];
  wholesaler: boolean;
  cart: Cart;
  lines: CartLine[];
  count: number;
  total: number;
  setQty: (variantId: string, q: number, max: number) => void;
  clearCart: () => void;
  cartOpen: boolean;
  setCartOpen: (open: boolean) => void;
  productQty: (productId: string) => number;
  reload: () => void;
  bundles: Bundle[];
  /** Bundles in the cart. */
  bundleLines: BundleLine[];
  /** What checkout sends: loose items and bundles. */
  orderItems: ({ variant_id: string; quantity: number } | { bundle_id: string; quantity: number })[];
  /** Every piece in the cart (bundles opened up), for delivery prices. */
  pieces: { variant_id: string; quantity: number }[];
  /** Wholesale-only store and this buyer is not an approved wholesaler: every product needs its minimum. */
  wholesaleOnly: boolean;
  /** Products in the cart still under their minimum (wholesale-only stores). */
  short: { product: Product; have: number; need: number }[];
  /** Mark the store as WhatsApp-only (the server said so at checkout). */
  noOnlinePay: () => void;
};

const StoreContext = createContext<Ctx | null>(null);
export const useStore = () => {
  const c = useContext(StoreContext);
  if (!c) throw new Error('useStore outside a store');
  return c;
};

export function StoreProvider({ slug, base, children }: { slug: string; base: string; children: React.ReactNode }) {
  const [head, setHead] = useState<StoreHead | null>(null);
  const [rows, setRows] = useState<Row[] | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const [cart, setCart] = useState<Cart>(() => loadCart(slug));
  const [cartOpen, setCartOpen] = useState(false);
  const [bundles, setBundles] = useState<Bundle[]>([]);

  const reload = useCallback(() => {
    if (!supabase || !buyer) { setFailed('This store is not connected yet.'); return; }
    // Prices follow the shopper's sign-in (approved wholesalers see theirs).
    buyer.rpc('storefront_catalog', { p_merchant_slug: slug }).then(({ data, error }) => {
      if (error) setFailed('We could not load this store. Check your connection and refresh.');
      // A colour saved without a name is shown by its swatch's name (Gold, Wine, Blue).
      else setRows(((data ?? []) as Row[]).map((r) => ({ ...r, label: colourLabel(r.label, r.swatch_hex) })));
    });
    buyer.rpc('storefront_bundles', { p_merchant_slug: slug }).then(({ data }) => {
      setBundles(((data ?? []) as Omit<Bundle, 'image_url'>[]).map((b) => ({
        ...b, price_kobo: Number(b.price_kobo), value_kobo: Number(b.value_kobo), available: Number(b.available ?? 0),
        image_url: imageUrl(b.image_path ?? b.items?.find((i) => i.image_path)?.image_path ?? null),
      })));
    });
    // No such store (a mistyped link, or a store Woriki has closed): say so instead of loading forever.
    // Asked with the seller's sign-in, so an owner can preview their own store before it opens.
    supabase.rpc('storefront_merchant', { p_merchant_slug: slug }).then(({ data, error }) => {
      const row = (data as StoreHead[] | null)?.[0] ?? null;
      setHead(row);
      if (!error && !row) setFailed('not_found');
      // Until this answers, checkout assumes online payment; the server refuses it if not, and checkout switches to WhatsApp.
      if (row) supabase!.rpc('store_pays_online', { p_merchant_slug: slug }).then(({ data: on }) => {
        if (on === false) setHead((h) => (h ? { ...h, pays_online: false } : h));
      });
    });
  }, [slug]);
  useEffect(() => { reload(); }, [reload]);
  // Signing in or out changes prices for approved wholesalers.
  useEffect(() => {
    const sub = buyer?.auth.onAuthStateChange((e) => { if (e === 'SIGNED_IN' || e === 'SIGNED_OUT') reload(); });
    return () => sub?.data.subscription.unsubscribe();
  }, [reload]);
  useEffect(() => { try { localStorage.setItem(cartKey(slug), JSON.stringify(cart)); } catch { /* private mode */ } }, [slug, cart]);

  const design = useMemo(() => readDesign(head?.storefront), [head]);
  const products = useMemo(() => buildProducts(rows ?? [], design.sort), [rows, design.sort]);
  const byVariant = useMemo(() => new Map(products.flatMap((p) => p.variants.map((v) => [v.variant_id, { v, p }] as const))), [products]);
  const raw = Object.entries(cart).filter(([id, q]) => q > 0 && byVariant.has(id)).map(([id, q]) => ({ ...byVariant.get(id)!, q }));
  const productQty = (pid: string) => raw.filter((l) => l.p.id === pid).reduce((s, l) => s + l.q, 0);
  const lines: CartLine[] = raw.map((l) => {
    const u = unitPrice(l.v, productQty(l.p.id), l.p.moq);
    return { v: l.v, q: l.q, unit: u.kobo, wholesale: u.wholesale, product: l.p };
  });

  const bundleLines: BundleLine[] = bundles.map((b) => ({ b, q: cart[bundleKey(b.id)] ?? 0 })).filter((x) => x.q > 0);
  const orderItems = [
    ...lines.map((l) => ({ variant_id: l.v.variant_id, quantity: l.q })),
    ...bundleLines.map((x) => ({ bundle_id: x.b.id, quantity: x.q })),
  ];
  const pieces = [
    ...lines.map((l) => ({ variant_id: l.v.variant_id, quantity: l.q })),
    ...bundleLines.flatMap((x) => x.b.items.map((i) => ({ variant_id: i.variant_id, quantity: i.quantity * x.q }))),
  ];

  const wholesaler = rows?.[0]?.you_are_wholesaler ?? false;
  const wholesaleOnly = head?.kind === 'wholesale' && !wholesaler;
  const short = wholesaleOnly
    ? [...new Map(lines.map((l) => [l.product.id, l.product])).values()]
        .map((p) => ({ product: p, have: productQty(p.id), need: p.moq })).filter((x) => x.have < x.need)
    : [];
  const value: Ctx = {
    slug, base, head, rows, failed, design, products, wholesaleOnly, short,
    wholesaler,
    cart, lines,
    noOnlinePay: () => setHead((h) => (h ? { ...h, pays_online: false } : h)),
    count: lines.reduce((s, l) => s + l.q, 0) + bundleLines.reduce((s, x) => s + x.q, 0),
    total: lines.reduce((s, l) => s + l.unit * l.q, 0) + bundleLines.reduce((s, x) => s + x.b.price_kobo * x.q, 0),
    bundles, bundleLines, orderItems, pieces,
    setQty: (id, q, max) => setCart((c) => ({ ...c, [id]: Math.max(0, Math.min(q, max)) })),
    clearCart: () => setCart({}),
    cartOpen, setCartOpen, productQty, reload,
  };
  return <StoreContext.Provider value={value}>{children}</StoreContext.Provider>;
}
