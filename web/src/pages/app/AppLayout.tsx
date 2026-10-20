import { useEffect, useState } from 'react';
import { Navigate, NavLink, Outlet, useLocation } from 'react-router-dom';
import {
  Banknote, Boxes, ClipboardList, ExternalLink, LayoutGrid, LogOut, MessageCircle, Moon, Package, Palette, Rocket, Settings, Sun, Users, Wifi, WifiOff,
} from 'lucide-react';
import { LogoC } from '../../components/Logo';
import { signOut, useSession } from '../../lib/auth';
import { MerchantProvider, useMerchant } from '../../lib/merchant';
import { flush, readQueue } from '../../lib/offline';
import { useTheme } from '../../lib/theme';
import { appPath, isDemo, resetDemo } from '../../lib/demo';

const nav = [
  { to: '/app', label: 'Today', icon: LayoutGrid, end: true },
  { to: '/app/stock', label: 'Stock', icon: Boxes },
  { to: '/app/orders', label: 'Orders', icon: ClipboardList },
  { to: '/app/products', label: 'Products', icon: Package },
  { to: '/app/wholesalers', label: 'Wholesalers', icon: Users },
  { to: '/app/whatsapp', label: 'WhatsApp order', icon: MessageCircle },
  { to: '/app/design', label: 'Store design', icon: Palette },
  { to: '/app/grow', label: 'Market & Pro', icon: Rocket },
  { to: '/app/payouts', label: 'Get paid', icon: Banknote },
  { to: '/app/settings', label: 'Settings', icon: Settings },
];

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

  useEffect(() => {
    if (!current) return;
    const go = () => { if (navigator.onLine) flush(current.id); };
    go();
    window.addEventListener('online', go);
    const id = window.setInterval(go, 20_000);
    return () => { window.removeEventListener('online', go); window.clearInterval(id); };
  }, [current]);

  if (merchants === undefined) return <Splash text="Loading your stores…" theme={theme} />;
  if (merchants.length === 0 && location.pathname !== '/app/start' && !isDemo()) return <Navigate to="/app/start" replace />;
  if (location.pathname === '/app/start') {
    return <div data-theme={theme} className="min-h-screen bg-concrete text-rebar"><Outlet /></div>;
  }

  return (
    <div data-theme={theme} className="min-h-screen lg:grid lg:grid-cols-[248px_1fr] bg-concrete text-rebar">
      <aside className="border-beam-b lg:border-b-0 lg:border-beam-r bg-concrete lg:sticky lg:top-0 lg:h-screen flex flex-col">
        <div className="p-4 border-beam-b flex items-center justify-between gap-3">
          <LogoC merchant={current?.name} />
          <button onClick={toggleTheme} aria-label={`Switch to ${theme === 'dark' ? 'light' : 'dark'} mode`} className="lg:hidden p-2 border-beam">
            {theme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
          </button>
        </div>
        {merchants.length > 1 && (
          <label className="px-4 py-3 border-beam-b grid gap-1">
            <span className="label text-[10px]">Store</span>
            <select value={current?.id} onChange={(e) => choose(e.target.value)} className="border-beam bg-paper px-2 py-2 font-tech text-xs">
              {merchants.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
            </select>
          </label>
        )}
        <nav aria-label="Dashboard" className="flex lg:flex-col overflow-x-auto label lg:flex-1">
          {nav.map(({ to, label, icon: Icon, end }) => (
            <NavLink key={to} to={appPath(to)} end={end}
              className={({ isActive }) => `flex items-center gap-3 px-5 py-4 border-r-2 lg:border-r-0 lg:border-b-2 border-ink whitespace-nowrap ${isActive ? 'bg-ink text-concrete' : 'hover:bg-paper'}`}>
              <Icon className="w-4 h-4" /> {label}
            </NavLink>
          ))}
        </nav>
        <div className="hidden lg:grid border-t-2 border-ink label">
          {current && (
            <a href={`/s/${current.slug}`} target="_blank" rel="noreferrer" className="flex items-center gap-3 px-5 py-4 border-b-2 border-ink hover:bg-paper">
              <ExternalLink className="w-4 h-4" /> View my store
            </a>
          )}
          <button onClick={toggleTheme} className="flex items-center gap-3 px-5 py-4 border-b-2 border-ink hover:bg-paper text-left">
            {theme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />} {theme === 'dark' ? 'Light' : 'Dark'} mode
          </button>
          {isDemo()
            ? <a href="/" className="flex items-center gap-3 px-5 py-4 hover:bg-paper"><LogOut className="w-4 h-4" /> Leave the demo</a>
            : <button onClick={() => signOut()} className="flex items-center gap-3 px-5 py-4 hover:bg-paper text-left" title={email}>
                <LogOut className="w-4 h-4" /> Sign out
              </button>}
        </div>
      </aside>

      <main className="min-w-0 flex flex-col">
        {isDemo() && (
          <div className="px-5 py-2.5 bg-signal text-white flex flex-wrap items-center justify-between gap-2 font-tech text-[11px] uppercase">
            <span>Demo · sample store · try anything: changes stay in this tab and reset when you leave</span>
            <span className="flex gap-4">
              <button onClick={() => { resetDemo(); window.location.reload(); }} className="underline">Start again</button>
              <a href="/login?next=/app" className="underline">Open my own store</a>
            </span>
          </div>
        )}
        <div className={`px-5 py-2 label text-[10px] flex flex-wrap justify-between gap-2 ${online ? 'bg-ink text-concrete' : 'bg-signal text-white'}`}>
          <span className="flex items-center gap-2">
            {online ? <Wifi className="w-3 h-3" /> : <WifiOff className="w-3 h-3" />}
            {online ? (pending ? `Sending ${pending} change${pending > 1 ? 's' : ''}…` : 'Online · stock is up to date') : `Offline · ${pending} change${pending === 1 ? '' : 's'} saved on this phone`}
          </span>
          {current && <span className="truncate">woriki.pages.dev/s/{current.slug}</span>}
        </div>
        <div className="flex-1"><Outlet /></div>
        <div className="lg:hidden grid grid-cols-2 border-t-2 border-ink label text-[10px]">
          {current && <a href={`/s/${current.slug}`} className="px-4 py-4 border-r-2 border-ink flex items-center gap-2"><ExternalLink className="w-4 h-4" /> My store</a>}
          {isDemo()
            ? <a href="/" className="px-4 py-4 flex items-center gap-2"><LogOut className="w-4 h-4" /> Leave demo</a>
            : <button onClick={() => signOut()} className="px-4 py-4 flex items-center gap-2"><LogOut className="w-4 h-4" /> Sign out</button>}
        </div>
      </main>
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

/** Page heading used by every dashboard screen. */
export function PageHead({ title, sub, children }: { title: string; sub?: string; children?: React.ReactNode }) {
  return (
    <div className="p-5 border-beam-b flex flex-wrap justify-between items-end gap-4">
      <div>
        <h1 className="text-3xl font-extrabold uppercase tracking-tight">{title}</h1>
        {sub && <p className="text-sm opacity-70 mt-1 max-w-[60ch]">{sub}</p>}
      </div>
      {children}
    </div>
  );
}
