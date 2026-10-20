import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { BadgeCheck, Copy, Minus, Plus, ShoppingBag, X } from 'lucide-react';
import { useSession, friendlyError } from '../lib/auth';
import { SocialLinks, type Socials } from '../components/Socials';
import { Wordmark } from '../components/Logo';
import { naira } from '../lib/money';
import { supabase } from '../lib/supabase';

type Row = {
  product_id: string; product_name: string; description: string | null; wholesale_moq: number;
  variant_id: string; sku: string; label: string; options: Record<string, string>; swatch_hex: string | null;
  image_path: string | null; retail_price_kobo: number; wholesale_price_kobo: number | null;
  available: number; you_are_wholesaler: boolean;
};
type Product = { id: string; name: string; description: string | null; moq: number; variants: Row[] };
type Cart = Record<string, number>; // variant_id -> quantity

const cartKey = (slug: string) => `woriki-cart-${slug}`;
function loadCart(slug: string): Cart {
  try { return JSON.parse(localStorage.getItem(cartKey(slug)) ?? '{}'); } catch { return {}; }
}

// Mirrors public.price_rule for the preview. The server prices the order.
function unitPrice(v: Row, productQty: number, moq: number) {
  const wholesale = v.wholesale_price_kobo !== null && (v.you_are_wholesaler || productQty >= moq);
  return { kobo: wholesale ? v.wholesale_price_kobo! : v.retail_price_kobo, wholesale };
}

const imageUrl = (path: string | null) => {
  if (!path) return null;
  if (path.startsWith('/') || path.startsWith('http')) return path;
  return supabase?.storage.from('products').getPublicUrl(path).data.publicUrl ?? null;
};

type Head = { name: string; slug: string; logo_path: string | null; market: string | null; whatsapp_phone: string | null; hold_minutes: number; socials: Socials | null };

