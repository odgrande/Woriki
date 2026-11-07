import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import PageShell from '../components/PageShell';
import { supabase } from '../lib/supabase';
import { useSiteLang } from '../lib/siteLang';

type Status = { checked_at: string | null; parts: { key: string; ok: boolean }[]; days: { day: string; ok: number }[] };

// Each part of Woriki in plain words. Which checks make up each part is decided in the database
// (health_parts); nothing technical is shown here.
const PARTS: Record<string, [string, string]> = {
  website: ['Website and stores', 'woriki.app, every store page and Woriki Market'],
  checkout: ['Checkout', 'Placing orders, and holding stock while buyers pay'],
  payments: ['Payments', 'Card and bank transfer payments, through Bachs'],
  delivery: ['Delivery and tracking', 'Courier prices, bookings and tracking updates'],
  notifications: ['Emails and phone alerts', 'Order emails, receipts and phone alerts'],
};
const ORDER = ['website', 'checkout', 'payments', 'delivery', 'notifications'];
const GREEN = 'bg-[#15803d] text-white', RED = 'bg-[#dc2626] text-white';

/** The last 30 days, oldest first; a day with no checks stays empty. */
function lastDays(days: Status['days']) {
  const byDay = new Map(days.map((d) => [d.day, d.ok]));
  return Array.from({ length: 30 }, (_, i) => {
    const d = new Date(Date.now() - (29 - i) * 86400_000);
    const key = d.toLocaleDateString('en-CA', { timeZone: 'Africa/Lagos' });   // YYYY-MM-DD
    return { key, ok: byDay.get(key) };
  });
}

/**
 * woriki.app/status: Woriki checks itself every 15 minutes. Green when every part works,
 * red with the part named when one does not, and the last 30 days as bars.
 */
export default function Status() {
  const { t } = useSiteLang();
  const [s, setS] = useState<Status | null>(null);
  const [failed, setFailed] = useState(false);
  const [, tick] = useState(0);
  useEffect(() => {
    const load = () => supabase?.rpc('system_status').then(({ data, error }) => {
      if (error || !data) { setFailed(true); return; }
      setFailed(false); setS(data as Status);
    });
    load();
    const a = window.setInterval(load, 60_000), b = window.setInterval(() => tick((n) => n + 1), 30_000);
    return () => { window.clearInterval(a); window.clearInterval(b); };
  }, []);

  const minutes = s?.checked_at ? Math.max(0, Math.round((Date.now() - new Date(s.checked_at).getTime()) / 60000)) : null;
  const late = minutes !== null && minutes > 45;
  const parts = [...(s?.parts ?? [])].sort((a, b) => ORDER.indexOf(a.key) - ORDER.indexOf(b.key));
  const down = parts.filter((p) => !p.ok);
  const allOk = parts.length > 0 && down.length === 0;
  const hours = minutes === null ? 0 : Math.round(minutes / 60);
  const when = minutes === null ? '' : minutes < 1 ? t('just now') : minutes === 1 ? t('1 minute ago') : minutes < 60 ? t('{n} minutes ago', { n: minutes })
    : hours === 1 ? t('1 hour ago') : t('{n} hours ago', { n: hours });

  return (
    <PageShell title="Woriki status." kicker="Status">
      <div className="grid gap-8">
        {/* The answer first: everything working, or what is not. */}
        <section role="status" aria-live="polite" className={`border-beam p-6 sm:p-8 grid gap-2 ${!s ? 'bg-slab' : allOk && !late ? GREEN : late ? 'bg-slab' : RED}`}>
          <p className="text-2xl sm:text-4xl font-extrabold uppercase tracking-tightest leading-[0.95]">
            {failed ? t('Status could not be loaded') : !s ? t('Checking…') : !parts.length ? t('Checks are starting') : late ? t('Checks are running late') : allOk ? t('All systems operational') : t('Some parts of Woriki have a problem')}
          </p>
          {s && parts.length > 0 && !allOk && !late && <p className="font-bold">{t('We are working on it. This page turns green again when it is fixed.')}</p>}
          {late && <p>{t('If something does not work for you, tell us.')}</p>}
          {when && <p className="font-tech text-[11px] uppercase opacity-80">{t('Last checked {time}', { time: when })}</p>}
        </section>

        {parts.length > 0 && (
          <ul className="border-beam divide-y-2 divide-ink">
            {parts.map((p) => (
              <li key={p.key} className="p-4 sm:p-5 flex items-center justify-between gap-4">
                <span className="min-w-0">
                  <b className="block uppercase tracking-tight">{t(PARTS[p.key]?.[0] ?? p.key)}</b>
                  <span className="block text-sm opacity-70">{t(PARTS[p.key]?.[1] ?? '')}</span>
                </span>
                <span className={`shrink-0 inline-flex items-center gap-2 px-3 py-1.5 font-tech text-[10px] uppercase ${p.ok ? GREEN : RED}`}>
                  <span className="w-2 h-2 rounded-full bg-white" aria-hidden />{p.ok ? t('Operational') : t('Problem')}
                </span>
              </li>
            ))}
          </ul>
        )}

        {s && (
          <section className="grid gap-3" aria-labelledby="status-days">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h2 id="status-days" className="label text-[11px]">{t('Last 30 days')}</h2>
              <span className="font-tech text-[10px] uppercase opacity-60">{t('Green: every check passed. Red: a problem that day.')}</span>
            </div>
            <div className="flex gap-[3px] h-12 sm:h-14" role="img" aria-label={t('{n} days with a problem in the last 30 days', { n: lastDays(s.days).filter((d) => d.ok !== undefined && d.ok < 0.99).length })}>
              {lastDays(s.days).map((d) => (
                <span key={d.key} title={d.ok === undefined ? `${d.key} · ${t('No checks this day')}` : `${d.key} · ${t('{pct}% of checks passed', { pct: Math.floor(d.ok * 1000) / 10 })}`}
                  className={`flex-1 ${d.ok === undefined ? 'bg-slab' : d.ok >= 0.99 ? 'bg-[#15803d]' : 'bg-[#dc2626]'}`} />
              ))}
            </div>
            <div className="flex justify-between font-tech text-[10px] uppercase opacity-60"><span>{t('30 days ago')}</span><span>{t('Today')}</span></div>
          </section>
        )}

        <p className="text-sm opacity-80 max-w-[65ch]">
          {t('Woriki checks itself every 15 minutes, day and night.')} {t('Something not working for you?')} <Link to="/report" className="underline">{t('Report a problem')}</Link>
        </p>
      </div>
    </PageShell>
  );
}
