import { useEffect, useState, type CSSProperties, type FormEvent } from 'react';
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { BadgeCheck, Menu as MenuIcon, Minus, Plus, ShoppingBag, Trash2, User, X } from 'lucide-react';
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
  if (!rows || !head) return <div className="storefront min-h-screen grid place-items-center text-sm text-black/60">Loading…</div>;
  // A tracking link still works after a store closes.
  if (rows.length === 0 && !allowClosed) return <Plain title="This store is closed" body="There is nothing for sale here right now. Check the link you were sent." />;

  return (
    <div className="storefront min-h-screen flex flex-col bg-concrete text-rebar" style={{ '--accent': design.accent } as CSSProperties}>
      {design.announcement && <p className="bg-[var(--accent)] text-white text-center font-tech text-[11px] uppercase tracking-wider px-4 py-2">{design.announcement}</p>}

      {/* The store's own header, in beams: its logo or name, its menu, its cart. */}
      <header className="sticky top-0 z-40 bg-concrete border-beam-b flex items-stretch justify-between h-16">
        <Link to={`${base}/`} className="flex items-center gap-3 px-4 lg:px-6 min-w-0 border-r-2 border-black" aria-label={`${name} home`}>
          {logo && <img src={logo} alt="" className="h-10 w-10 object-contain bg-white border-2 border-black shrink-0" />}
          <span className="font-extrabold uppercase tracking-tight text-[15px] sm:text-lg lg:text-xl leading-[1.05] line-clamp-2 [overflow-wrap:anywhere]">{name}</span>
        </Link>
        <nav aria-label={`${name} menu`} className="hidden lg:flex items-stretch mr-auto">
          {nav.map((n) => (
            <NavLink key={n.label} to={n.to} end={n.end}
              className={({ isActive }) => `px-5 flex items-center border-r-2 border-black label text-[11px] ${isActive && n.end ? 'bg-black text-white' : 'hover:bg-black hover:text-white'}`}>{n.label}</NavLink>
          ))}
          {wholesaler && <span className="px-5 flex items-center gap-1.5 border-r-2 border-black label text-[11px] text-[var(--accent)]"><BadgeCheck className="w-4 h-4" /> Wholesale prices on</span>}
        </nav>
        <div className="flex items-stretch">
          <Link to={`${base}/account`} className="hidden sm:flex px-4 items-center border-l-2 border-black hover:bg-black hover:text-white" aria-label="Your account and orders"><User className="w-5 h-5" /></Link>
          <button onClick={() => setMenu(!menu)} className="lg:hidden px-4 border-l-2 border-black" aria-label="Menu" aria-expanded={menu}>{menu ? <X className="w-5 h-5" /> : <MenuIcon className="w-5 h-5" />}</button>
          <button onClick={() => setCartOpen(true)} className="flex items-center gap-3 px-5 border-l-2 border-black bg-black text-white hover:bg-[var(--accent)] label" aria-label={`Open cart, ${count} pieces`}>
            <ShoppingBag className="w-4 h-4" /> <span className="hidden sm:inline">Cart</span> <span className="bg-[var(--accent)] px-1.5 tabular-nums">{count}</span>
          </button>
        </div>
      </header>
      {menu && (
        <nav className="lg:hidden sticky top-16 z-30 bg-concrete border-beam-b grid" aria-label={`${name} menu`}>
          {nav.map((n) => <Link key={n.label} to={n.to} className="px-5 py-4 border-b-2 border-black label text-xs">{n.label}</Link>)}
          <Link to={`${base}/account`} className="px-5 py-4 label text-xs">My account</Link>
        </nav>
      )}

      <main className="flex-1">{children}</main>

      {/* The store's own footer. */}
      <footer className="bg-black text-white">
        <div className="px-4 lg:px-6 py-10 grid sm:grid-cols-[1.5fr_1fr_1fr] gap-8">
          <div className="grid gap-2 content-start">
            {logo && <img src={logo} alt="" className="h-12 w-12 object-contain bg-white p-1 mb-1" />}
            <p className="text-2xl font-extrabold uppercase tracking-tight">{name}</p>
            {(head.market || head.city) && <p className="font-tech text-[10px] uppercase opacity-60">{[head.market, head.city].filter(Boolean).join(', ')}</p>}
            {head.tagline && <p className="text-sm opacity-70 max-w-[40ch]">{head.tagline}</p>}
          </div>
          <FooterList title="Shop" links={nav.filter((n) => n.label !== 'Track order')} />
          <FooterList title="Help" links={[{ to: `${base}/track`, label: 'Track an order' }, { to: `${base}/account`, label: 'My account' }, { to: `${base}/wholesale`, label: 'Wholesale prices' }, { to: `${base}/policies`, label: 'Privacy & terms' }]} />
        </div>
        <div className="px-4 lg:px-6 py-4 border-t-2 border-white/20 flex flex-wrap items-center justify-between gap-3 font-tech text-[10px] uppercase">
          <span className="opacity-70">© {new Date().getFullYear()} {name} · Prices in naira · stock updates live</span>
          {head.plan !== 'pro' && (
            <a href="https://woriki.pages.dev/?ref=store" target="_blank" rel="noreferrer" className="flex items-center gap-2 opacity-70 hover:opacity-100">Store built with <Wordmark className="h-5 w-auto" /></a>
          )}
        </div>
      </footer>

      {cartOpen && <CartDrawer />}
      <StoreCookieNotice storeName={name} base={base} />
    </div>
  );
}

