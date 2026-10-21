import { useEffect, useState, type CSSProperties, type FormEvent } from 'react';
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { Menu as MenuIcon, Minus, Plus, ShoppingBag, Trash2, User, X } from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { naira } from '../../lib/money';
import { Wordmark } from '../../components/Logo';
import { imageUrl, StoreProvider, useStore } from './context';

/**
 * A merchant's store as its own website. Every buyer page (home, product,
 * account, wholesale, tracking) sits inside this frame, so a buyer never
 * lands on a Woriki page while shopping. Woriki appears once, small, in
 * the footer.
 */
export default function StoreLayout({ slug, base, children, allowClosed = false }: { slug: string; base: string; children?: React.ReactNode; allowClosed?: boolean }) {
  return (
    <StoreProvider slug={slug} base={base}>
      <Frame allowClosed={allowClosed}>{children ?? <Outlet />}</Frame>
    </StoreProvider>
  );
}

function Frame({ children, allowClosed }: { children: React.ReactNode; allowClosed: boolean }) {
  const { head, base, design, count, setCartOpen, cartOpen, wholesaler, rows, failed } = useStore();
  const [menu, setMenu] = useState(false);
  const location = useLocation();
  useEffect(() => { setMenu(false); window.scrollTo(0, 0); }, [location.pathname]);

  const name = head?.name ?? '';
  const logo = imageUrl(head?.logo_path ?? null);
  const nav = [
    { to: `${base}/`, label: 'Shop', end: true },
    { to: `${base}/#about`, label: 'About' },
    ...(head?.locations?.length ? [{ to: `${base}/#visit`, label: 'Visit us' }] : []),
    { to: `${base}/track`, label: 'Track order' },
    ...(!wholesaler ? [{ to: `${base}/wholesale`, label: 'Wholesale' }] : []),
  ];

  if (failed) return <Plain title="Store unavailable" body={failed} />;
  if (!rows || !head) return <div className="storefront min-h-screen grid place-items-center text-sm text-neutral-500">Loading…</div>;
  // A tracking link still works after a store closes.
  if (rows.length === 0 && !allowClosed) return <Plain title="This store is closed" body="There is nothing for sale here right now. Check the link you were sent." />;

  return (
    <div className="storefront min-h-screen flex flex-col bg-white text-neutral-900" style={{ '--accent': design.accent } as CSSProperties}>
      {design.announcement && <p className="bg-[var(--accent)] text-white text-center text-xs tracking-wide px-4 py-2">{design.announcement}</p>}
      <header className="sticky top-0 z-40 bg-white/95 backdrop-blur border-b border-neutral-200">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 h-16 lg:h-20 grid grid-cols-[1fr_auto_1fr] items-center gap-4">
          <div className="flex items-center gap-1">
            <button onClick={() => setMenu(true)} className="lg:hidden p-2 -ml-2" aria-label="Menu"><MenuIcon className="w-5 h-5" /></button>
            <nav aria-label={`${name} menu`} className="hidden lg:flex items-center gap-7 text-sm">
              {nav.map((n) => (
                <NavLink key={n.label} to={n.to} end={n.end} className={({ isActive }) => `hover:text-[var(--accent)] transition-colors ${isActive && n.end ? 'font-semibold' : 'text-neutral-600'}`}>{n.label}</NavLink>
              ))}
            </nav>
          </div>
          <Link to={`${base}/`} className="justify-self-center flex items-center gap-3 min-w-0" aria-label={`${name} home`}>
            {logo
              ? <img src={logo} alt={name} className="h-9 lg:h-11 w-auto max-w-[160px] object-contain" />
              : <span className="text-lg lg:text-2xl font-bold tracking-tight truncate max-w-[52vw]">{name}</span>}
          </Link>
          <div className="justify-self-end flex items-center gap-1">
            <Link to={`${base}/account`} className="p-2 hover:text-[var(--accent)]" aria-label="Your account and orders"><User className="w-5 h-5" /></Link>
            <button onClick={() => setCartOpen(true)} className="relative p-2 hover:text-[var(--accent)]" aria-label={`Cart, ${count} items`}>
              <ShoppingBag className="w-5 h-5" />
              {count > 0 && <span className="absolute -top-0.5 -right-0.5 min-w-[18px] h-[18px] px-1 rounded-full bg-[var(--accent)] text-white text-[10px] font-semibold grid place-items-center tabular-nums">{count}</span>}
            </button>
          </div>
        </div>
      </header>

      {menu && (
        <div className="fixed inset-0 z-50 bg-black/40 lg:hidden" onClick={() => setMenu(false)}>
          <nav className="absolute left-0 top-0 h-full w-[300px] max-w-[85vw] bg-white p-6 grid content-start gap-1" onClick={(e) => e.stopPropagation()} aria-label={`${name} menu`}>
            <button onClick={() => setMenu(false)} className="justify-self-end p-2 -mr-2" aria-label="Close menu"><X className="w-5 h-5" /></button>
            {nav.map((n) => <Link key={n.label} to={n.to} className="py-3 text-lg border-b border-neutral-100">{n.label}</Link>)}
            <Link to={`${base}/account`} className="py-3 text-lg">My account</Link>
          </nav>
        </div>
      )}

      <main className="flex-1">{children}</main>

      <footer className="bg-neutral-950 text-neutral-400 mt-16">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 py-14 grid gap-10 sm:grid-cols-[1.6fr_1fr_1fr]">
          <div className="grid gap-3 content-start">
            {logo ? <img src={logo} alt={name} className="h-10 w-auto max-w-[160px] object-contain bg-white p-1.5 justify-self-start" /> : <p className="text-white text-xl font-bold">{name}</p>}
            {head.tagline && <p className="text-sm max-w-[40ch]">{head.tagline}</p>}
            {(head.market || head.city) && <p className="text-xs">{[head.market, head.city].filter(Boolean).join(', ')}</p>}
          </div>
          <FooterList title="Shop" links={nav.filter((n) => n.label !== 'Track order')} />
          <FooterList title="Help" links={[{ to: `${base}/track`, label: 'Track an order' }, { to: `${base}/account`, label: 'My account' }, { to: `${base}/wholesale`, label: 'Wholesale prices' }, { to: `${base}/policies`, label: 'Privacy & terms' }]} />
        </div>
        <div className="border-t border-white/10">
          <div className="max-w-7xl mx-auto px-4 sm:px-6 py-5 flex flex-wrap items-center justify-between gap-3 text-xs">
            <span>© {new Date().getFullYear()} {name} · Prices in naira</span>
            {head.plan !== 'pro' && (
              <a href="https://woriki.pages.dev" target="_blank" rel="noreferrer" className="flex items-center gap-2 text-neutral-500 hover:text-white">Store built with <Wordmark className="h-4 w-auto text-white" /></a>
            )}
          </div>
        </div>
      </footer>

      {cartOpen && <CartDrawer />}
      <StoreCookieNotice storeName={name} base={base} />
    </div>
  );
}