export default function Store() {
  const { slug = '', productId } = useParams();
  const [params, setParams] = useSearchParams();
  const [head, setHead] = useState<Head | null>(null);
  const [registering, setRegistering] = useState(params.get('wholesale') === '1');
  const [rows, setRows] = useState<Row[] | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const [cart, setCart] = useState<Cart>(() => loadCart(slug));
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (!supabase) { setFailed('This store is not connected yet.'); return; }
    supabase.rpc('storefront_catalog', { p_merchant_slug: slug }).then(({ data, error }) => {
      if (error) setFailed('We could not load this store. Check your connection and refresh.');
      else setRows((data ?? []) as Row[]);
    });
    supabase.rpc('storefront_merchant', { p_merchant_slug: slug }).then(({ data }) => {
      const h = (data as Head[] | null)?.[0] ?? null;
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

  const products = useMemo<Product[]>(() => {
    const map = new Map<string, Product>();
    for (const r of rows ?? []) {
      const p = map.get(r.product_id) ?? { id: r.product_id, name: r.product_name, description: r.description, moq: r.wholesale_moq, variants: [] };
      p.variants.push(r);
      map.set(r.product_id, p);
    }
    return [...map.values()];
  }, [rows]);

  const byVariant = useMemo(() => new Map((rows ?? []).map((r) => [r.variant_id, r])), [rows]);
  const lines = Object.entries(cart).filter(([id, q]) => q > 0 && byVariant.has(id)).map(([id, q]) => ({ v: byVariant.get(id)!, q }));
  const productQty = (productId: string) => lines.filter((l) => l.v.product_id === productId).reduce((s, l) => s + l.q, 0);
  const priced = lines.map((l) => {
    const p = products.find((x) => x.id === l.v.product_id)!;
    const u = unitPrice(l.v, productQty(p.id), p.moq);
    return { ...l, unit: u.kobo, wholesale: u.wholesale, product: p };
  });
  const total = priced.reduce((s, l) => s + l.unit * l.q, 0);
  const count = lines.reduce((s, l) => s + l.q, 0);
  const wholesaler = rows?.[0]?.you_are_wholesaler ?? false;

  const setQty = (id: string, q: number, max: number) =>
    setCart((c) => ({ ...c, [id]: Math.max(0, Math.min(q, max)) }));

  if (failed) return <Notice title="Store unavailable" body={failed} />;
  if (!rows) return <Notice title="Opening the store…" body="Loading products and stock." />;
  if (rows.length === 0) return <Notice title="No store here" body="This link does not match a Woriki store, or it has no products yet." />;

  return (
    <div className="min-h-screen">
      <header className="sticky top-0 z-40 bg-concrete border-beam-b flex items-stretch justify-between h-16">
        <div className="flex items-center gap-3 px-4 lg:px-6 min-w-0">
          {head?.logo_path && <img src={imageUrl(head.logo_path)!} alt="" className="w-10 h-10 object-cover border-2 border-black shrink-0" />}
          <div className="min-w-0">
            <h1 className="font-extrabold uppercase tracking-tight text-lg lg:text-xl truncate leading-none">{head?.name ?? slug.replace(/-/g, ' ')}</h1>
            {head?.market && <p className="font-tech text-[10px] uppercase opacity-60 truncate">{head.market}</p>}
          </div>
          {wholesaler
            ? <span className="hidden sm:inline-flex items-center gap-1 font-tech text-[10px] uppercase border-2 px-2 py-0.5 border-signal text-signal shrink-0"><BadgeCheck className="w-3 h-3" /> Wholesale prices</span>
            : <button onClick={() => setRegistering(true)} className="hidden sm:inline font-tech text-[10px] uppercase border-2 border-black px-2 py-0.5 hover:bg-black hover:text-white shrink-0">Reseller? Get wholesale prices</button>}
        </div>
        <button onClick={() => setOpen(true)} className="flex items-center gap-3 px-5 border-l-2 border-black bg-black text-white hover:bg-signal label" aria-label={`Open cart, ${count} pieces`}>
          <ShoppingBag className="w-4 h-4" /> Cart <span className="bg-signal px-1.5 [font-variant-numeric:tabular-nums]">{count}</span>
        </button>
      </header>

      {!wholesaler && (
        <button onClick={() => setRegistering(true)} className="sm:hidden w-full border-beam-b px-4 py-3 font-tech text-[10px] uppercase text-left bg-white">
          Reseller? <span className="underline">Register for wholesale prices</span>
        </button>
      )}
      <main className="grid md:grid-cols-2 xl:grid-cols-3 gap-0.5 bg-black border-beam-b">
        {products.map((p) => <ProductCard key={p.id} product={p} slug={slug} focused={p.id === productId} cart={cart} setQty={setQty} qtyInCart={productQty(p.id)} />)}
      </main>
      {head && <SocialLinks socials={head.socials} whatsapp={head.whatsapp_phone} storeName={head.name} />}

      <footer className="px-4 lg:px-6 py-8 flex flex-wrap items-center justify-between gap-4">
        <span className="font-tech text-[10px] uppercase opacity-60 flex flex-wrap gap-4">Prices in naira · stock updates live
          <Link to="/terms" className="underline">Terms</Link><Link to="/privacy" className="underline">Privacy</Link></span>
        <Link to="/" className="flex items-center gap-2 font-tech text-[10px] uppercase opacity-70 hover:opacity-100">
          Store by <Wordmark className="h-6 w-auto" />
        </Link>
      </footer>

      {registering && <RegisterWholesale slug={slug} storeName={head?.name ?? slug} onClose={() => { setRegistering(false); if (params.get('wholesale')) { params.delete('wholesale'); setParams(params, { replace: true }); } }} />}
      {open && <CartPanel slug={slug} lines={priced} total={total} onClose={() => setOpen(false)} setQty={setQty} onPaid={() => setCart({})} />}
    </div>
  );
}

function ProductCard({ product, slug, focused, cart, setQty, qtyInCart }: {
  product: Product; slug: string; focused: boolean; cart: Cart; qtyInCart: number; setQty: (id: string, q: number, max: number) => void;
}) {
  const [pick, setPick] = useState(0);
  const [copied, setCopied] = useState(false);
  const link = `${window.location.origin}/s/${slug}/p/${product.id}`;
  const v = product.variants[pick];
  const img = imageUrl(v.image_path);
  const inCart = cart[v.variant_id] ?? 0;
  const u = unitPrice(v, Math.max(qtyInCart, 1), product.moq);

  return (
    <article id={`p-${product.id}`} className={`bg-concrete flex flex-col scroll-mt-20 ${focused ? 'outline outline-4 outline-signal -outline-offset-4' : ''}`}>
      {/* The swatch colour floods the frame: the buyer cannot miss which colour is picked. */}
      <div className="relative aspect-[4/3] overflow-hidden transition-colors duration-300" style={{ background: v.swatch_hex ?? '#1A1A1A' }}>
        {img && <img src={img} alt={`${product.name}, ${v.label}`} loading="lazy" className="absolute inset-0 w-full h-full object-cover mix-blend-normal" />}
        <span key={v.variant_id} className="absolute top-3 left-3 bg-black text-white font-tech text-[10px] uppercase px-2 py-1 feed-in">{v.label || v.sku}</span>
        {v.available === 0 && <span className="absolute inset-0 grid place-items-center bg-black/60 text-white font-extrabold uppercase text-2xl">Sold out</span>}
        <span className="absolute inset-x-0 bottom-0 h-4 border-t-2 border-black transition-colors duration-300" style={{ background: v.swatch_hex ?? '#E6E6E6' }} aria-hidden />
      </div>
      <div className="p-5 flex flex-col gap-4 flex-1">
        <div>
          <div className="flex justify-between gap-3 items-start">
            <h2 className="font-bold uppercase text-lg leading-tight">{product.name}</h2>
            <button onClick={async () => { try { await navigator.clipboard.writeText(link); setCopied(true); setTimeout(() => setCopied(false), 1500); } catch { /* manual */ } }}
              className="shrink-0 font-tech text-[10px] uppercase flex items-center gap-1 opacity-60 hover:opacity-100" aria-label={`Copy link to ${product.name}`}>
              <Copy className="w-3 h-3" /> {copied ? 'Copied' : 'Link'}
            </button>
          </div>
          {product.description && <p className="text-sm opacity-70 mt-1">{product.description}</p>}
        </div>
        {product.variants.length > 1 && (
          <div className="grid gap-0.5 bg-black border-beam" role="radiogroup" aria-label="Colour"
            style={{ gridTemplateColumns: `repeat(${Math.min(product.variants.length, 4)}, minmax(0, 1fr))` }}>
            {product.variants.map((x, i) => (
              <button key={x.variant_id} role="radio" aria-checked={pick === i} aria-label={x.label || x.sku} onClick={() => setPick(i)}
                className={`relative h-14 ${pick === i ? 'outline outline-4 outline-signal -outline-offset-4' : ''} ${x.available === 0 ? 'opacity-40' : ''}`}
                style={{ background: x.swatch_hex ?? '#E6E6E6' }}>
                {x.available === 0 && <span className="absolute inset-0 grid place-items-center font-tech text-[9px] uppercase bg-white/60">Out</span>}
              </button>
            ))}
          </div>
        )}
        <div className="flex items-end justify-between gap-3 mt-auto">
          <div>
            <p className="text-3xl font-extrabold tracking-tightest [font-variant-numeric:tabular-nums]">{naira(u.kobo)}</p>
            <p className="font-tech text-[10px] uppercase opacity-70">
              {v.you_are_wholesaler ? 'Your wholesale price'
                : v.wholesale_price_kobo !== null ? `${naira(v.wholesale_price_kobo)} each from ${product.moq} pcs` : 'Retail price'}
            </p>
            <p className="font-tech text-[10px] uppercase opacity-50 mt-1">{v.available} available</p>
          </div>
          <Stepper value={inCart} max={v.available} onChange={(q) => setQty(v.variant_id, q, v.available)} />
        </div>
      </div>
    </article>
  );
}

function Stepper({ value, max, onChange }: { value: number; max: number; onChange: (q: number) => void }) {
  if (value === 0) {
    return (
      <button disabled={max === 0} onClick={() => onChange(1)} className="bg-black text-white px-4 py-3 label hover:bg-signal disabled:opacity-40">
        Add
      </button>
    );
  }
  return (
    <div className="flex items-stretch border-beam bg-white">
      <button onClick={() => onChange(value - 1)} className="px-3 hover:bg-black hover:text-white" aria-label="One fewer"><Minus className="w-4 h-4" /></button>
      <input value={value} inputMode="numeric" aria-label="Quantity"
        onChange={(e) => onChange(Number(e.target.value.replace(/\D/g, '')) || 0)}
        className="w-14 text-center font-tech font-bold border-x-2 border-black py-2 bg-white" />
      <button onClick={() => onChange(value + 1)} disabled={value >= max} className="px-3 hover:bg-black hover:text-white disabled:opacity-30" aria-label="One more"><Plus className="w-4 h-4" /></button>
    </div>
  );
}

type Priced = { v: Row; q: number; unit: number; wholesale: boolean; product: Product };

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
              <button disabled={state.kind === 'sending'} className="bg-signal text-white py-4 font-bold uppercase hover:bg-black disabled:opacity-60">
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

function RegisterWholesale({ slug, storeName, onClose }: { slug: string; storeName: string; onClose: () => void }) {
  const session = useSession();
  const navigate = useNavigate();
  const [state, setState] = useState<{ kind: 'idle' | 'sending' | 'done' } | { kind: 'error'; message: string }>({ kind: 'idle' });

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!supabase) return;
    const d = new FormData(e.currentTarget);
    setState({ kind: 'sending' });
    const { error } = await supabase.rpc('register_wholesaler', {
      p_merchant_slug: slug, p_name: String(d.get('name') ?? ''), p_phone: String(d.get('phone') ?? ''), p_business: String(d.get('business') ?? ''),
    });
    setState(error ? { kind: 'error', message: friendlyError(error.message) } : { kind: 'done' });
  }

  return (
    <div className="fixed inset-0 z-50 grid place-items-end sm:place-items-center bg-black/50 p-0 sm:p-4" role="dialog" aria-modal="true" aria-label="Register for wholesale prices" onClick={onClose}>
      <div className="w-full sm:max-w-md bg-concrete border-2 border-black p-6 grid gap-4" onClick={(e) => e.stopPropagation()}>
        <div className="flex justify-between items-start gap-4">
          <h2 className="text-2xl font-extrabold uppercase tracking-tight leading-tight">Wholesale prices at {storeName}</h2>
          <button onClick={onClose} aria-label="Close" className="p-1 border-2 border-black"><X className="w-4 h-4" /></button>
        </div>
        {session === undefined ? <p className="font-tech text-xs uppercase">Checking…</p>
          : !session ? (
            <>
              <p className="opacity-80">Register once. When {storeName} approves you, you see wholesale prices on every order, even for a few pieces.</p>
              <button onClick={() => navigate(`/login?next=${encodeURIComponent(`/s/${slug}?wholesale=1`)}`)} className="bg-signal text-white py-3.5 font-bold uppercase">Sign in to register</button>
            </>
          ) : state.kind === 'done' ? (
            <p className="border-2 border-signal p-4">Request sent. {storeName} will review it; once approved, this store shows you wholesale prices when you are signed in.</p>
          ) : (
            <form onSubmit={submit} className="grid gap-3">
              <input name="name" required placeholder="Your name" aria-label="Your name" className="border-2 border-black bg-white px-4 py-3 font-tech text-sm" />
              <input name="business" placeholder="Business name (optional)" aria-label="Business name" className="border-2 border-black bg-white px-4 py-3 font-tech text-sm" />
              <input name="phone" required inputMode="tel" placeholder="Phone (0803 123 4567)" aria-label="Phone" className="border-2 border-black bg-white px-4 py-3 font-tech text-sm" />
              <button disabled={state.kind === 'sending'} className="bg-signal text-white py-3.5 font-bold uppercase disabled:opacity-60">{state.kind === 'sending' ? 'Sending…' : 'Ask for wholesale prices'}</button>
              {state.kind === 'error' && <p role="alert" className="font-tech text-xs text-signal">{state.message}</p>}
            </form>
          )}
      </div>
    </div>
  );
}
