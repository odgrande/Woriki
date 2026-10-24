import { useEffect, useState } from 'react';
import { Link, NavLink } from 'react-router-dom';
import { ArrowRight, Menu, X } from 'lucide-react';
import { LogoA } from './Logo';
import MarketClock from './MarketClock';
import SiteBanner from './SiteBanner';
import { readSeller, type SellerHint } from '../lib/sellerHint';

// One header for every public Woriki page: few links, one clear action.
const nav = [
  { to: '/switch', label: 'Switch to Woriki' },
  { to: '/pricing', label: 'Pricing' },
  { to: '/market', label: 'Market' },
  { to: '/about', label: 'About' },
];
export const START_URL = '/login?next=/app/start';

export default function SiteHeader({ fixed = false }: { fixed?: boolean }) {
  const [open, setOpen] = useState(false);
  // A signed-in seller sees their store and the way back to the dashboard instead of "Sign in".
  const [me, setMe] = useState<SellerHint | null>(null);
  useEffect(() => { setMe(readSeller()); }, []);
  const who = me?.store ?? me?.email ?? '';
  return (
    <>
    {/* On the landing page the header floats; its banner sits under it in the page instead. */}
    {!fixed && <SiteBanner />}
    <header className={`${fixed ? 'fixed top-0 inset-x-0' : 'sticky top-0'} z-50 bg-concrete border-beam-b`}>
      <div className="flex items-stretch h-[68px] lg:h-[76px]">
        <Link to="/" className="flex items-center px-4 lg:px-6 border-beam-r" aria-label="Woriki home">
          <LogoA className="w-[92px] lg:w-[104px] text-[11px] lg:text-[12px]" />
        </Link>
        <nav aria-label="Main" className="hidden lg:flex items-stretch label">
          {nav.map((n) => (
            <NavLink key={n.to} to={n.to}
              className={({ isActive }) => `flex items-center px-6 border-r-2 border-black ${isActive ? 'bg-black text-white' : 'hover:bg-black hover:text-white'}`}>{n.label}</NavLink>
          ))}
        </nav>
        {/* The visitor's time and Lagos market hours, where there is room. */}
        <div className="hidden xl:flex items-center px-6 mr-auto min-w-0"><MarketClock /></div>
        <div className="flex items-stretch label ml-auto xl:ml-0">
          {me ? (
            <Link to="/app" title={`Signed in as ${me.email}`} className="hidden sm:flex items-center gap-3 px-5 lg:px-6 border-l-2 border-black bg-black text-white hover:bg-signal max-w-[340px]">
              <span className="w-8 h-8 shrink-0 grid place-items-center bg-signal text-white font-extrabold text-sm" aria-hidden>{who.slice(0, 1).toUpperCase()}</span>
              <span className="grid min-w-0 text-left leading-tight">
                <span className="font-tech text-[9px] opacity-70 normal-case">Signed in · {me.email}</span>
                <span className="font-bold truncate">{me.store ?? 'Your dashboard'}</span>
              </span>
              <span className="flex items-center gap-1 shrink-0">Dashboard <ArrowRight className="w-4 h-4" /></span>
            </Link>
          ) : (<>
          <Link to="/login?next=/app" className="hidden sm:flex items-center px-6 border-l-2 border-black hover:bg-black hover:text-white">Sign in</Link>
          <Link to={START_URL} className="hidden sm:flex items-center gap-3 px-7 bg-signal text-white font-bold border-l-2 border-black hover:bg-black">
            Start free <ArrowRight className="w-4 h-4" />
          </Link>
          </>)}
          {/* Phones: the seller's initial, straight to the dashboard. */}
          {me && <Link to="/app" aria-label={`Dashboard: signed in as ${me.email}`} className="sm:hidden px-4 grid place-items-center border-l-2 border-black bg-black"><span className="w-8 h-8 grid place-items-center bg-signal text-white font-extrabold text-sm">{who.slice(0, 1).toUpperCase()}</span></Link>}
          <button className="lg:hidden px-5 border-l-2 border-black" onClick={() => setOpen(!open)}
            aria-expanded={open} aria-controls="site-nav" aria-label={open ? 'Close menu' : 'Open menu'}>
            {open ? <X className="w-6 h-6" /> : <Menu className="w-6 h-6" />}
          </button>
        </div>
      </div>
      {open && (
        <nav id="site-nav" aria-label="Main" className="lg:hidden grid label border-t-2 border-black bg-concrete">
          {nav.map((n) => <Link key={n.to} to={n.to} onClick={() => setOpen(false)} className="px-5 py-4 border-b-2 border-black">{n.label}</Link>)}
          <Link to="/track" onClick={() => setOpen(false)} className="px-5 py-4 border-b-2 border-black">Track an order</Link>
          {me ? (
            <Link to="/app" onClick={() => setOpen(false)} className="px-5 py-4 bg-black text-white grid gap-0.5">
              <span className="font-tech text-[10px] opacity-70 normal-case break-all">Signed in · {me.email}</span>
              <span className="font-bold flex items-center gap-2">{me.store ? `${me.store} · ` : ''}Dashboard <ArrowRight className="w-4 h-4" /></span>
            </Link>
          ) : (<>
          <Link to="/login?next=/app" onClick={() => setOpen(false)} className="px-5 py-4 border-b-2 border-black">Sign in</Link>
          <Link to={START_URL} onClick={() => setOpen(false)} className="px-5 py-4 bg-signal text-white font-bold">Start free</Link>
          </>)}
        </nav>
      )}
    </header>
    </>
  );
}
