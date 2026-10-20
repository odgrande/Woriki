import { useEffect, useMemo, useState, type CSSProperties, type FormEvent } from 'react';
import { Link, useParams } from 'react-router-dom';
import { BadgeCheck, LayoutGrid, List, MapPin, ShoppingBag, X } from 'lucide-react';
import { SocialLinks, type Socials } from '../components/Socials';
import { Wordmark } from '../components/Logo';
import StoreCard, { Stepper, unitPrice, type CardProduct, type CardVariant } from '../components/StoreCard';
import { GRID_COLS_DESKTOP, GRID_COLS_MOBILE, readDesign, sortProducts, type StoreDesign } from '../lib/design';
import { naira } from '../lib/money';
import { supabase } from '../lib/supabase';

type Row = {
  product_id: string; product_name: string; description: string | null; wholesale_moq: number;
  featured: boolean; sort_order: number; product_created_at: string;
  variant_id: string; sku: string; label: string; options: Record<string, string>; swatch_hex: string | null;
  image_path: string | null; retail_price_kobo: number; wholesale_price_kobo: number | null;
  available: number; you_are_wholesaler: boolean;
};
type Product = CardProduct & { sort_order: number; created_at: string; variants: (CardVariant & { product_id: string })[] };
type Cart = Record<string, number>; // variant_id -> quantity

const cartKey = (slug: string) => `woriki-cart-${slug}`;
function loadCart(slug: string): Cart {
  try { return JSON.parse(localStorage.getItem(cartKey(slug)) ?? '{}'); } catch { return {}; }
}

export const imageUrl = (path: string | null) => {
  if (!path) return null;
  if (path.startsWith('/') || path.startsWith('http')) return path;
  return supabase?.storage.from('products').getPublicUrl(path).data.publicUrl ?? null;
};

export type StoreHead = {
  name: string; slug: string; logo_path: string | null; market: string | null; whatsapp_phone: string | null;
  hold_minutes: number; socials: Socials | null; storefront: unknown; banner_path: string | null;
  plan?: string; kind?: string; city?: string | null; tagline?: string | null; locations?: Branch[];
};
export type Branch = { name: string; area: string; address: string | null; phone: string | null; hours: string | null; pickup: boolean };

