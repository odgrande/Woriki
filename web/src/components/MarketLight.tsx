import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { LogoA } from './Logo';
import { clock, closedFor, DAYS, MARKET, marketOpen, storeState, type OpenHours } from '../lib/marketHours';

type Tr = (s: string, v?: Record<string, string | number>) => string;

/** Re-reads the clock every minute, so the lights change by themselves. */
export function useMinute() {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => { const id = window.setInterval(() => setNow(new Date()), 60_000); return () => window.clearInterval(id); }, []);
  return now;
}

const Dot = ({ open, size = 'w-3 h-3' }: { open: boolean; size?: string }) =>
  <span className={`inline-block shrink-0 rounded-full ${size} ${open ? 'light-open' : 'light-closed'}`} aria-hidden />;

/** The Market's own light: open Monday to Saturday 8am–6pm (Lagos), like the markets; buyers still order outside those hours. */
export function MarketLight({ t }: { t: Tr }) {
  const now = useMinute();
  const open = marketOpen(now);
  return (
    <div role="status" className="inline-flex flex-wrap items-center gap-x-3 gap-y-1 border-2 border-ink bg-paper px-4 py-3 max-w-full">
      <Dot open={open} size="w-3.5 h-3.5" />
      <b className="uppercase tracking-tight">{open ? t('Market is open') : closedFor(now) === 'sunday' ? t('Sunday market') : t('Night market')}</b>
      <span className="font-tech text-[11px] uppercase opacity-70">
        {open ? t('until {time} WAT', { time: clock(MARKET.to) }) : t('Stores still take orders. Sellers pack from 8:00am WAT.')}
      </span>
    </div>
  );
}

/** "Open now · until 6:00pm" or "Closed · opens tomorrow 8:00am", from the store's own hours. Nothing if it has none. */
export function OpenBadge({ hours, t, className = '' }: { hours: OpenHours | null | undefined; t: Tr; className?: string }) {
  const now = useMinute();
  const s = storeState(hours, now);
  if (!s) return null;
  const when = s.open ? t('until {time}', { time: s.until })
    : s.when === 'today' ? t('opens {time}', { time: s.opens })
    : s.when === 'tomorrow' ? t('opens tomorrow {time}', { time: s.opens })
    : t('opens {day} {time}', { day: t(DAYS[s.when]), time: s.opens });
  return (
    <span className={`inline-flex items-center gap-1.5 font-tech text-[10px] uppercase ${className}`}>
      <Dot open={s.open} size="w-2 h-2" />
      <b>{s.open ? t('Open now') : t('Closed')}</b> <span className="opacity-70">· {when}</span>
    </span>
  );
}

/** When Woriki pauses the Market (Control): a calm closed sign, never a dead end. */
export function MarketClosed({ t }: { t: Tr }) {
  return (
    <section className="min-h-[60vh] grid place-items-center px-4 py-16" aria-labelledby="market-closed">
      <div className="w-full max-w-xl border-2 border-ink bg-paper shadow-[8px_8px_0_#000] grid">
        <div className="bg-ink text-concrete px-6 py-8 grid justify-items-center gap-4 text-center">
          <LogoA className="w-44 text-[14px]" />
          <span className="inline-flex items-center gap-2 font-tech text-[11px] uppercase"><Dot open={false} /> {t('Market is closed')}</span>
        </div>
        <div className="px-6 py-8 grid gap-4 text-center">
          <h1 id="market-closed" className="text-3xl sm:text-4xl font-extrabold uppercase tracking-tightest leading-[0.95]">{t('Woriki Market is closed')}</h1>
          <p className="opacity-80">{t('We are tidying the stalls for a short while. Every store is still open: use the link a seller sent you, or track your order.')}</p>
          <dl className="grid grid-cols-2 gap-0.5 bg-ink border-2 border-ink text-left">
            <div className="bg-concrete p-3"><dt className="label text-[10px]">{t('Market hours')}</dt><dd className="font-bold">{clock(MARKET.from)} – {clock(MARKET.to)} WAT<span className="block font-tech text-[10px] uppercase font-normal opacity-70">{t('Monday to Saturday')}</span></dd></div>
            <div className="bg-concrete p-3"><dt className="label text-[10px]">{t('Back')}</dt><dd className="font-bold">{t('Check back soon')}</dd></div>
          </dl>
          <Link to="/track" className="justify-self-center label text-[11px] underline hover:text-signal">{t('Track an order')}</Link>
        </div>
      </div>
    </section>
  );
}
