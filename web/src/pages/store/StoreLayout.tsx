import { useEffect, useState, type CSSProperties } from 'react';
import { Link, NavLink, Outlet, useLocation } from 'react-router-dom';
import { BadgeCheck, Menu as MenuIcon, ShieldCheck, ShoppingBag, User, X } from 'lucide-react';
import { Wordmark } from '../../components/Logo';
import { imageUrl, StoreProvider, useStore } from './context';
import CartDrawer from './Cart';
import { SECTION_COLS } from '../../lib/design';
import { SOCIALS } from '../../components/Socials';
import HeldBar from './Held';
import CartBar from './CartBar';
import { LANGS, LangProvider, useT, type Lang } from '../../lib/i18n';
import InstallApp from '../../components/InstallApp';

/**
 * A merchant's store as its own website. Every buyer page (home, product,
 * account, wholesale, tracking) sits inside this frame, so a buyer never
 * lands on a Woriki page while shopping. Woriki appears once, small, in
 * the footer.
 */
export default function StoreLayout({ slug, base, children, allowClosed = false }: { slug: string; base: string; children?: React.ReactNode; allowClosed?: boolean }) {
  // Woriki's app manifest opens the seller dashboard. On a store or tracking page,
  // Add to Home Screen should open this page instead, so the manifest is set aside here.
  useEffect(() => {
    const link = document.querySelector('link[rel="manifest"]');
    const parent = link?.parentNode;
    link?.remove();
    return () => { if (link && parent) parent.appendChild(link); };
  }, []);
  return (
    <StoreProvider slug={slug} base={base}>
      <LangProvider><Frame allowClosed={allowClosed}>{children ?? <Outlet />}</Frame></LangProvider>
    </StoreProvider>
  );
}

