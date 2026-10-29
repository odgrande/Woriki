import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight } from 'lucide-react';
import { supabase } from '../lib/supabase';
import { useSecondsLeft } from './Countdown';
import { START_URL } from './SiteHeader';

export type LaunchOffer = { places: number; taken: number; left: number; percent: number; payments: number; starts: string; ends: string; state: 'soon' | 'open' | 'full' | 'ended' };

let cache: Promise<LaunchOffer | null> | null = null;
/** The Pro offer as the database counts it: real places left, real end. */
export function loadOffer(): Promise<LaunchOffer | null> {
  cache ??= supabase
    ? Promise.resolve(supabase.rpc('launch_offer_status')).then(({ data }) => (data ?? null) as LaunchOffer | null, () => null)
    : Promise.resolve(null);
  return cache;
}
export function useOffer(): LaunchOffer | null {
  const [o, setO] = useState<LaunchOffer | null>(null);
  useEffect(() => { let live = true; loadOffer().then((v) => { if (live) setO(v); }); return () => { live = false; }; }, []);
  return o;
}

const split = (s: number) => [Math.floor(s / 86400), Math.floor((s % 86400) / 3600), Math.floor((s % 3600) / 60), s % 60];

/** The countdown: four boxes the same size, the number over its unit, so they line up anywhere. */
export function Clock({ until, size = 'sm' }: { until: string; size?: 'sm' | 'lg' }) {
  const left = useSecondsLeft(until);
  const units = ['Days', 'Hours', 'Min', 'Sec'];
  const box = size === 'lg' ? 'w-[4.25rem] sm:w-20 h-[4.25rem] sm:h-20' : 'w-11 h-11';
  const num = size === 'lg' ? 'text-3xl sm:text-4xl' : 'text-lg';
  return (
    <div className="flex items-center gap-1.5" role="timer" aria-label={`${split(left)[0]} days ${split(left)[1]} hours left`}>
      {split(left).map((n, i) => (
        <div key={units[i]} className={`${box} bg-white text-black border-2 border-black flex flex-col items-center justify-center leading-none`}>
          <span className={`${num} font-extrabold tabular-nums tracking-tight`}>{String(n).padStart(2, '0')}</span>
          <span className="font-tech text-[8px] sm:text-[9px] uppercase opacity-60 mt-1">{units[i]}</span>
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
  if (!o || o.state !== 'open' || o.left <= 0) return null;
  return (
    <div role="region" aria-label="Pro offer" className={`bg-signal text-white border-beam-b ${className}`}>
      <div className="max-w-6xl mx-auto px-4 py-2.5 flex flex-wrap items-center justify-center gap-x-4 gap-y-2">
        <p className="font-extrabold uppercase text-sm sm:text-base tracking-tight text-center">
          Only {o.places} places · {o.percent}% off Pro for {o.payments} months
          <span className="font-tech text-[10px] ml-2 bg-black px-1.5 py-0.5 align-middle">{o.left} of {o.places} left</span>
        </p>
        <Clock until={o.ends} />
        <Link to={START_URL} className="bg-black text-white px-4 h-9 label text-[11px] flex items-center gap-2 hover:bg-white hover:text-black">Start free <ArrowRight className="w-3.5 h-3.5" /></Link>
      </div>
    </div>
  );
}