export default function Store({ slug: fixedSlug }: { slug?: string } = {}) {
  const params = useParams();
  const slug = fixedSlug ?? params.slug ?? '';
  const productId = params.productId;
  const [head, setHead] = useState<StoreHead | null>(null);
  const [rows, setRows] = useState<Row[] | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const [cart, setCart] = useState<Cart>(() => loadCart(slug));
  const [open, setOpen] = useState(false);
  const [buyerLayout, setBuyerLayout] = useState<'grid' | 'list' | null>(() => {
    try { const v = localStorage.getItem('woriki-buyer-layout'); return v === 'grid' || v === 'list' ? v : null; } catch { return null; }
  });

  useEffect(() => {
    if (!supabase) { setFailed('This store is not connected yet.'); return; }
    supabase.rpc('storefront_catalog', { p_merchant_slug: slug }).then(({ data, error }) => {
      if (error) setFailed('We could not load this store. Check your connection and refresh.');
      else setRows((data ?? []) as Row[]);
    });
    supabase.rpc('storefront_merchant', { p_merchant_slug: slug }).then(({ data }) => {
      const h = (data as StoreHead[] | null)?.[0] ?? null;
      setHead(h);
      if (h) document.title = `${h.name} · Woriki`;
    });
  }, [slug]);

  // A product link (/s/:slug/p/:id) scrolls to that product and highlights it.
  useEffect(() => {
    if (!productId || !rows) return;
    document.getElementById(`p-${productId}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }, [productId, rows]);

  useEffect(() => { try { localStorage.setItem(cartKey(slug), JSON.stringify(cart)); } catch { /* private mode */ } }, [slug, cart]);

  const design: StoreDesign = useMemo(() => readDesign(head?.storefront), [head]);
  const layout = buyerLayout ?? design.layout;

  const products = useMemo<Product[]>(() => {
    const map = new Map<string, Product>();
    for (const r of rows ?? []) {
      const p = map.get(r.product_id) ?? {
        id: r.product_id, name: r.product_name, description: r.description, moq: r.wholesale_moq,
        featured: r.featured, sort_order: r.sort_order, created_at: r.product_created_at, variants: [],
      };
      p.variants.push({ ...r, image_url: imageUrl(r.image_path) });
      map.set(r.product_id, p);
    }
    const list = [...map.values()].map((p) => ({ ...p, price: Math.min(...p.variants.map((v) => v.retail_price_kobo)) }));
    return sortProducts(list, design.sort);
  }, [rows, design.sort]);

  const byVariant = useMemo(() => new Map(products.flatMap((p) => p.variants.map((v) => [v.variant_id, { v, p }] as const))), [products]);
  const lines = Object.entries(cart).filter(([id, q]) => q > 0 && byVariant.has(id)).map(([id, q]) => ({ ...byVariant.get(id)!, q }));
  const productQty = (pid: string) => lines.filter((l) => l.p.id === pid).reduce((s, l) => s + l.q, 0);
  const priced: Priced[] = lines.map((l) => {
    const u = unitPrice(l.v, productQty(l.p.id), l.p.moq);
    return { v: l.v, q: l.q, unit: u.kobo, wholesale: u.wholesale, product: l.p };
  });
  const total = priced.reduce((s, l) => s + l.unit * l.q, 0);
  const count = lines.reduce((s, l) => s + l.q, 0);
  const wholesaler = rows?.[0]?.you_are_wholesaler ?? false;

  const setQty = (id: string, q: number, max: number) => setCart((c) => ({ ...c, [id]: Math.max(0, Math.min(q, max)) }));
  const chooseLayout = (l: 'grid' | 'list') => { setBuyerLayout(l); try { localStorage.setItem('woriki-buyer-layout', l); } catch { /* ignore */ } };

  if (failed) return <Notice title="Store unavailable" body={failed} />;
  if (!rows) return <Notice title="Opening the store…" body="Loading products and stock." />;
  if (rows.length === 0) return <Notice title="No store here" body="This link does not match a Woriki store, or it has no products yet." />;

  const gridClass = layout === 'list'
    ? 'grid-cols-1'
    : `${GRID_COLS_MOBILE[design.colsMobile]} ${GRID_COLS_DESKTOP[design.colsDesktop]}`;
  const banner = imageUrl(head?.banner_path ?? null);

  return (
    <div className="min-h-screen" style={{ '--accent': design.accent } as CSSProperties}>
      {design.announcement && (
        <p className="bg-[var(--accent)] text-white text-center font-tech text-[11px] uppercase tracking-wider px-4 py-2">{design.announcement}</p>
      )}
      <header className="sticky top-0 z-40 bg-concrete border-beam-b flex items-stretch justify-between h-16">
        <div className="flex items-center gap-3 px-4 lg:px-6 min-w-0">
          {head?.logo_path && <img src={imageUrl(head.logo_path)!} alt="" className="w-10 h-10 object-cover border-2 border-black shrink-0" />}
          <div className="min-w-0">
            <h1 className="font-extrabold uppercase tracking-tight text-lg lg:text-xl truncate leading-none">{head?.name ?? slug.replace(/-/g, ' ')}</h1>
            {head?.market && <p className="font-tech text-[10px] uppercase opacity-60 truncate">{head.market}</p>}
          </div>
          {wholesaler
            ? <span className="hidden sm:inline-flex items-center gap-1 font-tech text-[10px] uppercase border-2 px-2 py-0.5 border-[var(--accent)] text-[var(--accent)] shrink-0"><BadgeCheck className="w-3 h-3" /> Wholesale prices</span>
            : <Link to={`/s/${slug}/wholesale`} className="hidden sm:inline font-tech text-[10px] uppercase border-2 border-black px-2 py-0.5 hover:bg-black hover:text-white shrink-0">Reseller? Get wholesale prices</Link>}
        </div>
        <button onClick={() => setOpen(true)} className="flex items-center gap-3 px-5 border-l-2 border-black bg-black text-white hover:bg-[var(--accent)] label" aria-label={`Open cart, ${count} pieces`}>
          <ShoppingBag className="w-4 h-4" /> Cart <span className="bg-[var(--accent)] px-1.5 [font-variant-numeric:tabular-nums]">{count}</span>
        </button>
      </header>

      {banner && <img src={banner} alt="" className="w-full h-40 sm:h-56 lg:h-72 object-cover border-beam-b" />}

      <div className="flex items-center justify-between gap-3 px-4 lg:px-6 py-2.5 border-beam-b">
        {!wholesaler
          ? <Link to={`/s/${slug}/wholesale`} className="sm:hidden font-tech text-[10px] uppercase">Reseller? <span className="underline">Wholesale prices</span></Link>
          : <span className="sm:hidden font-tech text-[10px] uppercase text-[var(--accent)]">Wholesale prices</span>}
        <span className="hidden sm:inline font-tech text-[10px] uppercase opacity-60">{products.length} product{products.length === 1 ? '' : 's'}</span>
        <div className="flex border-2 border-black" role="group" aria-label="View">
          <button onClick={() => chooseLayout('grid')} aria-pressed={layout === 'grid'} aria-label="Show as grid" className={`p-2 ${layout === 'grid' ? 'bg-black text-white' : 'hover:bg-white'}`}><LayoutGrid className="w-4 h-4" /></button>
          <button onClick={() => chooseLayout('list')} aria-pressed={layout === 'list'} aria-label="Show as list" className={`p-2 border-l-2 border-black ${layout === 'list' ? 'bg-black text-white' : 'hover:bg-white'}`}><List className="w-4 h-4" /></button>
        </div>
      </div>

      <main className={`grid ${gridClass} border-l-2 border-black`}>
        {products.map((p) => (
          <StoreCard key={p.id} product={p} design={design} layout={layout} inCart={cart} qtyInCart={productQty(p.id)}
            focused={p.id === productId} link={`${window.location.origin}/s/${slug}/p/${p.id}`} onQty={setQty} />
        ))}
      </main>
      {head?.locations && head.locations.length > 0 && <Branches list={head.locations} />}
      {head && <SocialLinks socials={head.socials} whatsapp={head.whatsapp_phone} storeName={head.name} />}

      <footer className="px-4 lg:px-6 py-8 flex flex-wrap items-center justify-between gap-4">
        <span className="font-tech text-[10px] uppercase opacity-60 flex flex-wrap gap-4">Prices in naira · stock updates live
          <Link to="/terms" className="underline">Terms</Link><Link to="/privacy" className="underline">Privacy</Link></span>
        {head?.plan !== 'pro' && (
          <a href="https://woriki.pages.dev" className="flex items-center gap-2 font-tech text-[10px] uppercase opacity-70 hover:opacity-100">
            Store by <Wordmark className="h-6 w-auto" />
          </a>
        )}
      </footer>

      {open && <CartPanel slug={slug} lines={priced} total={total} onClose={() => setOpen(false)} setQty={setQty} onPaid={() => setCart({})} />}
    </div>
  );
}

type Priced = { v: CardVariant; q: number; unit: number; wholesale: boolean; product: { name: string } };

function CartPanel({ slug, lines, total, onClose, setQty, onPaid }: {
  slug: string; lines: Priced[]; total: number; onClose: () => void;
  setQty: (id: string, q: number, max: number) => void; onPaid: () => void;
}) {
  const [state, setState] = useState<{ kind: 'idle' | 'sending' } | { kind: 'error'; message: string }>({ kind: 'idle' });

  async function pay(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!supabase || lines.length === 0) return;
    const data = new FormData(e.currentTarget);
    setState({ kind: 'sending' });
    const { data: res, error } = await supabase.functions.invoke('create-checkout', {
      body: {
        merchant: slug,
        name: String(data.get('name') ?? ''),
        phone: String(data.get('phone') ?? ''),
        items: lines.map((l) => ({ variant_id: l.v.variant_id, quantity: l.q })),
      },
    });
    if (error || !res?.checkout_url) {
      let message = 'Could not open the payment page. Nothing was charged. Try again.';
      try { const body = await (error as { context?: Response })?.context?.json(); if (body?.error) message = body.error; } catch { /* keep default */ }
      setState({ kind: 'error', message });
      return;
    }
    onPaid();
    window.location.href = res.checkout_url;
  }

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-black/50" role="dialog" aria-modal="true" aria-label="Your cart" onClick={onClose}>
      <div className="w-full max-w-md bg-concrete h-full overflow-y-auto border-l-2 border-black flex flex-col" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between p-5 border-beam-b">
          <h2 className="text-2xl font-extrabold uppercase tracking-tight">Your cart</h2>
          <button onClick={onClose} className="p-2 border-beam hover:bg-black hover:text-white" aria-label="Close cart"><X className="w-5 h-5" /></button>
        </div>
        {lines.length === 0 ? (
          <p className="p-5 font-tech text-xs uppercase opacity-60">Nothing here yet. Tap Add on any item.</p>
        ) : (
          <>
            <ul className="divide-y-2 divide-black/10">
              {lines.map((l) => (
                <li key={l.v.variant_id} className="p-5 flex gap-4 items-center">
                  <span className="w-10 h-10 border-2 border-black shrink-0" style={{ background: l.v.swatch_hex ?? '#E6E6E6' }} aria-hidden />
                  <div className="flex-1 min-w-0">
                    <p className="font-semibold truncate">{l.product.name}</p>
                    <p className="font-tech text-[10px] uppercase opacity-60">
                      {l.v.label} · {naira(l.unit)} {l.wholesale ? '· wholesale' : ''}
                    </p>
                  </div>
                  <Stepper value={l.q} max={l.v.available} onChange={(q) => setQty(l.v.variant_id, q, l.v.available)} />
                </li>
              ))}
            </ul>
            <form onSubmit={pay} className="mt-auto p-5 border-beam-t grid gap-3 bg-white">
              <div className="flex justify-between items-end">
                <span className="label">Total</span>
                <span className="text-3xl font-extrabold tracking-tightest [font-variant-numeric:tabular-nums]">{naira(total)}</span>
              </div>
              <input id="buyer-name" name="name" required maxLength={80} autoComplete="name" placeholder="Your name" className="border-beam px-4 py-3 font-tech text-sm" />
              <input id="buyer-phone" name="phone" required inputMode="tel" autoComplete="tel" placeholder="Phone (0803 123 4567)" className="border-beam px-4 py-3 font-tech text-sm" />
              <button disabled={state.kind === 'sending'} className="bg-[var(--accent)] text-white py-4 font-bold uppercase hover:bg-black disabled:opacity-60">
                {state.kind === 'sending' ? 'Holding your stock…' : `Pay ${naira(total)}`}
              </button>
              <p className="font-tech text-[10px] uppercase opacity-60">
                Your pieces are held for 15 minutes while you pay by card or bank transfer. The final price is confirmed on the next page.
              </p>
              {state.kind === 'error' && <p role="alert" className="font-tech text-xs text-signal">{state.message}</p>}
            </form>
          </>
        )}
      </div>
    </div>
  );
}

function Branches({ list }: { list: Branch[] }) {
  return (
    <section className="px-4 lg:px-6 py-8 border-beam-b grid gap-4" aria-labelledby="branches">
      <h2 id="branches" className="text-2xl font-extrabold uppercase tracking-tight flex items-center gap-2"><MapPin className="w-5 h-5 text-[var(--accent)]" /> {list.length > 1 ? 'Our shops' : 'Find our shop'}</h2>
      <ul className="grid sm:grid-cols-2 lg:grid-cols-3 border-l-2 border-t-2 border-black">
        {list.map((b) => (
          <li key={b.name + b.area} className="border-r-2 border-b-2 border-black bg-white p-4 grid gap-1 content-start">
            <p className="font-bold uppercase">{b.name}</p>
            <p className="text-sm">{b.area}{b.address ? ` · ${b.address}` : ''}</p>
            {b.hours && <p className="font-tech text-[10px] uppercase opacity-70">{b.hours}</p>}
            <div className="flex flex-wrap gap-3 mt-1 font-tech text-[10px] uppercase">
              {b.pickup && <span className="border-2 border-[var(--accent)] text-[var(--accent)] px-1.5">Pickup here</span>}
              {b.phone && <a href={`tel:${b.phone}`} className="underline">Call {b.phone}</a>}
              <a href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent([b.address, b.area].filter(Boolean).join(', '))}`} target="_blank" rel="noreferrer" className="underline">Map</a>
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}

function Notice({ title, body }: { title: string; body: string }) {
  return (
    <div className="min-h-screen grid place-items-center p-6">
      <div className="border-beam bg-white p-8 max-w-md">
        <h1 className="text-2xl font-extrabold uppercase tracking-tight mb-3">{title}</h1>
        <p className="opacity-80 mb-6">{body}</p>
        <Link to="/" className="label underline">Woriki home</Link>
      </div>
    </div>
  );
}
