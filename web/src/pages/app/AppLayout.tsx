import { useEffect, useState } from 'react';
import { Link, Navigate, NavLink, Outlet, useLocation } from 'react-router-dom';
import {
  ArrowLeft, Banknote, Boxes, ClipboardList, ExternalLink, LayoutGrid, LogOut, Menu as MenuIcon, MessageCircle, Moon, Package, Palette,
  Rocket, Settings, Sun, Users, X,
} from 'lucide-react';
import { Glyph } from '../../components/Logo';
import { signOut, useSession } from '../../lib/auth';
import { MerchantProvider, useMerchant } from '../../lib/merchant';
import { flush, readQueue } from '../../lib/offline';
import { useTheme } from '../../lib/theme';
import { appPath, isDemo, resetDemo } from '../../lib/demo';

type Item = { to: string; label: string; icon: typeof LayoutGrid; end?: boolean };
// Daily work first; store set-up below.
const daily: Item[] = [
  { to: '/app', label: 'Today', icon: LayoutGrid, end: true },
  { to: '/app/orders', label: 'Orders', icon: ClipboardList },
  { to: '/app/stock', label: 'Stock', icon: Boxes },
  { to: '/app/products', label: 'Products', icon: Package },
  { to: '/app/wholesalers', label: 'Wholesalers', icon: Users },
  { to: '/app/whatsapp', label: 'WhatsApp order', icon: MessageCircle },
];
const setup: Item[] = [
  { to: '/app/design', label: 'Store design', icon: Palette },
  { to: '/app/grow', label: 'Market & Pro', icon: Rocket },
  { to: '/app/payouts', label: 'Get paid', icon: Banknote },
  { to: '/app/settings', label: 'Settings', icon: Settings },
];
const tabs = daily.slice(0, 4); // phone bottom bar

export default function AppLayout() {
  const session = useSession();
  const location = useLocation();
  // The demo runs the real screens on sample data; no sign-in needed.
  if (isDemo()) {
    return (
      <MerchantProvider userId="owner-demo">
        <Shell email="demo" />
      </MerchantProvider>
    );
  }
  if (session === undefined) return <Splash text="Opening your store…" />;
  if (!session) return <Navigate to={`/login?next=${encodeURIComponent(location.pathname)}`} replace />;
  return (
    <MerchantProvider userId={session.user.id}>
      <Shell email={session.user.email ?? ''} />
    </MerchantProvider>
  );
}