function FooterList({ title, links }: { title: string; links: { to: string; label: string }[] }) {
  return (
    <ul className="grid gap-2.5 content-start text-sm">
      <li className="text-white font-semibold mb-1">{title}</li>
      {links.map((l) => <li key={l.label}><Link to={l.to} className="hover:text-white">{l.label}</Link></li>)}
    </ul>
  );
}

export function Plain({ title, body }: { title: string; body: string }) {
  return (
    <div className="storefront min-h-screen grid place-items-center p-6 bg-white text-neutral-900">
      <div className="max-w-md text-center grid gap-3">
        <h1 className="text-2xl font-bold">{title}</h1>
        <p className="text-neutral-600">{body}</p>
      </div>
    </div>
  );
}

/** Quantity control used across the store. */
export function Qty({ value, max, onChange, size = 'md' }: { value: number; max: number; onChange: (q: number) => void; size?: 'sm' | 'md' }) {
  const h = size === 'sm' ? 'h-9' : 'h-11';
  return (
    <div className={`inline-flex items-stretch border border-neutral-300 ${h}`}>
      <button type="button" onClick={() => onChange(value - 1)} disabled={value <= 0} className="px-3 hover:bg-neutral-100 disabled:opacity-30" aria-label="One fewer"><Minus className="w-3.5 h-3.5" /></button>
      <input value={value} inputMode="numeric" aria-label="Quantity" onChange={(e) => onChange(Number(e.target.value.replace(/\D/g, '')) || 0)}
        className="w-10 text-center text-sm font-medium bg-transparent outline-none tabular-nums" />
      <button type="button" onClick={() => onChange(value + 1)} disabled={value >= max} className="px-3 hover:bg-neutral-100 disabled:opacity-30" aria-label="One more"><Plus className="w-3.5 h-3.5" /></button>
    </div>
  );
}

