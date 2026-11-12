import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight } from 'lucide-react';
import { supabase } from '../lib/supabase';
import { useSecondsLeft } from './Countdown';
import { START_URL } from './SiteHeader';
import Shape from './Shape';
import { useSiteLang } from '../lib/siteLang';

export type LaunchOffer = { places: number; taken: number; left: number; percent: number; payments: number; starts: string; ends: string; state: 'soon' | 'open' | 'full' | 'ended' };

let cache: Promise<LaunchOffer | null> | null = null;
/** The Pro offer as the database counts it: real places left, real end. */
export function loadOffer(): Promise<LaunchOffer | null> {
  cache ??= supabase
    ? Promise.resolve(supabase.rpc('launch_offer_status')).then(({ data }) => (data ?? null) as LaunchOffer | null, () => null)
    : Promise.resolve(null);
  return cache;
}
// The offer written into the page when the site was built: the bar draws at once, and the
// live numbers replace it a moment later (an offer that ended since is never shown).
const built = (): LaunchOffer | null => {
  try {
    const o = JSON.parse(document.getElementById('woriki-offer')?.textContent || 'null') as LaunchOffer | null;
    return o && Date.parse(o.ends) > Date.now() ? o : null;
  } catch { return null; }
};
export function useOffer(): LaunchOffer | null {
  const [o, setO] = useState<LaunchOffer | null>(built);
  useEffect(() => { let live = true; loadOffer().then((v) => { if (live) setO(v); }); return () => { live = false; }; }, []);
  return o;
}

/** How many places are left, honestly: "Limited places" while plenty remain, the real number once only a few do. */
export const placesLeft = (o: Pick<LaunchOffer, 'left'>) => (o.left <= 5 ? `Only ${o.left} left` : 'Limited places');

const split = (s: number) => [Math.floor(s / 86400), Math.floor((s % 86400) / 3600), Math.floor((s % 3600) / 60), s % 60];

/** The countdown: the numbers alone in equal boxes, each unit's name underneath, so nothing is squeezed. */
export function Clock({ until, size = 'sm' }: { until: string; size?: 'xs' | 'sm' | 'lg' }) {
  const left = useSecondsLeft(until);
  const { t } = useSiteLang();
  const units = ['Days', 'Hours', 'Min', 'Sec'].map((u) => t(u));
  const box = size === 'lg' ? 'w-16 h-16 sm:w-20 sm:h-20 text-3xl sm:text-4xl' : size === 'xs' ? 'w-9 h-8 text-base' : 'w-11 h-10 text-xl';
  const label = size === 'lg' ? 'text-[10px] mt-1.5' : size === 'xs' ? 'text-[8px] mt-0.5' : 'text-[9px] mt-1';
  const parts = split(left);
  return (
    <div className={`flex items-start ${size === 'xs' ? 'gap-1' : 'gap-1.5'}`} role="timer" aria-label={`${parts[0]} days ${parts[1]} hours left`}>
      {parts.map((n, i) => (
        <div key={units[i]} className="flex flex-col items-center">
          <span className={`${box} bg-white text-black border-2 border-black grid place-items-center font-extrabold tabular-nums leading-none tracking-tight`}>{String(n).padStart(2, '0')}</span>
          <span className={`font-tech uppercase leading-none opacity-80 ${label}`}>{units[i]}</span>
        </div>
      ))}
    </div>
  );
}

/**
 * The Pro offer strip on public pages, shown only while the offer is open:
 * real places left from the database and the real end. No dates or words
 * about Woriki being new.
 */
export default function OfferBar({ className = '' }: { className?: string }) {
  const o = useOffer();
  const { t } = useSiteLang();
  if (!o || o.state !== 'open' || o.left <= 0) return null;
  return (
    <div role="region" aria-label={t('Pro offer')} className={`bg-signal text-white border-beam-b ${className}`}>
      <div className="max-w-6xl mx-auto px-3 sm:px-4 py-2 sm:py-2.5 grid gap-2 sm:flex sm:flex-wrap sm:items-center sm:justify-center sm:gap-x-4">
        <p className="flex items-center justify-between sm:justify-center gap-2 min-w-0">
          <span className="font-extrabold uppercase text-[12px] leading-tight sm:text-base tracking-tight flex items-center gap-2">
            <Shape name="star" className="w-4 h-4 sm:w-5 sm:h-5 shrink-0 text-white" />
            <span className="sm:hidden">{t('{p}% off Pro · {n} months', { p: o.percent, n: o.payments })}</span>
            <span className="hidden sm:inline">{t('Only {places} places · {p}% off Pro for {n} months', { places: o.places, p: o.percent, n: o.payments })}</span>
          </span>
          <span className="font-tech text-[9px] sm:text-[10px] bg-black px-1.5 py-0.5 whitespace-nowrap shrink-0">{o.left <= 5 ? t('Only {n} left', { n: o.left }) : t('Limited places')}</span>
        </p>
        <div className="flex items-center justify-between sm:justify-center gap-3">
          <span className="sm:hidden"><Clock until={o.ends} size="xs" /></span>
          <span className="hidden sm:block"><Clock until={o.ends} /></span>
          <Link to={START_URL} className="bg-black text-white px-3 sm:px-4 h-9 label text-[10px] sm:text-[11px] flex items-center gap-1.5 whitespace-nowrap hover:bg-white hover:text-black">{t('Start free')} <ArrowRight className="w-3.5 h-3.5" /></Link>
        </div>
      </div>
    </div>
  );
}