function Shell({ email }: { email: string }) {
  const { merchants, current, choose } = useMerchant();
  const [theme, toggleTheme] = useTheme();
  const location = useLocation();
  const online = useOnline();
  const pending = usePending(current?.id);
  const [drawer, setDrawer] = useState(false);
  const demo = isDemo();

  useEffect(() => { setDrawer(false); }, [location.pathname]);
  useEffect(() => {
    if (!current) return;
    const go = () => { if (navigator.onLine) flush(current.id); };
    go();
    window.addEventListener('online', go);
    const id = window.setInterval(go, 20_000);
    return () => { window.removeEventListener('online', go); window.clearInterval(id); };
  }, [current]);

  if (merchants === undefined) return <Splash text="Loading your store…" theme={theme} />;
  if (merchants.length === 0 && location.pathname !== '/app/start' && !demo) return <Navigate to="/app/start" replace />;
  if (location.pathname === '/app/start') {
    return <div data-theme={theme} className="min-h-screen bg-concrete text-rebar"><Outlet /></div>;
  }

  const sync = !online
    ? { dot: 'bg-signal', text: pending ? `Offline · ${pending} saved on this phone` : 'Offline' }
    : pending ? { dot: 'bg-amber-400 animate-pulse', text: `Sending ${pending}…` } : { dot: 'bg-emerald-500', text: 'Up to date' };

  const navList = (items: Item[]) => items.map(({ to, label, icon: Icon, end }) => (
    <NavLink key={to} to={appPath(to)} end={end}
      className={({ isActive }) => `flex items-center gap-3 px-3 py-2 text-sm rounded-sm transition-colors ${isActive ? 'bg-ink text-concrete font-semibold' : 'opacity-75 hover:opacity-100 hover:bg-paper'}`}>
      <Icon className="w-4 h-4" /> {label}
    </NavLink>
  ));

  const sidebar = (
    <div className="flex flex-col h-full">
      <div className="p-4 flex items-center gap-3">
        <span className="w-9 h-9 bg-signal text-white grid place-items-center shrink-0"><Glyph className="w-6 h-auto" /></span>
        <div className="min-w-0">
          <p className="font-semibold leading-tight truncate">{current?.name ?? 'Woriki'}</p>
          <p className="text-[11px] opacity-60 flex items-center gap-1.5"><span className={`w-1.5 h-1.5 rounded-full ${sync.dot}`} aria-hidden />{sync.text}</p>
        </div>
      </div>
      {merchants.length > 1 && (
        <div className="px-4 pb-3">
          <select value={current?.id} onChange={(e) => choose(e.target.value)} aria-label="Store" className="field py-2 text-xs">
            {merchants.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
          </select>
        </div>
      )}
      <nav aria-label="Dashboard" className="px-2 grid gap-0.5">{navList(daily)}</nav>
      <p className="px-5 pt-5 pb-1.5 text-[11px] uppercase tracking-wider opacity-50">Your store</p>
      <nav aria-label="Store set-up" className="px-2 grid gap-0.5">{navList(setup)}</nav>
      <div className="mt-auto p-2 grid gap-0.5 text-sm border-t border-ink/10">
        {current && <a href={`/s/${current.slug}`} target="_blank" rel="noreferrer" className="flex items-center gap-3 px-3 py-2 opacity-75 hover:opacity-100 hover:bg-paper"><ExternalLink className="w-4 h-4" /> View store</a>}
        <button onClick={toggleTheme} className="flex items-center gap-3 px-3 py-2 opacity-75 hover:opacity-100 hover:bg-paper text-left">
          {theme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />} {theme === 'dark' ? 'Light mode' : 'Dark mode'}
        </button>
        {demo
          ? <a href="/" className="flex items-center gap-3 px-3 py-2 opacity-75 hover:opacity-100 hover:bg-paper"><LogOut className="w-4 h-4" /> Leave the demo</a>
          : <button onClick={() => signOut()} title={email} className="flex items-center gap-3 px-3 py-2 opacity-75 hover:opacity-100 hover:bg-paper text-left"><LogOut className="w-4 h-4" /> Sign out</button>}
      </div>
    </div>
  );

  return (
    <div data-theme={theme} className="min-h-screen bg-concrete text-rebar lg:grid lg:grid-cols-[232px_1fr]">
      <aside className="hidden lg:block sticky top-0 h-screen border-r border-ink/10 overflow-y-auto">{sidebar}</aside>

      {/* Phone: slim header, bottom tabs, everything else in a drawer. */}
      <header className="lg:hidden sticky top-0 z-30 bg-concrete/95 backdrop-blur border-b border-ink/10 flex items-center justify-between h-14 px-4">
        <span className="flex items-center gap-2.5 min-w-0">
          <span className="w-8 h-8 bg-signal text-white grid place-items-center shrink-0"><Glyph className="w-5 h-auto" /></span>
          <span className="min-w-0">
            <span className="block font-semibold text-sm truncate leading-tight">{current?.name}</span>
            <span className="text-[11px] opacity-60 flex items-center gap-1.5"><span className={`w-1.5 h-1.5 rounded-full ${sync.dot}`} aria-hidden />{sync.text}</span>
          </span>
        </span>
        <button onClick={() => setDrawer(true)} className="icon-btn" aria-label="Menu"><MenuIcon className="w-4 h-4" /></button>
      </header>
      {drawer && (
        <div className="lg:hidden fixed inset-0 z-50 bg-black/40" onClick={() => setDrawer(false)}>
          <div className="absolute right-0 top-0 h-full w-[280px] max-w-[85vw] bg-concrete overflow-y-auto" onClick={(e) => e.stopPropagation()}>
            <button onClick={() => setDrawer(false)} className="icon-btn absolute right-3 top-3" aria-label="Close menu"><X className="w-4 h-4" /></button>
            {sidebar}
          </div>
        </div>
      )}

      <main className="min-w-0 flex flex-col pb-16 lg:pb-0">
        {demo && (
          <div className="px-5 py-2 bg-signal text-white text-xs flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
            <span><b>Demo store.</b> <span className="hidden sm:inline">Try anything; changes</span><span className="sm:hidden">Changes</span> reset when you leave.</span>
            <span className="flex gap-4">
              <button onClick={() => { resetDemo(); window.location.reload(); }} className="underline">Start again</button>
              <a href="/login?next=/app" className="underline font-semibold">Open my own store</a>
            </span>
          </div>
        )}
        <div className="flex-1"><Outlet /></div>
      </main>

      <nav aria-label="Main" className="lg:hidden fixed bottom-0 inset-x-0 z-30 bg-concrete border-t border-ink/10 grid grid-cols-5 h-16">
        {tabs.map(({ to, label, icon: Icon, end }) => (
          <NavLink key={to} to={appPath(to)} end={end}
            className={({ isActive }) => `flex flex-col items-center justify-center gap-1 text-[11px] ${isActive ? 'font-semibold text-signal' : 'opacity-70'}`}>
            <Icon className="w-5 h-5" /> {label}
          </NavLink>
        ))}
        <button onClick={() => setDrawer(true)} className="flex flex-col items-center justify-center gap-1 text-[11px] opacity-70"><MenuIcon className="w-5 h-5" /> More</button>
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
      <p className="text-sm opacity-60">{text}</p>
    </div>
  );
}

/** Page heading used by every dashboard screen: a title, an optional short line, actions on the right. */
export function PageHead({ title, sub, back, children }: { title: string; sub?: string; back?: string; children?: React.ReactNode }) {
  return (
    <div className="px-5 lg:px-8 pt-6 pb-4 flex flex-wrap justify-between items-end gap-4">
      <div className="min-w-0">
        {back && <Link to={back} className="text-xs opacity-60 hover:opacity-100 inline-flex items-center gap-1 mb-1"><ArrowLeft className="w-3 h-3" /> Back</Link>}
        <h1 className="text-2xl font-bold tracking-tight">{title}</h1>
        {sub && <p className="text-sm opacity-60 mt-1 max-w-[60ch]">{sub}</p>}
      </div>
      {children}
    </div>
  );
}