const STATES = ['Lagos', 'Abuja (FCT)', 'Abia', 'Adamawa', 'Akwa Ibom', 'Anambra', 'Bauchi', 'Bayelsa', 'Benue', 'Borno', 'Cross River', 'Delta', 'Ebonyi', 'Edo', 'Ekiti', 'Enugu', 'Gombe', 'Imo', 'Jigawa', 'Kaduna', 'Kano', 'Katsina', 'Kebbi', 'Kogi', 'Kwara', 'Nasarawa', 'Niger', 'Ogun', 'Ondo', 'Osun', 'Oyo', 'Plateau', 'Rivers', 'Sokoto', 'Taraba', 'Yobe', 'Zamfara'];

function CartDrawer() {
  const { slug, base, head, lines, total, setQty, setCartOpen, clearCart } = useStore();
  const navigate = useNavigate();
  const pickups = (head?.locations ?? []).filter((l) => l.pickup);
  const [method, setMethod] = useState<'delivery' | 'pickup'>('delivery');
  const [state, setState] = useState<{ kind: 'idle' | 'sending' } | { kind: 'error'; message: string }>({ kind: 'idle' });
  useEffect(() => {
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') setCartOpen(false); };
    document.addEventListener('keydown', esc);
    document.body.style.overflow = 'hidden';
    return () => { document.removeEventListener('keydown', esc); document.body.style.overflow = ''; };
  }, [setCartOpen]);

  async function pay(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!supabase || lines.length === 0) return;
    const d = new FormData(e.currentTarget);
    const delivery = method === 'pickup'
      ? { method, pickup: String(d.get('pickup') ?? pickups[0]?.name ?? '') }
      : { method, address: String(d.get('address') ?? '').trim(), city: String(d.get('city') ?? '').trim(), state: String(d.get('state') ?? ''), note: String(d.get('note') ?? '').trim() };
    if (delivery.method === 'delivery' && (!delivery.address || !delivery.city)) { setState({ kind: 'error', message: 'Add your delivery address and city.' }); return; }
    setState({ kind: 'sending' });
    const { data: res, error } = await supabase.functions.invoke('create-checkout', {
      body: {
        merchant: slug, name: String(d.get('name') ?? ''), phone: String(d.get('phone') ?? ''), email: String(d.get('email') ?? '').trim() || undefined,
        items: lines.map((l) => ({ variant_id: l.v.variant_id, quantity: l.q })), delivery,
      },
    });
    if (error || !res?.checkout_url) {
      let message = 'Could not open the payment page. Nothing was charged. Try again.';
      try { const body = await (error as { context?: Response })?.context?.json(); if (body?.error) message = body.error; } catch { /* keep default */ }
      setState({ kind: 'error', message });
      return;
    }
    clearCart();
    window.location.href = res.checkout_url;
  }

  const field = 'w-full border border-neutral-300 px-3.5 py-3 text-sm outline-none focus:border-neutral-900 bg-white';
  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-black/40" role="dialog" aria-modal="true" aria-label="Your cart" onClick={() => setCartOpen(false)}>
      <div className="w-full max-w-md bg-white h-full overflow-y-auto flex flex-col" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between px-6 py-5 border-b border-neutral-200">
          <h2 className="text-lg font-semibold">Your cart</h2>
          <button onClick={() => setCartOpen(false)} className="p-2 -mr-2" aria-label="Close cart"><X className="w-5 h-5" /></button>
        </div>
        {lines.length === 0 ? (
          <div className="p-6 grid gap-4 text-center">
            <p className="text-neutral-500">Your cart is empty.</p>
            <button onClick={() => { setCartOpen(false); navigate(`${base}/`); }} className="justify-self-center bg-neutral-900 text-white px-6 py-3 text-sm font-medium">Continue shopping</button>
          </div>
        ) : (
          <>
            <ul className="divide-y divide-neutral-100 px-6">
              {lines.map((l) => (
                <li key={l.v.variant_id} className="py-5 grid grid-cols-[72px_1fr] gap-4">
                  <span className="w-[72px] h-[72px] bg-neutral-100 grid place-items-center overflow-hidden" style={{ background: l.v.image_url ? undefined : l.v.swatch_hex ?? undefined }}>
                    {l.v.image_url && <img src={l.v.image_url} alt="" className="w-full h-full object-contain" />}
                  </span>
                  <div className="min-w-0 grid gap-2">
                    <div className="flex justify-between gap-3">
                      <div className="min-w-0">
                        <p className="font-medium text-sm leading-snug">{l.product.name}</p>
                        <p className="text-xs text-neutral-500">{l.v.label}{l.wholesale ? ' · wholesale price' : ''}</p>
                      </div>
                      <p className="text-sm font-medium tabular-nums shrink-0">{naira(l.unit * l.q)}</p>
                    </div>
                    <div className="flex items-center gap-3">
                      <Qty size="sm" value={l.q} max={l.v.available} onChange={(q) => setQty(l.v.variant_id, q, l.v.available)} />
                      <button onClick={() => setQty(l.v.variant_id, 0, 0)} className="text-neutral-400 hover:text-neutral-900" aria-label={`Remove ${l.product.name}`}><Trash2 className="w-4 h-4" /></button>
                    </div>
                  </div>
                </li>
              ))}
            </ul>
            <CartExtras />
            <form onSubmit={pay} className="mt-auto px-6 py-6 border-t border-neutral-200 grid gap-3 bg-neutral-50">
              <div className="flex justify-between items-baseline">
                <span className="text-sm text-neutral-600">Subtotal</span>
                <span className="text-xl font-semibold tabular-nums">{naira(total)}</span>
              </div>
              <div className="grid grid-cols-2 border border-neutral-300 bg-white text-sm" role="radiogroup" aria-label="How you get it">
                {(['delivery', 'pickup'] as const).map((m) => (
                  <button key={m} type="button" role="radio" aria-checked={method === m} disabled={m === 'pickup' && pickups.length === 0}
                    onClick={() => setMethod(m)} className={`py-2.5 ${method === m ? 'bg-neutral-900 text-white' : ''} disabled:opacity-40`}>
                    {m === 'delivery' ? 'Deliver to me' : 'Pick up'}
                  </button>
                ))}
              </div>
              <input name="name" required maxLength={80} autoComplete="name" placeholder="Full name" className={field} />
              <div className="grid grid-cols-2 gap-3">
                <input name="phone" required inputMode="tel" autoComplete="tel" placeholder="Phone" className={field} />
                <input name="email" type="email" autoComplete="email" placeholder="Email (for receipts)" className={field} />
              </div>
              {method === 'delivery' ? (
                <>
                  <input name="address" required autoComplete="street-address" placeholder="Street address, landmark" className={field} />
                  <div className="grid grid-cols-2 gap-3">
                    <input name="city" required autoComplete="address-level2" placeholder="City / area" className={field} />
                    <select name="state" defaultValue="Lagos" className={field} aria-label="State">{STATES.map((s) => <option key={s}>{s}</option>)}</select>
                  </div>
                  <input name="note" maxLength={200} placeholder="Note for delivery (optional)" className={field} />
                </>
              ) : (
                <select name="pickup" className={field} aria-label="Pick up from">{pickups.map((p) => <option key={p.name} value={p.name}>{p.name} · {p.area}</option>)}</select>
              )}
              <button disabled={state.kind === 'sending'} className="bg-[var(--accent)] text-white py-4 text-sm font-semibold tracking-wide hover:brightness-110 disabled:opacity-60">
                {state.kind === 'sending' ? 'Holding your items…' : `Checkout · ${naira(total)}`}
              </button>
              <p className="text-xs text-neutral-500 leading-relaxed">Your items are held for {head?.hold_minutes ?? 15} minutes while you pay by card or bank transfer. {method === 'delivery' ? 'The store confirms the delivery fee and courier with you.' : 'You get a message when it is ready to collect.'}</p>
              {state.kind === 'error' && <p role="alert" className="text-sm text-red-600">{state.message}</p>}
            </form>
          </>
        )}
      </div>
    </div>
  );
}

