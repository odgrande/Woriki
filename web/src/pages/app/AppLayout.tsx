import IdleSignOut from '../../components/IdleSignOut';
import { useEffect, useState } from 'react';
import { Link, Navigate, NavLink, Outlet, useLocation } from 'react-router-dom';
import { ArrowRightLeft, Compass,
  ArrowLeft, Banknote, Boxes, Layers, ShieldAlert, ClipboardList, ExternalLink, LayoutGrid, LogOut, Menu as MenuIcon, MessageCircle, Moon, Package, Palette,
  Rocket, Settings, Sun, Users, X, MessagesSquare, FileText, Image as ImageIcon } from 'lucide-react';
import { LogoC } from '../../components/Logo';
import { signOut, useSession } from '../../lib/auth';
import { can, MerchantProvider, useMerchant } from '../../lib/merchant';
import type { StaffPerm } from '../../lib/plan';
import { flush, readQueue } from '../../lib/offline';
import { useTheme } from '../../lib/theme';
import Tour, { tourDone } from './Tour';
import { supabase } from '../../lib/supabase';
import { actAsStore } from '../../lib/admin';
import Announcements from '../../components/Announcements';
import { GoingLiveStrip } from './GoingLive';
import { ClosingBanner } from './DeleteStore';
import SiteBanner from '../../components/SiteBanner';
import { TestModeBanner } from '../../components/TestMode';
import { EmailLink } from '../../components/SiteFooter';
import { AuthenticatorGate } from '../../components/Authenticator';
import { recordSignIn, useStrength } from '../../lib/security';
import { resyncSellerAlerts } from '../../lib/push';
import InstallApp from '../../components/InstallApp';

type Restrictions = { user: { status: string; reason: string | null; until: string | null } | null; stores: { id: string; name: string; status: string; reason: string | null }[] };

type Item = { to: string; label: string; icon: typeof LayoutGrid; end?: boolean; perm?: StaffPerm };
// Daily work first; store set-up below.
const daily: Item[] = [
  { to: '/app', label: 'Today', icon: LayoutGrid, end: true },
  { to: '/app/orders', label: 'Orders', icon: ClipboardList, perm: 'orders' },
  { to: '/app/messages', label: 'Messages', icon: MessagesSquare, perm: 'buyers' },
  { to: '/app/stock', label: 'Stock', icon: Boxes, perm: 'stock' },
  { to: '/app/products', label: 'Products', icon: Package, perm: 'products' },
  { to: '/app/bundles', label: 'Bundles', icon: Layers, perm: 'products' },
  { to: '/app/wholesalers', label: 'Wholesalers', icon: Users, perm: 'buyers' },
  { to: '/app/whatsapp', label: 'WhatsApp order', icon: MessageCircle, perm: 'orders' },
  { to: '/app/invoices', label: 'Invoices', icon: FileText, perm: 'invoices' },
  { to: '/app/price-list', label: 'Price list', icon: ImageIcon, perm: 'products' },
];
const setup: Item[] = [
  { to: '/app/switch', label: 'Switch & import', icon: ArrowRightLeft, perm: 'products' },
  { to: '/app/design', label: 'Store design', icon: Palette },
  { to: '/app/grow', label: 'Market & Pro', icon: Rocket },
  { to: '/app/payouts', label: 'Verify & get paid', icon: Banknote },
  { to: '/app/settings', label: 'Settings', icon: Settings },
];
// Phone bottom bar: the four used most.
const tabs = daily.filter((i) => ['/app', '/app/orders', '/app/stock', '/app/products'].includes(i.to));

export default function AppLayout() {
  const session = useSession();
  const location = useLocation();
  if (session === undefined) return <Splash text="Opening your store…" />;
  if (!session) return <Navigate to={`/login?next=${encodeURIComponent(location.pathname + location.search + location.hash)}`} replace />;
  return <Strong sessionKey={sessionKey(session.access_token)} userId={session.user.id} />;
}

