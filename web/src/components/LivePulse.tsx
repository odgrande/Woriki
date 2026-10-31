import { useEffect, useState } from 'react';
import MarketClock from './MarketClock';
import { useSiteLang } from '../lib/siteLang';

// Real numbers only. Below this many open stores the figure would say more
// about how new Woriki is than about Woriki, so the market clock shows instead.
export const PULSE_MIN_STORES = 10;
type Pulse = { stores_open: number; orders_today: number; at: number };
const KEY = 'woriki-pulse';

/** "43 stores open now · 128 orders paid today", live from the database; the market clock until it means something. */
export default function LivePulse({ className = '' }: { className?: string }) {
  const { t } = useSiteLang();
  const [p, setP] = useState<Pulse | null>(() => {
    try { const v = JSON.parse(sessionStorage.getItem(KEY) ?? 'null') as Pulse | null; return v && Date.now() - v.at < 300_000 ? v : null; } catch { return null; }
  });
  useEffect(() => {
    let alive = true;
    const load = async () => {
      const { supabase } = await import('../lib/supabase');
      const { data } = (await supabase?.rpc('woriki_pulse')) ?? { data: null };
      if (!alive || !data) return;
      const v = { ...(data as Omit<Pulse, 'at'>), at: Date.now() };
      setP(v);
      try { sessionStorage.setItem(KEY, JSON.stringify(v)); } catch { /* not remembered */ }
    };
    if (!p) load();
    const id = window.setInterval(() => { if (document.visibilityState === 'visible') load(); }, 300_000);
    return () => { alive = false; window.clearInterval(id); };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  if (!p || p.stores_open < PULSE_MIN_STORES) return <MarketClock className={className} />;
  const n = (x: number) => x.toLocaleString('en-NG');
  return (
    <p className={`font-tech text-[10px] uppercase tracking-widest flex flex-wrap items-center gap-x-3 gap-y-1 ${className}`}>
      <span className="w-2 h-2 shrink-0 bg-signal animate-pulse" aria-hidden />
      <span className="text-signal font-bold">{t('{n} stores open now', { n: n(p.stores_open) })}</span>
      {p.orders_today > 0 && <span>{t(p.orders_today === 1 ? '{n} order paid today' : '{n} orders paid today', { n: n(p.orders_today) })}</span>}
    </p>
  );
}
