import { useState } from 'react';
import { Link, NavLink } from 'react-router-dom';
import { ArrowRight, Menu, X } from 'lucide-react';
import { LogoA } from './Logo';
import MarketClock from './MarketClock';
import SiteBanner from './SiteBanner';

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
          <Link to="/login?next=/app" className="hidden sm:flex items-center px-6 border-l-2 border-black hover:bg-black hover:text-white">Sign in</Link>
          <Link to={START_URL} className="hidden sm:flex items-center gap-3 px-7 bg-signal text-white font-bold border-l-2 border-black hover:bg-black">
            Start free <ArrowRight className="w-4 h-4" />
          </Link>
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
          <Link to="/login?next=/app" onClick={() => setOpen(false)} className="px-5 py-4 border-b-2 border-black">Sign in</Link>
          <Link to={START_URL} onClick={() => setOpen(false)} className="px-5 py-4 bg-signal text-white font-bold">Start free</Link>
        </nav>
      )}
    </header>
    </>
  );
}