// The session's own id (in the token), so each sign-in is recorded once.
const sessionKey = (token: string): string => {
  try { return JSON.parse(atob(token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/'))).session_id ?? token.slice(-16); } catch { return token.slice(-16); }
};

/**
 * "Protect your store": the authenticator reminder for owners who skipped it. Put off for 3 days
 * with Later; it is needed anyway before money moves.
 */
function ProtectReminder() {
  const KEY = 'woriki-protect-later';
  const [hidden, setHidden] = useState(() => { try { return Number(localStorage.getItem(KEY) ?? 0) > Date.now(); } catch { return false; } });
  if (hidden) return null;
  return (
    <div role="note" className="px-5 py-3 bg-paper border-b-2 border-ink flex flex-wrap items-center gap-x-4 gap-y-2 text-sm">
      <p className="flex-1 min-w-[240px]"><b>Protect your store (2 minutes).</b> <span className="opacity-80">Set up the authenticator app before money moves: getting paid, your bank account, withdrawals, Payment received and staff all need it.</span></p>
      <Link to="/app/settings#security" className="bg-ink text-concrete px-4 py-2 label text-[10px] hover:bg-signal">Set it up</Link>
      <button type="button" onClick={() => { try { localStorage.setItem(KEY, String(Date.now() + 3 * 86400_000)); } catch { /* fine */ } setHidden(true); }} className="label text-[10px] underline opacity-70 hover:opacity-100">Later</button>
    </div>
  );
}

/** Records the sign-in (sellers are alerted about new ones), then asks for the authenticator code if they set one up. */
function Strong({ sessionKey: key, userId }: { sessionKey: string; userId: string }) {
  const { s, refresh } = useStrength();
  useEffect(() => { recordSignIn(key); }, [key]);
  // This phone's order alerts, if turned on here: registered again on every visit (never silently off).
  useEffect(() => { if (supabase) resyncSellerAlerts(supabase, userId).catch(() => undefined); }, [userId]);
  // No authenticator yet: the store works; it is asked for at the first money moment (payments,
  // bank account, withdrawals, Payment received, staff), and a reminder sits on every page.
  if (!s) return <Splash text="Opening your store…" />;
  if (s.hasAuthenticator && s.level !== 'aal2') {
    // Never open the dashboard past an authenticator that could not be read: try again instead.
    if (!s.factorId) return <Splash text="Checking your authenticator… If this stays, reload the page." />;
    return <AuthenticatorGate factorId={s.factorId} onDone={refresh} />;
  }
  return (
    <MerchantProvider userId={userId}>
      <Shell />
    </MerchantProvider>
  );
}

function Shell() {
  const { merchants, current, choose } = useMerchant();
  const { s: strong } = useStrength();
  const [theme, toggleTheme] = useTheme();
  const location = useLocation();
  const online = useOnline();
  const pending = usePending(current?.id);
  const [drawer, setDrawer] = useState(false);

  useEffect(() => { setDrawer(false); }, [location.pathname]);
  // Conversations with an unread buyer reply: the number on Messages.
  const [unread, setUnread] = useState(0);
  useEffect(() => {
    if (!current || !supabase) return;
    const load = () => supabase!.rpc('store_unread_messages', { p_merchant: current.id }).then(({ data }) => setUnread(Number(data ?? 0)));
    load();
    const id = window.setInterval(() => { if (document.visibilityState === 'visible') load(); }, 60_000);
    return () => window.clearInterval(id);
  }, [current, location.pathname]);
  // First visit to the dashboard: the tour opens by itself, once.
  const [tour, setTour] = useState(false);
  // What Woriki has put on hold for this account or its stores, with the reason.
  const [held, setHeld] = useState<Restrictions | null>(null);
  useEffect(() => { supabase?.rpc('my_restrictions').then(({ data }) => setHeld((data ?? null) as Restrictions | null)); }, [merchants]);
  useEffect(() => {
    if (!merchants || merchants.length === 0 || location.pathname === '/app/start' || tourDone() || current?.adminView) return;
    const newest = Math.max(...merchants.map((m) => Date.parse(m.created_at ?? '') || 0));
    if (Date.now() - newest < 14 * 864e5) setTour(true);
  }, [merchants, location.pathname]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!current) return;
    const go = () => { if (navigator.onLine) flush(current.id); };
    go();
    window.addEventListener('online', go);
    const id = window.setInterval(go, 20_000);
    return () => { window.removeEventListener('online', go); window.clearInterval(id); };
  }, [current]);

  if (merchants === undefined) return <Splash text="Loading your store…" theme={theme} />;
  if (held?.user && !current?.adminView) return <OnHold theme={theme} title="Your account is on hold" reason={held.user.reason} until={held.user.until} />;
  const closed = held?.stores.filter((x) => x.status === 'banned') ?? [];
  if (merchants.length === 0 && closed.length > 0) return <OnHold theme={theme} title={`${closed[0].name} has been closed by Woriki`} reason={closed[0].reason} />;
  if (merchants.length === 0 && location.pathname !== '/app/start') return <Navigate to="/app/start" replace />;
  if (location.pathname === '/app/start') {
    return <div data-theme={theme} className="min-h-screen bg-concrete text-rebar"><Outlet /></div>;
  }
  // An owner without an authenticator yet gets a reminder, not a wall (Woriki admins viewing a store are already checked).
  const remind = current?.role === 'owner' && !current.adminView && strong && !strong.hasAuthenticator;

  const sync = !online
    ? { dot: 'bg-signal', text: pending ? `Offline · ${pending} saved on this phone` : 'Offline · changes save on this phone' }
    : pending ? { dot: 'bg-amber-400 animate-pulse', text: `Sending ${pending} change${pending > 1 ? 's' : ''}…` } : { dot: 'bg-emerald-500', text: 'Online · stock is up to date' };

  // Staff see only the pages the owner lets them use.
  const allowed = (i: Item) => !i.perm || can(current, i.perm);
  const navList = (items: Item[]) => items.filter(allowed).map(({ to, label, icon: Icon, end }) => (
    <NavLink key={to} to={to} end={end} data-tour={to}
      className={({ isActive }) => `flex items-center gap-3 px-5 py-3.5 border-b-2 border-ink label text-[11px] ${isActive ? 'bg-ink text-concrete' : 'hover:bg-paper'}`}>
      <Icon className="w-4 h-4" /> {label}
      {to === '/app/messages' && unread > 0 && <span className="ml-auto bg-signal text-white min-w-6 h-6 px-1.5 grid place-items-center text-[10px] tabular-nums" aria-label={`${unread} unread`}>{unread}</span>}
    </NavLink>
  ));

  const page = [...daily, ...setup].filter((i) => i.perm && (location.pathname === i.to || location.pathname.startsWith(i.to + '/')))[0];
  const blocked = page && !allowed(page) ? (current?.plan === 'pro' || current?.enterprise ? 'perm' : 'plan') : null;

  const sidebar = (
    <div className="flex flex-col h-full">
      <div className="p-4 border-b-2 border-ink">
        <LogoC merchant={current?.name} />
      </div>
      {merchants.length > 1 && (
        <label className="px-4 py-3 border-b-2 border-ink grid gap-1">
          <span className="label text-[10px]">Store</span>
          <select value={current?.id} onChange={(e) => choose(e.target.value)} className="field py-2 text-xs">
            {merchants.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
          </select>
        </label>
      )}
      <nav aria-label="Dashboard">{navList(daily)}</nav>
      <p className="px-5 pt-5 pb-2 label text-[10px] opacity-50 border-b-2 border-ink">Your store</p>
      <nav aria-label="Store set-up">{navList(setup)}</nav>
      <div className="mt-auto border-t-2 border-ink label text-[11px]">
        {current && <a href={`/s/${current.slug}`} target="_blank" rel="noreferrer" className="flex items-center gap-3 px-5 py-3.5 border-b-2 border-ink hover:bg-paper"><ExternalLink className="w-4 h-4" /> View my store</a>}
        <button onClick={() => { setDrawer(false); setTour(true); }} className="w-full flex items-center gap-3 px-5 py-3.5 border-b-2 border-ink hover:bg-paper text-left"><Compass className="w-4 h-4" /> Take the tour</button>
        <button onClick={toggleTheme} className="w-full flex items-center gap-3 px-5 py-3.5 border-b-2 border-ink hover:bg-paper text-left">
          {theme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />} {theme === 'dark' ? 'Light mode' : 'Dark mode'}
        </button>
        <button onClick={() => signOut()} className="w-full flex items-center gap-3 px-5 py-3.5 hover:bg-paper text-left"><LogOut className="w-4 h-4" /> Sign out</button>
      </div>
    </div>
  );

  return (
    <div data-theme={theme} className="min-h-screen bg-concrete text-rebar lg:grid lg:grid-cols-[248px_1fr]">
      <IdleSignOut minutes={60} />
      <aside className="hidden lg:block sticky top-0 h-screen border-r-2 border-ink overflow-y-auto">{sidebar}</aside>

      {/* Phone: logo bar, bottom tabs, everything else in a drawer. */}
      <header className="lg:hidden sticky top-0 z-30 bg-concrete border-b-2 border-ink flex items-center justify-between gap-3 px-4 py-3">
        <LogoC merchant={current?.name} />
        <button onClick={() => setDrawer(true)} className="icon-btn" aria-label="Menu"><MenuIcon className="w-4 h-4" /></button>
      </header>
      {drawer && (
        <div className="lg:hidden fixed inset-0 z-50 bg-black/50" onClick={() => setDrawer(false)}>
          <div className="absolute right-0 top-0 h-full w-[280px] max-w-[85vw] bg-concrete border-l-2 border-ink overflow-y-auto" onClick={(e) => e.stopPropagation()}>
            <button onClick={() => setDrawer(false)} className="icon-btn absolute right-3 top-5 bg-concrete" aria-label="Close menu"><X className="w-4 h-4" /></button>
            {sidebar}
          </div>
        </div>
      )}

      <main className="min-w-0 flex flex-col pb-16 lg:pb-0">
        {/* Whether the shop phone is in sync, and the store's link. */}
        <div className={`px-5 py-2 label text-[10px] flex flex-wrap items-center justify-between gap-x-4 gap-y-1 ${online ? 'bg-ink text-concrete' : 'bg-signal text-white'}`}>
          <span className="flex items-center gap-2"><span className={`w-1.5 h-1.5 ${sync.dot}`} aria-hidden />{sync.text}</span>
          <InstallApp label="Install the app" help="/docs#install-app" className="underline underline-offset-2 hover:opacity-80" />
          {current && <span className="truncate opacity-80">woriki.app/s/{current.slug}</span>}
        </div>
        {remind && <ProtectReminder />}
        {current?.adminView && (
          <div className="px-5 py-2 label text-[10px] bg-signal text-white flex flex-wrap items-center justify-between gap-2">
            <span>Admin mode · working in {current.name} · every change is real</span>
            <button onClick={() => { actAsStore(null); window.location.assign(`/admin/stores?id=${current.id}`); }} className="underline">Back to Control</button>
          </div>
        )}
        <SiteBanner />
        <TestModeBanner />
        {(() => {
          const h = held?.stores.find((x) => x.id === current?.id && x.status === 'suspended');
          return h ? (
            <div role="alert" className="px-5 py-3 bg-amber-400 text-black text-sm border-b-2 border-ink">
              <b className="uppercase">Your store is suspended:</b> buyers cannot see it or order right now.{h.reason ? <> Reason: {h.reason}.</> : null} <EmailLink className="underline font-bold">Email Woriki</EmailLink> to sort it out.
            </div>
          ) : null;
        })()}
        <ClosingBanner />
        <FinishStore />
        <GoingLiveStrip />
        <VerifyOwner />
        {!current?.adminView && <Announcements />}
        <Tour open={tour} onClose={() => setTour(false)} />
        <div className="flex-1">{blocked ? <NotAllowed owner={blocked} /> : <Outlet />}</div>
      </main>

      <nav aria-label="Main" className="lg:hidden fixed bottom-0 inset-x-0 z-30 bg-concrete border-t-2 border-ink grid grid-cols-5 h-16">
        {tabs.filter(allowed).map(({ to, label, icon: Icon, end }) => (
          <NavLink key={to} to={to} end={end} data-tour={to}
            className={({ isActive }) => `flex flex-col items-center justify-center gap-1 font-tech text-[9px] uppercase ${isActive ? 'bg-ink text-concrete' : ''}`}>
            <Icon className="w-5 h-5" /> {label}
          </NavLink>
        ))}
        <button onClick={() => setDrawer(true)} className="flex flex-col items-center justify-center gap-1 font-tech text-[9px] uppercase"><MenuIcon className="w-5 h-5" /> More</button>
      </nav>
    </div>
  );
}

function useOnline() {
  const [online, setOnline] = useState(() => navigator.onLine);
  useEffect(() => {
    const on = () => setOnline(true), off = () => setOnline(false);
    window.addEventListener('online', on); window.addEventListener('offline', off);
    return () => { window.removeEventListener('online', on); window.removeEventListener('offline', off); };
  }, []);
  return online;
}

function usePending(merchantId: string | undefined) {
  const [n, setN] = useState(0);
  useEffect(() => {
    if (!merchantId) return;
    const read = () => setN(readQueue(merchantId).length);
    read();
    window.addEventListener('woriki-queue', read);
    return () => window.removeEventListener('woriki-queue', read);
  }, [merchantId]);
  return n;
}

export function Splash({ text, theme }: { text: string; theme?: string }) {
  return (
    <div data-theme={theme} className="min-h-screen grid place-items-center bg-concrete text-rebar">
      <p className="font-tech text-xs uppercase">{text}</p>
    </div>
  );
}

/** Page heading used by every dashboard screen: a title, an optional short line, actions on the right. */
/** The guide each dashboard page links to (woriki.app/docs#…). */
const GUIDE_FOR: Record<string, string> = {
  Today: 'open-store', Orders: 'order-steps', Messages: 'messages', Stock: 'stock', Products: 'add-products', 'Add product': 'add-products',
  'Edit product': 'add-products', Bundles: 'bundles', Wholesalers: 'wholesale', 'WhatsApp order': 'whatsapp-orders', 'Send it on WhatsApp': 'whatsapp-orders',
  Invoices: 'invoices', 'New invoice': 'invoices', 'Edit invoice': 'invoices', 'Price list': 'price-list', 'Switch to Woriki': 'switch',
  'Store design': 'store-design', 'Market & Pro': 'market', 'Verify & get paid': 'get-paid', 'Store settings': 'delivery',
};

export function PageHead({ title, sub, back, guide, children }: { title: string; sub?: string; back?: string; guide?: string; children?: React.ReactNode }) {
  useEffect(() => { document.title = `${title} · Woriki`; }, [title]);
  const docs = guide ?? GUIDE_FOR[title];
  return (
    <div className="p-5 lg:px-8 border-beam-b flex flex-wrap justify-between items-end gap-4">
      <div className="min-w-0">
        {back && <Link to={back} className="label text-[10px] opacity-60 hover:opacity-100 inline-flex items-center gap-1 mb-2"><ArrowLeft className="w-3 h-3" /> Back</Link>}
        <h1 className="text-3xl font-extrabold uppercase tracking-tight">{title}</h1>
        {sub && <p className="text-sm opacity-70 mt-1 max-w-[60ch]">{sub}</p>}
        {docs && <a href={`/docs#${docs}`} target="_blank" rel="noreferrer" className="label text-[10px] mt-2 inline-flex items-center gap-1 underline underline-offset-2 opacity-70 hover:opacity-100 hover:text-signal">How this works →</a>}
      </div>
      {children}
    </div>
  );
}

/**
 * A store sells online once it is finished: 3 products on sale, a WhatsApp
 * number and the town it sends from (the database checks the same three).
 * Until then, every dashboard page says what is left, with a link to each.
 */
function FinishStore() {
  const { current } = useMerchant();
  const location = useLocation();
  const [n, setN] = useState<number | null>(null);
  useEffect(() => {
    if (!current || !supabase) return;
    supabase.from('products').select('id', { count: 'exact', head: true }).eq('merchant_id', current.id).eq('is_active', true).is('archived_at', null)
      .then(({ count }) => setN(count ?? 0));
  }, [current, location.pathname]);
  if (n === null || !current) return null;
  const left = [
    n < 3 && { label: `Add ${3 - n} more product${3 - n === 1 ? '' : 's'} (${n} of 3)`, to: '/app/switch', cta: 'Add products fast' },
    !current.whatsapp_phone && { label: 'Add your WhatsApp number', to: '/app/settings', cta: 'Add number' },
    !current.city?.trim() && { label: 'Say which town you send from', to: '/app/settings', cta: 'Add town' },
  ].filter(Boolean) as { label: string; to: string; cta: string }[];
  if (!left.length) return null;
  return (
    <div className="border-beam-b bg-signal text-white px-5 lg:px-8 py-3 grid gap-2">
      <p className="font-extrabold uppercase">Finish your store to start selling · {left.length} {left.length === 1 ? 'step' : 'steps'} left</p>
      <p className="text-sm -mt-1 opacity-90">Buyers and Woriki Market see your store, and it takes payments, once these are done and Woriki has approved it (usually within a day).</p>
      <ul className="grid sm:flex sm:flex-wrap gap-2">
        {left.map((s) => (
          <li key={s.label} className="flex items-center justify-between gap-3 bg-black/15 px-3 py-2 sm:min-w-[240px]">
            <span className="text-sm font-semibold">{s.label}</span>
            <Link to={s.to} className="bg-black text-white px-3 h-8 grid place-items-center label text-[10px] shrink-0 hover:bg-white hover:text-black">{s.cta}</Link>
          </li>
        ))}
      </ul>
    </div>
  );
}

/**
 * Owners: until the identity check is passed, money cannot be withdrawn.
 * The check happens on the payment provider's secure page (see Payouts);
 * Woriki never sees or keeps the ID number.
 */
function VerifyOwner() {
  const { current } = useMerchant();
  const [ready, setReady] = useState<boolean | null>(null);
  useEffect(() => {
    if (!current || !supabase || current.role !== 'owner' || current.adminView) return;
    supabase.rpc('verification_status', { p_merchant: current.id }).then(({ data }) => setReady(Boolean((data as { verified: boolean } | null)?.verified)));
  }, [current]);
  if (ready !== false) return null;
  return (
    <div className="border-beam-b bg-ink text-concrete px-5 lg:px-8 py-3 flex flex-wrap items-center gap-x-4 gap-y-2">
      <span className="font-extrabold uppercase flex items-center gap-2"><ShieldAlert className="w-4 h-4 text-signal shrink-0" /> Get your store verified</span>
      <span className="text-sm flex-1 min-w-[220px] opacity-80">A quick ID check and your business bank account. Verified stores get a badge buyers trust and can list on Woriki Market. Buyers can pay you meanwhile.</span>
      <Link to="/app/payouts" className="bg-signal text-white px-4 h-9 grid place-items-center label text-[10px] hover:bg-white hover:text-black">Verify now</Link>
    </div>
  );
}

/** Shown instead of the dashboard when Woriki has put the account or store on hold. */
function OnHold({ theme, title, reason, until }: { theme: string; title: string; reason: string | null; until?: string | null }) {
  return (
    <div data-theme={theme} className="min-h-screen grid place-items-center bg-concrete text-rebar p-6">
      <div className="w-full max-w-md border-beam grid">
        <div className="px-5 py-3 label text-[11px] bg-signal text-white">On hold</div>
        <div className="p-6 grid gap-4">
          <h1 className="text-3xl font-extrabold uppercase tracking-tight leading-[0.95]">{title}</h1>
          {reason && <p className="opacity-90">Reason: {reason}</p>}
          {until && <p className="opacity-80">Until {new Date(until).toLocaleDateString('en-NG', { day: 'numeric', month: 'long', year: 'numeric' })}.</p>}
          <p className="opacity-80">If you think this is a mistake, write to us and we will look at it.</p>
          <div className="flex flex-wrap gap-2">
            <EmailLink className="btn btn-accent">Email Woriki</EmailLink>
            <button onClick={() => signOut()} className="btn">Sign out</button>
          </div>
        </div>
      </div>
    </div>
  );
}

/** A staff member opened a page the owner has not given them. */
function NotAllowed({ owner }: { owner: 'perm' | 'plan' }) {
  return (
    <div className="p-8 max-w-lg grid gap-3">
      <h1 className="text-2xl font-extrabold uppercase tracking-tight">Not on your list</h1>
      <p className="opacity-80">{owner === 'plan'
        ? 'This store is on Free, where only the owner can make changes. Staff can work again once the owner is on Pro.'
        : 'The store owner has not given you this part of the store. Ask them to tick it for you in Settings, under Team.'}</p>
    </div>
  );
}