function FooterList({ title, links }: { title: string; links: { to: string; label: string }[] }) {
  return (
    <ul className="grid gap-2 content-start font-tech text-[11px] uppercase">
      <li className="opacity-50">{title}</li>
      {links.map((l) => <li key={l.label}><Link to={l.to} className="hover:text-[var(--accent)]">{l.label}</Link></li>)}
    </ul>
  );
}

export function Plain({ title, body }: { title: string; body: string }) {
  return (
    <div className="storefront min-h-screen grid place-items-center p-6 bg-white text-black">
      <div className="max-w-md text-center grid gap-3">
        <h1 className="text-2xl font-bold">{title}</h1>
        <p className="text-black/70">{body}</p>
      </div>
    </div>
  );
}

/** Quantity control used across the store. */
export function Qty({ value, max, onChange, size = 'md' }: { value: number; max: number; onChange: (q: number) => void; size?: 'sm' | 'md' }) {
  const h = size === 'sm' ? 'h-9' : 'h-11';
  return (
    <div className={`inline-flex items-stretch border-2 border-black bg-white ${h}`}>
      <button type="button" onClick={() => onChange(value - 1)} disabled={value <= 0} className="px-3 hover:bg-black hover:text-white disabled:opacity-30 disabled:hover:bg-transparent disabled:hover:text-current" aria-label="One fewer"><Minus className="w-3.5 h-3.5" /></button>
      <input value={value} inputMode="numeric" aria-label="Quantity" onChange={(e) => onChange(Number(e.target.value.replace(/\D/g, '')) || 0)}
        className="w-11 text-center font-tech font-bold text-sm border-x-2 border-black bg-white outline-none tabular-nums" />
      <button type="button" onClick={() => onChange(value + 1)} disabled={value >= max} className="px-3 hover:bg-black hover:text-white disabled:opacity-30 disabled:hover:bg-transparent disabled:hover:text-current" aria-label="One more"><Plus className="w-3.5 h-3.5" /></button>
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

  const field = 'w-full border-2 border-black px-3.5 py-3 font-tech text-sm outline-none focus:border-[var(--accent)] bg-white';
  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-black/50" role="dialog" aria-modal="true" aria-label="Your cart" onClick={() => setCartOpen(false)}>
      <div className="w-full max-w-md bg-concrete h-full overflow-y-auto border-l-2 border-black flex flex-col" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between p-5 border-beam-b">
          <h2 className="text-2xl font-extrabold uppercase tracking-tight">Your cart</h2>
          <button onClick={() => setCartOpen(false)} className="p-2 border-beam hover:bg-black hover:text-white" aria-label="Close cart"><X className="w-5 h-5" /></button>
        </div>
        {lines.length === 0 ? (
          <div className="p-6 grid gap-4 text-center">
            <p className="font-tech text-xs uppercase opacity-60">Nothing here yet. Tap Add on any item.</p>
            <button onClick={() => { setCartOpen(false); navigate(`${base}/`); }} className="justify-self-center bg-black text-white px-6 py-3 label text-[11px]">Continue shopping</button>
          </div>
        ) : (
          <>
            <ul className="divide-y-2 divide-black/10 px-5">
              {lines.map((l) => (
                <li key={l.v.variant_id} className="py-5 grid grid-cols-[72px_1fr] gap-4">
                  <span className="w-[72px] h-[72px] bg-white border-2 border-black grid place-items-center overflow-hidden" style={{ background: l.v.image_url ? undefined : l.v.swatch_hex ?? undefined }}>
                    {l.v.image_url && <img src={l.v.image_url} alt="" className="w-full h-full object-contain" />}
                  </span>
                  <div className="min-w-0 grid gap-2">
                    <div className="flex justify-between gap-3">
                      <div className="min-w-0">
                        <p className="font-bold uppercase text-sm leading-snug">{l.product.name}</p>
                        <p className="font-tech text-[10px] uppercase opacity-60">{l.v.label}{l.wholesale ? ' · wholesale price' : ''}</p>
                      </div>
                      <p className="label text-[11px] tabular-nums shrink-0">{naira(l.unit * l.q)}</p>
                    </div>
                    <div className="flex items-center gap-3">
                      <Qty size="sm" value={l.q} max={l.v.available} onChange={(q) => setQty(l.v.variant_id, q, l.v.available)} />
                      <button onClick={() => setQty(l.v.variant_id, 0, 0)} className="text-black/45 hover:text-black" aria-label={`Remove ${l.product.name}`}><Trash2 className="w-4 h-4" /></button>
                    </div>
                  </div>
                </li>
              ))}
            </ul>
            <CartExtras />
            <form onSubmit={pay} className="mt-auto p-5 border-beam-t grid gap-3 bg-white">
              <div className="flex justify-between items-baseline">
                <span className="label">Subtotal</span>
                <span className="text-3xl font-extrabold tracking-tightest tabular-nums">{naira(total)}</span>
              </div>
              <div className="grid grid-cols-2 border-2 border-black bg-white label text-[11px]" role="radiogroup" aria-label="How you get it">
                {(['delivery', 'pickup'] as const).map((m) => (
                  <button key={m} type="button" role="radio" aria-checked={method === m} disabled={m === 'pickup' && pickups.length === 0}
                    onClick={() => setMethod(m)} className={`py-2.5 ${method === m ? 'bg-black text-white' : ''} disabled:opacity-40`}>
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
              <button disabled={state.kind === 'sending'} className="bg-[var(--accent)] text-white py-4 font-bold uppercase hover:bg-black disabled:opacity-60">
                {state.kind === 'sending' ? 'Holding your items…' : `Checkout · ${naira(total)}`}
              </button>
              <p className="font-tech text-[10px] uppercase opacity-60 leading-relaxed">Your items are held for {head?.hold_minutes ?? 15} minutes while you pay by card or bank transfer. {method === 'delivery' ? 'The store confirms the delivery fee and courier with you.' : 'You get a message when it is ready to collect.'}</p>
              {state.kind === 'error' && <p role="alert" className="font-tech text-xs uppercase text-[var(--accent)]">{state.message}</p>}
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
    <div className="px-5 pb-6 grid gap-5">
      {nudges.map(({ p, v, missing }) => (
        <div key={p.id} className="bg-white border-2 border-black border-l-8 border-l-[var(--accent)] p-3 font-tech text-[11px] uppercase flex items-center justify-between gap-3">
          <span>Add <b>{missing} more</b> {p.name} (any colour) and pay <b>{naira(v.wholesale_price_kobo!)}</b> each.</span>
          <button onClick={() => setQty(v.variant_id, (cart[v.variant_id] ?? 0) + missing, v.available)} disabled={v.available < (cart[v.variant_id] ?? 0) + missing}
            className="shrink-0 bg-black text-white px-3 py-1.5 label text-[10px] hover:bg-[var(--accent)] disabled:opacity-40">Add {missing}</button>
        </div>
      ))}
      {extras.length > 0 && (
        <div className="grid gap-3">
          <p className="label text-[11px] font-bold">You may also like</p>
          <ul className="grid grid-cols-3 gap-3">
            {extras.map((p) => {
              const v = p.variants.find((x) => x.available > 0)!;
              return (
                <li key={p.id} className="grid gap-1.5 font-tech text-[10px] uppercase">
                  <span className="aspect-square bg-white border-2 border-black overflow-hidden" style={{ background: v.image_url ? undefined : v.swatch_hex ?? undefined }}>{v.image_url && <img src={v.image_url} alt="" className="w-full h-full object-contain p-1" />}</span>
                  <span className="line-clamp-1">{p.name}</span>
                  <button onClick={() => setQty(v.variant_id, (cart[v.variant_id] ?? 0) + 1, v.available)} className="border-2 border-black bg-white py-1 font-bold hover:bg-black hover:text-white">+ {naira(v.retail_price_kobo)}</button>
                </li>
              );
            })}
          </ul>
        </div>
      )}
      <ul className="grid gap-2 font-tech text-[10px] uppercase leading-relaxed opacity-80 border-t-2 border-black pt-4">
        <li><b className="text-black">Sold by {head?.name}</b>{head?.market || head?.city ? ` · ${[head?.market, head?.city].filter(Boolean).join(', ')}` : ''}</li>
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
    <div role="region" aria-label="Cookie notice" className="fixed z-[45] left-0 right-0 sm:left-5 sm:right-auto sm:max-w-sm bottom-0 sm:bottom-5 bg-black text-white sm:border-2 sm:border-black flex items-center gap-3 px-4 py-3 pb-[calc(12px+env(safe-area-inset-bottom,0px))] sm:pb-3">
      <p className="flex-1 font-tech text-[10px] uppercase leading-relaxed opacity-90">Only your cart and sign-in are stored. No ads, no tracking. <Link to={`${base}/policies`} className="underline">More</Link></p>
      <button onClick={ok} aria-label={`OK, close ${storeName} cookie notice`} className="shrink-0 bg-[var(--accent)] text-white px-4 py-2 label text-[11px]">OK</button>
    </div>
  );
}