function Frame({ children, allowClosed }: { children: React.ReactNode; allowClosed: boolean }) {
  const { head, base, design, count, setCartOpen, cartOpen, wholesaler, rows, failed } = useStore();
  const { t } = useT();
  const [menu, setMenu] = useState(false);
  const location = useLocation();
  useEffect(() => { setMenu(false); }, [location.pathname]); // scrolling: components/HashScroll

  const name = head?.name ?? '';
  const logo = imageUrl(head?.logo_path ?? null);
  const nav = [
    { to: `${base}/`, label: 'Shop', end: true },
    { to: `${base}/#about`, label: 'About' },
    ...(head?.locations?.length ? [{ to: `${base}/#visit`, label: 'Visit us' }] : []),
    { to: `${base}/track`, label: 'Track order' },
    ...(!wholesaler ? [{ to: `${base}/wholesale`, label: 'Wholesale' }] : []),
  ];

  if (failed === 'not_found') return <Plain title={t('Store not found')} body={t('There is no store at this address. Check the link you were sent.')} />;
  if (failed) return <Plain title="Store unavailable" body={failed} />;
  if (!rows || !head) return <div className="storefront min-h-screen grid place-items-center text-sm text-black/60">Loading…</div>;
  // A tracking link still works after a store closes.
  // New stores open to buyers at 3 products; until then only the team sees them.
  // Not open to buyers: switched off by the seller, waiting for Woriki, unfinished, or on hold
  // (buyers are never told about holds or reviews). The team still sees the store.
  if ((head.closed || head.ready === false) && !head.is_member && !allowClosed) return <Closed />;
  if (rows.length === 0 && !allowClosed && !head.is_member) return <Plain title="This store is closed" body="There is nothing for sale here right now. Check the link you were sent." />;

  return (
    <div className="storefront min-h-screen flex flex-col bg-concrete text-rebar" style={{ '--accent': design.accent } as CSSProperties}>
      {head.is_member && <OwnerBar />}
      {design.announcement && <p className="bg-[var(--accent)] text-white text-center font-tech text-[11px] uppercase tracking-wider px-4 py-2">{design.announcement}</p>}

      {/* The store's own header, in beams: its logo or name, its menu, its cart. */}
      <header className="sticky top-0 z-40 bg-concrete border-beam-b flex items-stretch justify-between h-16">
        <Link to={`${base}/`} className="flex items-center gap-2 sm:gap-3 px-3 sm:px-4 lg:px-6 min-w-0 lg:border-r-2 border-black" aria-label={`${name} home`}>
          {logo && <img src={logo} alt="" className="h-8 w-8 sm:h-10 sm:w-10 object-contain bg-concrete border-2 border-black shrink-0" />}
          <span className="font-extrabold uppercase tracking-tight text-[13px] min-[360px]:text-[15px] sm:text-lg lg:text-xl leading-[1.05] line-clamp-2 min-w-0 [overflow-wrap:break-word]">{name}</span>
          {head?.verified && <span title={t('Verified seller')} className="shrink-0 text-[var(--accent)]"><ShieldCheck className="w-5 h-5" aria-hidden /><span className="sr-only">{t('Verified seller')}</span></span>}
        </Link>
        <nav aria-label={`${name} menu`} className="hidden lg:flex items-stretch mr-auto">
          {nav.map((n) => (
            <NavLink key={n.label} to={n.to} end={n.end}
              className={({ isActive }) => `px-5 flex items-center border-r-2 border-black label text-[11px] ${isActive && n.end ? 'bg-black text-white' : 'hover:bg-black hover:text-white'}`}>{t(n.label)}</NavLink>
          ))}
          {wholesaler && <span className="px-5 flex items-center gap-1.5 border-r-2 border-black label text-[11px] text-[var(--accent)]"><BadgeCheck className="w-4 h-4" /> {t('Wholesale prices on')}</span>}
        </nav>
        <div className="flex items-stretch">
          <LangSwitch className="hidden md:flex" />
          <Link to={`${base}/account`} className="hidden sm:flex px-4 items-center border-l-2 border-black hover:bg-black hover:text-white" aria-label="Your account and orders"><User className="w-5 h-5" /></Link>
          <button onClick={() => setMenu(!menu)} className="lg:hidden px-3 sm:px-4 border-l-2 border-black" aria-label="Menu" aria-expanded={menu}>{menu ? <X className="w-5 h-5" /> : <MenuIcon className="w-5 h-5" />}</button>
          <button onClick={() => setCartOpen(true)} className="flex items-center gap-2 sm:gap-3 px-3 sm:px-5 border-l-2 border-black bg-black text-white hover:bg-[var(--accent)] label" aria-label={`Open cart, ${count} pieces`}>
            <ShoppingBag className="w-4 h-4" /> <span className="hidden sm:inline">{t('Cart')}</span> <span className="bg-[var(--accent)] px-1.5 tabular-nums">{count}</span>
          </button>
        </div>
      </header>
      {menu && (
        <nav className="lg:hidden sticky top-16 z-30 bg-concrete border-beam-b grid" aria-label={`${name} menu`}>
          {nav.map((n) => <Link key={n.label} to={n.to} className="px-5 py-4 border-b-2 border-black label text-xs">{t(n.label)}</Link>)}
          <Link to={`${base}/account`} className="px-5 py-4 border-b-2 border-black label text-xs">{t('My account')}</Link>
          <LangSwitch className="flex md:hidden" />
        </nav>
      )}

      <HeldBar />
      <main className="flex-1">{children}</main>

      {/* The store's own footer. */}
      <footer className="bg-black text-white">
        {/* One cell per column, on the same lines as the product grid above. */}
        <div className={`grid grid-cols-2 ${SECTION_COLS[design.colsDesktop]}`}>
          <div className="col-span-2 md:col-span-1 px-4 lg:px-6 py-8 border-b-2 md:border-r-2 border-white/15 grid gap-2 content-start">
            {logo && <img src={logo} alt="" className="h-12 w-12 object-contain bg-concrete p-1 mb-1" />}
            <p className="text-2xl font-extrabold uppercase tracking-tight leading-tight [overflow-wrap:anywhere]">{name}</p>
            {(head.market || head.city) && <p className="font-tech text-[10px] uppercase opacity-60">{[head.market, head.city].filter(Boolean).join(', ')}</p>}
            {head.tagline && <p className="text-sm opacity-70 max-w-[40ch]">{head.tagline}</p>}
            {head.verified && <p className="font-tech text-[10px] uppercase flex items-center gap-1.5 mt-1"><ShieldCheck className="w-4 h-4 text-[var(--accent)]" /> {t('Verified seller · identity checked')}</p>}
          </div>
          <div className="px-4 lg:px-6 py-8 border-b-2 md:border-r-2 border-white/15 border-r-2"><FooterList title={t('Store')} links={nav.filter((n) => n.label !== 'Track order').map((n) => ({ ...n, label: t(n.label) }))} /></div>
          <div className="px-4 lg:px-6 py-8 border-b-2 md:border-r-2 border-white/15"><FooterList title={t('Help')} links={[{ to: `${base}/track`, label: t('Track an order') }, { to: `${base}/account`, label: t('My account') }, { to: `${base}/wholesale`, label: t('Wholesale prices') }, { to: `${base}/policies#shipping`, label: t('Shipping & delivery') }, { to: `${base}/policies#returns`, label: t('Returns & refunds') }, { to: `${base}/policies#privacy`, label: t('Privacy') }, { to: `/report?store=${head.slug}`, label: t('Report this store') }]} /></div>
          <div className="col-span-2 md:col-span-1 px-4 lg:px-6 py-8 border-b-2 md:border-r-2 border-white/15 grid gap-2 content-start font-tech text-[11px] uppercase">
            <p className="opacity-50">{t('Contact')}</p>
            {head.whatsapp_phone && <a href={`https://wa.me/${head.whatsapp_phone.replace(/\D/g, '').replace(/^0/, '234')}`} target="_blank" rel="noreferrer" className="hover:text-[var(--accent)]">WhatsApp</a>}
            {SOCIALS.filter((s) => head.socials?.[s.key]).map((s) => <a key={s.key} href={s.url(head.socials![s.key]!)} target="_blank" rel="noreferrer" className="hover:text-[var(--accent)]">{s.label}</a>)}
            {(head.locations ?? []).slice(0, 3).map((l) => <span key={l.name + l.area} className="opacity-70 normal-case font-sans text-xs">{l.name} · {l.area}</span>)}
          </div>
        </div>
        <div className="px-4 lg:px-6 py-4 flex flex-wrap items-center justify-between gap-3 font-tech text-[10px] uppercase">
          <span className="opacity-70">© {new Date().getFullYear()} {name} · {t('Prices in naira · stock updates live')}</span>
          <InstallApp label="Install this store as an app" help="https://woriki.app/docs#install-app" t={t} className="opacity-80 hover:opacity-100 underline underline-offset-2" />
          {head.plan !== 'pro' && (
            <a href="https://woriki.app/?ref=store" target="_blank" rel="noreferrer" className="flex items-center gap-2 opacity-70 hover:opacity-100">{t('Store built with')} <Wordmark className="h-5 w-auto" /></a>
          )}
        </div>
      </footer>

      <CartBar />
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

const CLOSED = {
  break: ['Taking a short break', '{store} is not taking orders right now. Check back soon.'],
  maintenance: ['Back soon', '{store} is making a few improvements. Check back soon.'],
  coming_soon: ['Coming soon', '{store} is opening here soon.'],
  restocking: ['Restocking', 'New stock is on the way at {store}. Check back soon.'],
  opening_soon: ['Opening soon', '{store} is getting its store ready. Check back soon.'],
  closing: ['This store has closed', '{store} is no longer taking orders on Woriki. Already ordered? You can still track your order.'],
} as const;

/** What buyers see while the store is off: its name, the seller's note, when it is back, and a way to reach it. */
function Closed() {
  const { head, base } = useStore();
  const { t } = useT();
  const why = head?.closed ?? 'opening_soon';
  const [title, body] = CLOSED[why];
  useEffect(() => { if (head) document.title = `${t(title)} · ${head.name}`; }, [head, title, t]);
  if (!head) return null;
  const logo = imageUrl(head.logo_path ?? null);
  const note = why !== 'break' ? head.mode_note : null;
  const back = why !== 'break' && head.mode_until ? new Date(`${head.mode_until}T12:00:00`).toLocaleDateString('en-NG', { weekday: 'long', day: 'numeric', month: 'long' }) : null;
  const wa = head.whatsapp_phone ? `https://wa.me/${head.whatsapp_phone.replace(/\D/g, '').replace(/^0/, '234')}` : null;
  return (
    <div className="storefront min-h-screen grid place-items-center p-5 bg-concrete text-black">
      <div className="w-full max-w-md border-beam bg-concrete shadow-[6px_6px_0_#000] grid">
        <div className="border-beam-b px-5 py-4 flex items-center gap-3 min-w-0">
          {logo && <img src={logo} alt="" className="h-8 w-8 sm:h-10 sm:w-10 object-contain border-2 border-black bg-concrete shrink-0" />}
          <span className="font-extrabold uppercase tracking-tight leading-tight [overflow-wrap:anywhere]">{head.name}</span>
        </div>
        <div className="p-6 grid gap-4">
          <h1 className="text-4xl font-extrabold uppercase tracking-tightest leading-[0.9]">{t(title)}</h1>
          <p className="opacity-80">{t(body, { store: head.name })}</p>
          {note && <p className="border-l-4 border-black pl-3 italic">“{note}”</p>}
          {back && <p className="font-tech text-xs uppercase">{t('Back on {date}', { date: back })}</p>}
          <div className="flex flex-wrap gap-2">
            {wa && <a href={wa} target="_blank" rel="noreferrer" className="bg-[#25D366] text-black px-5 py-3 font-bold uppercase text-sm">{t('Chat on WhatsApp')}</a>}
            <Link to={`${base}/track`} className="border-2 border-black px-5 py-3 font-bold uppercase text-sm hover:bg-black hover:text-white">{t('Track an order')}</Link>
          </div>
        </div>
      </div>
    </div>
  );
}

export function Plain({ title, body }: { title: string; body: string }) {
  useEffect(() => { document.title = title; }, [title]);
  return (
    <div className="storefront min-h-screen grid place-items-center p-6 bg-concrete text-black">
      <div className="max-w-md text-center grid gap-3">
        <h1 className="text-2xl font-bold">{title}</h1>
        <p className="text-black/70">{body}</p>
      </div>
    </div>
  );
}

/**
 * Only the store's own team sees this (signed in to the seller dashboard):
 * that they are looking as the owner, whether buyers can shop right now,
 * and the way back to the dashboard. Buyers never get it.
 */
function OwnerBar() {
  const { head, base } = useStore();
  if (!head) return null;
  // On a store's own domain the dashboard is on woriki.app.
  const app = (p: string) => (base ? p : `https://woriki.app${p}`);
  const SEES: Record<string, string> = { break: '“taking a short break”', maintenance: '“back soon”', coming_soon: '“coming soon”', restocking: '“restocking”', opening_soon: '“opening soon”' };
  const state = !head.closed ? { dot: 'bg-[#22C55E]', text: 'Live · buyers can shop' }
    : head.status === 'suspended' ? { dot: 'bg-[#FF3300]', text: `On hold by Woriki · buyers see ${SEES.break}` }
    : head.approval && head.approval !== 'approved' ? { dot: 'bg-[#F5B800]', text: `${head.approval === 'declined' ? 'Not approved yet' : 'Waiting for Woriki approval'} · buyers see “coming soon”` }
    : ['maintenance', 'coming_soon', 'restocking'].includes(head.closed) ? { dot: 'bg-[#F5B800]', text: `Switched off · buyers see ${SEES[head.closed]}` }
    : { dot: 'bg-[#F5B800]', text: 'Not live yet · finish your store to open it' };
  return (
    <div className="bg-black text-white px-4 lg:px-6 py-2.5 flex flex-wrap items-center gap-x-4 gap-y-2 font-tech text-[11px] uppercase" role="region" aria-label="Owner view">
      <span className="font-bold">Owner view</span>
      <span className="flex items-center gap-2 normal-case"><span className={`w-2.5 h-2.5 rounded-full ${state.dot}`} aria-hidden />{state.text}</span>
      <span className="opacity-60 normal-case hidden md:inline">Only your team sees this bar.</span>
      <span className="flex flex-wrap gap-2 ml-auto">
        <a href={app('/app/settings#status')} className="border border-white/40 px-3 py-1.5 hover:bg-white hover:text-black">{head.closed && ['maintenance', 'coming_soon', 'restocking'].includes(head.closed) && head.approval === 'approved' ? 'Go live' : 'Live switch'}</a>
        <a href={app('/app/products')} className="border border-white/40 px-3 py-1.5 hover:bg-white hover:text-black">Products</a>
        <a href={app('/app/design')} className="border border-white/40 px-3 py-1.5 hover:bg-white hover:text-black">Design</a>
        <a href={app('/app')} className="bg-[var(--accent)] px-3 py-1.5 hover:bg-white hover:text-black">Dashboard</a>
      </span>
    </div>
  );
}

/** Quantity control used across the store. */
const COOKIE_KEY = 'woriki-store-cookie-notice';
/** The store's own small notice: only the storage the shop needs (cart, sign-in). */
function StoreCookieNotice({ storeName, base }: { storeName: string; base: string }) {
  const [open, setOpen] = useState(() => { try { return localStorage.getItem(COOKIE_KEY) !== '1'; } catch { return true; } });
  const { t } = useT();
  if (!open) return null;
  const ok = () => { try { localStorage.setItem(COOKIE_KEY, '1'); } catch { /* hide for this visit */ } setOpen(false); };
  return (
    <div role="region" aria-label="Cookie notice" className="fixed z-[45] left-0 right-0 sm:left-5 sm:right-auto sm:max-w-sm bottom-0 sm:bottom-5 bg-black text-white sm:border-2 sm:border-black flex items-center gap-3 px-4 py-3 pb-[calc(12px+env(safe-area-inset-bottom,0px))] sm:pb-3">
      <p className="flex-1 font-tech text-[10px] uppercase leading-relaxed opacity-90">{t('Only your cart and sign-in are stored. No ads, no tracking.')} <Link to={`${base}/policies#privacy`} className="underline">{t('More')}</Link></p>
      <button onClick={ok} aria-label={`OK, close ${storeName} cookie notice`} className="shrink-0 bg-[var(--accent)] text-white px-4 py-2 label text-[11px]">{t('OK')}</button>
    </div>
  );
}

/** Pick the store's language: English, Yorùbá, Hausa or Igbo. Remembered on this device. */
function LangSwitch({ className = '' }: { className?: string }) {
  const { lang, setLang, t } = useT();
  return (
    <label className={`${className} items-center gap-2 px-4 border-l-2 border-black md:border-l-2 border-b-2 md:border-b-0 py-3 md:py-0 font-tech text-[11px] uppercase cursor-pointer`}>
      <span className="md:sr-only">{t('Language')}</span>
      <select value={lang} onChange={(e) => setLang(e.target.value as Lang)} aria-label={t('Language')}
        className="bg-transparent font-tech text-[11px] uppercase outline-none cursor-pointer ml-auto md:ml-0">
        {LANGS.map((l) => <option key={l.code} value={l.code}>{l.short} · {l.label}</option>)}
      </select>
    </label>
  );
}
