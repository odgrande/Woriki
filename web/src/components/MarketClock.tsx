import { useEffect, useState } from 'react';
import { LAGOS, marketStatus } from '../lib/market';
import { useSiteLang } from '../lib/siteLang';

// Shows the visitor's own time (from their device's time zone, no location
// permission needed) next to Lagos market time, and counts down to the next
// opening or closing. Hours are typical for Lagos wholesale markets.
const fmt = (m: number) => {
  const d = Math.floor(m / 1440), h = Math.floor((m % 1440) / 60), mm = m % 60;
  return d > 0 ? `${d}d ${h}h` : h > 0 ? `${h}h ${mm}m` : `${mm}m`;
};

export default function MarketClock({ className = '' }: { className?: string }) {
  const [now, setNow] = useState(() => new Date());
  const { t } = useSiteLang();
  useEffect(() => {
    const id = window.setInterval(() => setNow(new Date()), 30_000);
    return () => window.clearInterval(id);
  }, []);

  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const sameZone = new Intl.DateTimeFormat('en-GB', { timeZone: zone, hour: '2-digit', minute: '2-digit' }).format(now)
    === new Intl.DateTimeFormat('en-GB', { timeZone: LAGOS, hour: '2-digit', minute: '2-digit' }).format(now);
  const city = zone.split('/').pop()?.replace(/_/g, ' ') ?? 'You';
  const yours = now.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });
  const lagos = now.toLocaleTimeString('en-NG', { timeZone: LAGOS, hour: '2-digit', minute: '2-digit' });
  const s = marketStatus(now);

  return (
    <p className={`font-tech text-[10px] uppercase tracking-widest flex flex-wrap items-center gap-x-3 gap-y-1 ${className}`} aria-live="off">
      <span className={`w-2 h-2 shrink-0 ${s.open ? 'bg-signal animate-pulse' : 'bg-current opacity-40'}`} aria-hidden />
      {!sameZone && <span>{city} {yours}</span>}
      <span>{t('Lagos {time}', { time: lagos })}</span>
      <span className={s.open ? 'font-tech text-signal font-bold' : 'opacity-70'}>
        {s.open ? t('Markets open · close in {time}', { time: fmt(s.minutes) }) : t('Markets closed · open in {time}', { time: fmt(s.minutes) })}
      </span>
    </p>
  );
}
