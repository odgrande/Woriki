import SiteExitPopup from './SiteExitPopup';
import { useEffect, useState } from 'react';
import { Link, NavLink } from 'react-router-dom';
import { ArrowRight, Menu, X } from 'lucide-react';
import { LogoA } from './Logo';
import SiteBanner from './SiteBanner';
import { AUTH_CHANGED, readBuyer, readSeller, type BuyerHint, type SellerHint } from '../lib/sellerHint';
import ThemeToggle from './ThemeToggle';
import { CHECKED, useSiteLang } from '../lib/siteLang';
import { SiteLangNote, SiteLangPicker } from './SiteLang';

// One header for every public Woriki page: few links, one clear action.
const nav = [
  { to: '/switch', label: 'Switch to Woriki' },
  { to: '/features', label: 'Features' },
  { to: '/about', label: 'About' },
];
export const START_URL = '/login?next=/app/start';

export default function SiteHeader({ fixed = false }: { fixed?: boolean }) {
  const [open, setOpen] = useState(false);
  const { t, preview } = useSiteLang();
  // A signed-in seller sees their store and the way back to the dashboard instead of "Sign in".
  const [me, setMe] = useState<SellerHint | null>(null);
  // A signed-in buyer (and no seller) sees My orders instead.
  const [shopper, setShopper] = useState<BuyerHint | null>(null);
  useEffect(() => {
    const read = () => { const s = readSeller(); setMe(s); setShopper(s ? null : readBuyer()); };
    read();
    window.addEventListener(AUTH_CHANGED, read);
    window.addEventListener('storage', read);
    return () => { window.removeEventListener(AUTH_CHANGED, read); window.removeEventListener('storage', read); };
  }, []);
  // Names only: an email address is never shown in the header.
  const who = me?.store || t('Your store');
  const buyerName = shopper ? (shopper.name || t('My account')) : '';
  return (
    <>
    {/* On the landing page the header floats; its banner sits under it in the page instead. */}
    {!fixed && <SiteBanner />}
    <header className={`${fixed ? 'fixed top-0 inset-x-0' : 'sticky top-0'} z-50 bg-concrete border-beam-b`}>
      <div className="flex items-stretch h-[68px] lg:h-[76px]">
        <Link to="/" className="flex items-center px-4 lg:px-6 border-beam-r" aria-label={t('Woriki home')}>
          <LogoA className="w-[92px] lg:w-[104px] text-[11px] lg:text-[12px]" />
        </Link>
        <nav aria-label={t('Main')} className="hidden lg:flex items-stretch label">
          {nav.map((n) => (
            <NavLink key={n.to} to={n.to}
              className={({ isActive }) => `flex items-center px-6 whitespace-nowrap border-r-2 border-black ${isActive ? 'bg-black text-white' : 'hover:bg-black hover:text-white'}`}>{t(n.label)}</NavLink>
          ))}
        </nav>
        {/* The visitor's time and Lagos market hours, where there is room. */}
        <div className="mr-auto" aria-hidden />
        <div className="flex items-stretch label ml-auto xl:ml-0">
          {me ? (
            // Same shape as "Sign in | Start free": the store, then one clear action.
            <Link to="/app" title={who} className="group hidden sm:flex items-stretch border-l-2 border-black">
              <span className="flex items-center gap-3 px-4 lg:px-5 bg-concrete group-hover:bg-paper min-w-0">
                <Avatar who={who} />
                <span className="grid lg:hidden xl:grid min-w-0 leading-tight text-left">
                  <span className="font-tech text-[9px] opacity-60">{t('Signed in')}</span>
                  <span className="font-bold truncate max-w-[110px] xl:max-w-[170px] 2xl:max-w-[220px]">{who}</span>
                </span>
              </span>
              <span className="flex items-center gap-3 px-6 lg:px-7 bg-signal text-white font-bold border-l-2 border-black group-hover:bg-black">
                {t('Dashboard')} <ArrowRight className="w-4 h-4" />
              </span>
            </Link>
          ) : (<>
          {shopper ? (
            <Link to="/me" title={buyerName} className="hidden sm:flex items-center gap-3 px-4 lg:px-5 border-l-2 border-black hover:bg-paper min-w-0">
              <Avatar who={buyerName} />
              <span className="grid min-w-0 leading-tight text-left">
                <span className="font-tech text-[9px] opacity-60">{t('My orders')}</span>
                <span className="font-bold truncate max-w-[110px] xl:max-w-[170px]">{buyerName}</span>
              </span>
            </Link>
          ) : <Link to="/login?next=/app" className="hidden sm:flex items-center px-6 border-l-2 border-black hover:bg-black hover:text-white">{t('Sign in')}</Link>}
          <Link to={START_URL} className="hidden sm:flex items-center gap-3 px-7 bg-signal text-white font-bold border-l-2 border-black hover:bg-black">
            {t('Start free')} <ArrowRight className="w-4 h-4" />
          </Link>
          </>)}
          {/* Phones: the seller's initial, straight to the dashboard. */}
          {shopper && <Link to="/me" aria-label={`${t('My orders')}: ${buyerName}`} className="sm:hidden px-4 grid place-items-center border-l-2 border-black hover:bg-paper"><Avatar who={buyerName} /></Link>}
          {me && <Link to="/app" aria-label={`${t('Dashboard')}: ${who}`} className="sm:hidden px-4 grid place-items-center border-l-2 border-black hover:bg-paper"><Avatar who={who} /></Link>}
          {/* Phones keep only the logo, the account and the menu; language and light/dark sit inside the menu. */}
          {(preview || CHECKED.length > 0) && <SiteLangPicker className="hidden sm:flex px-3 border-l-2 border-black" />}
          <ThemeToggle className="hidden sm:grid px-4 border-l-2 border-black" />
          <button className="lg:hidden px-5 border-l-2 border-black" onClick={() => setOpen(!open)}
            aria-expanded={open} aria-controls="site-nav" aria-label={open ? 'Close menu' : 'Open menu'}>
            {open ? <X className="w-6 h-6" /> : <Menu className="w-6 h-6" />}
          </button>
        </div>
      </div>
      {open && (
        <nav id="site-nav" aria-label={t('Main')} className="lg:hidden grid label border-t-2 border-black bg-concrete">
          {nav.map((n) => <Link key={n.to} to={n.to} onClick={() => setOpen(false)} className="px-5 py-4 border-b-2 border-black">{t(n.label)}</Link>)}
          <Link to="/track" onClick={() => setOpen(false)} className="px-5 py-4 border-b-2 border-black">{t('Track an order')}</Link>
          {me ? (
            <Link to="/app" onClick={() => setOpen(false)} className="grid grid-cols-[auto_1fr_auto] items-center gap-3 px-5 py-4 bg-signal text-white">
              <Avatar who={who} />
              <span className="grid min-w-0 leading-tight">
                <span className="font-bold truncate">{who}</span>
                <span className="font-tech text-[10px] opacity-80 normal-case truncate">{t('Signed in')}</span>
              </span>
              <span className="font-bold flex items-center gap-1">{t('Dashboard')} <ArrowRight className="w-4 h-4" /></span>
            </Link>
          ) : (<>
          {shopper ? (
            <Link to="/me" onClick={() => setOpen(false)} className="grid grid-cols-[auto_1fr_auto] items-center gap-3 px-5 py-4 border-b-2 border-black">
              <Avatar who={buyerName} />
              <span className="grid min-w-0 leading-tight"><span className="font-bold truncate">{buyerName}</span><span className="font-tech text-[10px] opacity-70 normal-case truncate">{t('Signed in')}</span></span>
              <span className="font-bold flex items-center gap-1">{t('My orders')} <ArrowRight className="w-4 h-4" /></span>
            </Link>
          ) : <Link to="/login?next=/app" onClick={() => setOpen(false)} className="px-5 py-4 border-b-2 border-black">{t('Sign in')}</Link>}
          <Link to={START_URL} onClick={() => setOpen(false)} className="px-5 py-4 bg-signal text-white font-bold">{t('Start free')}</Link>
          </>)}
          <div className="sm:hidden flex items-stretch justify-between border-t-2 border-black">
            {(preview || CHECKED.length > 0) ? <SiteLangPicker className="px-5 py-4" /> : <span />}
            <ThemeToggle className="px-5 py-4 border-l-2 border-black" />
          </div>
        </nav>
      )}
      {!fixed && <SiteLangNote />}
    </header>
    <SiteExitPopup />
    </>
  );
}

/** The store's first letter, with a green dot: signed in. */
function Avatar({ who }: { who: string }) {
  return (
    <span className="relative w-9 h-9 shrink-0 grid place-items-center bg-black text-white font-extrabold text-base" aria-hidden>
      {(who.trim()[0] ?? 'W').toUpperCase()}
      <span className="absolute -right-1 -bottom-1 w-3 h-3 bg-emerald-500 border-2 border-concrete" />
    </span>
  );
}