/**
 * Under the cart lines: how close the buyer is to the wholesale price, a
 * few things to add, and who they are buying from.
 */
function CartExtras() {
  const { lines, products, cart, setQty, head, productQty } = useStore();
  // "Add 3 more for the wholesale price": per product, counted across colours.
  const nudges = [...new Map(lines.map((l) => [l.product.id, l.product])).values()].map((p) => {
    const have = productQty(p.id);
    const v = p.variants.find((x) => x.wholesale_price_kobo !== null && !x.you_are_wholesaler);
    const missing = p.moq - have;
    if (!v || missing <= 0 || missing > Math.max(6, Math.ceil(p.moq / 2))) return null;
    return { p, v, missing };
  }).filter(Boolean) as { p: (typeof products)[number]; v: (typeof products)[number]['variants'][number]; missing: number }[];
  const extras = products.filter((p) => !lines.some((l) => l.product.id === p.id) && p.variants.some((v) => v.available > 0))
    .sort((a, b) => Number(b.featured) - Number(a.featured)).slice(0, 3);
  const pickups = (head?.locations ?? []).filter((l) => l.pickup);

  return (
    <div className="px-6 pb-6 grid gap-5">
      {nudges.map(({ p, v, missing }) => (
        <div key={p.id} className="bg-[var(--accent)]/10 border border-[var(--accent)]/30 p-3 text-sm flex items-center justify-between gap-3">
          <span>Add <b>{missing} more</b> {p.name} (any colour) and pay <b>{naira(v.wholesale_price_kobo!)}</b> each.</span>
          <button onClick={() => setQty(v.variant_id, (cart[v.variant_id] ?? 0) + missing, v.available)} disabled={v.available < (cart[v.variant_id] ?? 0) + missing}
            className="shrink-0 bg-neutral-900 text-white px-3 py-1.5 text-xs font-medium disabled:opacity-40">Add {missing}</button>
        </div>
      ))}
      {extras.length > 0 && (
        <div className="grid gap-3">
          <p className="text-sm font-semibold">You may also like</p>
          <ul className="grid grid-cols-3 gap-3">
            {extras.map((p) => {
              const v = p.variants.find((x) => x.available > 0)!;
              return (
                <li key={p.id} className="grid gap-1.5 text-xs">
                  <span className="aspect-square bg-neutral-100 overflow-hidden" style={{ background: v.image_url ? undefined : v.swatch_hex ?? undefined }}>{v.image_url && <img src={v.image_url} alt="" className="w-full h-full object-contain p-1" />}</span>
                  <span className="line-clamp-1">{p.name}</span>
                  <button onClick={() => setQty(v.variant_id, (cart[v.variant_id] ?? 0) + 1, v.available)} className="border border-neutral-300 py-1 hover:border-neutral-900">+ {naira(v.retail_price_kobo)}</button>
                </li>
              );
            })}
          </ul>
        </div>
      )}
      <ul className="grid gap-2 text-xs text-neutral-600 border-t border-neutral-100 pt-4">
        <li><b className="text-neutral-900">Sold by {head?.name}</b>{head?.market || head?.city ? ` · ${[head?.market, head?.city].filter(Boolean).join(', ')}` : ''}</li>
        <li>Delivery anywhere in Nigeria, with a tracking link for every step.</li>
        {pickups.length > 0 && <li>Or collect from {pickups.map((p) => `${p.name} (${p.area})`).join(', ')}.</li>}
        <li>Secure payment by card or bank transfer. If an item sells out before you pay, you get a full refund.</li>
      </ul>
    </div>
  );
}

const COOKIE_KEY = 'woriki-store-cookie-notice';
/** The store's own small notice: only the storage the shop needs (cart, sign-in). */
function StoreCookieNotice({ storeName, base }: { storeName: string; base: string }) {
  const [open, setOpen] = useState(() => { try { return localStorage.getItem(COOKIE_KEY) !== '1'; } catch { return true; } });
  if (!open) return null;
  const ok = () => { try { localStorage.setItem(COOKIE_KEY, '1'); } catch { /* hide for this visit */ } setOpen(false); };
  return (
    <div role="region" aria-label="Cookie notice" className="fixed z-[45] left-3 right-3 sm:left-5 sm:right-auto sm:max-w-sm bottom-[calc(12px+env(safe-area-inset-bottom,0px))] bg-white border border-neutral-200 shadow-xl p-4 grid gap-3 text-sm">
      <p className="text-neutral-700 leading-relaxed">{storeName} only stores what the shop needs to work: your cart and your sign-in. No ads, no tracking. <Link to={`${base}/policies`} className="underline">Read more</Link></p>
      <button onClick={ok} className="justify-self-start bg-neutral-900 text-white px-5 py-2 text-sm font-medium">OK</button>
    </div>
  );
}
