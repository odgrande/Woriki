import { useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Lock } from 'lucide-react';
import { supabase } from '../lib/supabase';
import { HEADLINE, STEPS, when } from '../lib/tracking';
import { useT } from '../lib/i18n';
import { useSiteLang } from '../lib/siteLang';

type Status = {
  reference: string; status: string; created_at: string; eta: string | null; merchant: string; merchant_slug: string;
  method: string | null; courier: string | null; events: { status: string; at: string }[];
};

/**
 * Track with a Woriki order number. The number alone shows where the order
 * is (nothing personal). Add the last 4 digits of the buyer's phone to open
 * the full tracking page with items, map and receipt.
 * `site`: on Woriki's own /track page, words follow the site language, not a store's.
 */
export default function TrackForm({ compact = false, site = false }: { compact?: boolean; site?: boolean }) {
  const navigate = useNavigate();
  const t = useTrackT(site);
  const [ref, setRef] = useState('');
  const [last4, setLast4] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [found, setFound] = useState<Status | null>(null);

  async function find(e: FormEvent) {
    e.preventDefault();
    if (!supabase) return;
    setBusy(true); setErr(null); setFound(null);
    if (last4) {
      const { data, error } = await supabase.rpc('track_lookup', { p_reference: ref, p_phone_last4: last4 });
      setBusy(false);
      if (error) setErr(message(error.message));
      else if (!data) setErr('No order matches that number and phone. Check both, or leave the phone empty to see the status only.');
      else navigate(`/t/${data as string}`);
      return;
    }
    const { data, error } = await supabase.rpc('track_status', { p_reference: ref });
    setBusy(false);
    if (error) setErr(message(error.message));
    else if (!data) setErr('We could not find that order number. It looks like WRK-1A2B3C4D.');
    else setFound(data as Status);
  }

  const field = 'w-full border-beam bg-concrete px-4 py-3 font-tech text-sm uppercase outline-none focus:border-[var(--accent,#FF3300)]';
  return (
    <div className="grid gap-6">
      <form onSubmit={find} className={`grid gap-3 ${compact ? '' : 'max-w-xl'}`}>
        <div className={`grid gap-3 ${compact ? 'sm:grid-cols-[1.4fr_1fr_auto]' : 'sm:grid-cols-[1.4fr_1fr]'} items-start`}>
          <label className="grid gap-1 min-w-0"><span className="label text-[11px] whitespace-nowrap">{t('Order number')}</span>
            <input value={ref} onChange={(e) => setRef(e.target.value)} required placeholder="WRK-1A2B3C4D" autoCapitalize="characters" className={field} /></label>
          <label className="grid gap-1 min-w-0"><span className="label text-[11px] whitespace-nowrap">{t('Last 4 of phone')}</span>
            <input value={last4} onChange={(e) => setLast4(e.target.value.replace(/\D/g, '').slice(0, 4))} inputMode="numeric" placeholder="4567" className={field} />
            <span className="font-tech text-[10px] uppercase opacity-50">{t('(optional)')}</span></label>
          {compact && <button disabled={busy} className="sm:mt-[22px] bg-black text-white px-6 py-3 font-bold uppercase hover:bg-[var(--accent,#FF3300)] disabled:opacity-60">{busy ? t('Looking…') : t('Track')}</button>}
        </div>
        {!compact && <button disabled={busy} className="bg-black text-white py-4 font-bold uppercase hover:bg-[var(--accent,#FF3300)] disabled:opacity-60">{busy ? t('Looking…') : t('Track my order')}</button>}
        {err && <p role="alert" className="font-tech text-xs uppercase text-[var(--accent,#FF3300)]">{t(err)}</p>}
        <p className="font-tech text-[10px] uppercase opacity-60 leading-relaxed flex items-start gap-2"><Lock className="w-3 h-3 shrink-0 mt-[3px]" aria-hidden /> {t('The number alone shows the delivery step only. Add the phone digits to see items, map and receipt.')}</p>
      </form>
      {found && <StatusCard s={found} site={site} />}
    </div>
  );
}

function StatusCard({ s, site }: { s: Status; site: boolean }) {
  const t = useTrackT(site);
  const at = STEPS.findIndex((x) => x.key === s.status);
  return (
    <section className="border-beam p-5 sm:p-6 grid gap-5 feed-in" aria-live="polite">
      <div>
        <p className="label text-[var(--accent,#FF3300)] mb-2">{s.merchant} · {s.reference}</p>
        <h2 className="text-3xl sm:text-4xl font-extrabold uppercase tracking-tightest leading-[0.9]">{t(HEADLINE[s.status] ?? s.status)}</h2>
        {s.eta && s.status !== 'delivered' && <p className="font-tech text-[10px] uppercase opacity-60 mt-2">{t('expected {date}', { date: new Date(s.eta).toLocaleDateString('en-NG', { weekday: 'short', day: 'numeric', month: 'short' }) })}</p>}
      </div>
      <ol className="grid grid-cols-5 gap-1" aria-label={t('Delivery progress')}>
        {STEPS.map((x, i) => (
          <li key={x.key} className="grid gap-1">
            <span className={`h-3 ${at >= 0 && i <= at ? 'bg-[var(--accent,#FF3300)]' : 'bg-black/15'}`} />
            <span className={`font-tech text-[9px] sm:text-[10px] uppercase ${i === at ? 'font-bold' : 'opacity-60'}`}>{t(x.label)}</span>
          </li>
        ))}
      </ol>
      {s.courier && <p className="font-tech text-xs uppercase">{t('Courier')}: <b>{s.courier}</b></p>}
      <ul className="font-tech text-xs uppercase space-y-2">
        {s.events.map((e, i) => (
          <li key={i} className="flex gap-4"><span className="opacity-60 w-24 sm:w-28 shrink-0">{when(e.at)}</span><span>{t(HEADLINE[e.status] ?? e.status)}</span></li>
        ))}
      </ul>
      <Link to={`/s/${s.merchant_slug}`} className="justify-self-start label underline">{t('Visit {store}', { store: s.merchant })}</Link>
    </section>
  );
}

/** The store's words inside a store; the site's words on Woriki's own pages. */
function useTrackT(site: boolean) {
  const store = useT();
  const own = useSiteLang();
  return site ? own.t : store.t;
}

const message = (m: string) =>
  m.includes('too_many') ? 'Too many tries. Wait an hour, or use the link in your message or email.'
    : m.includes('invalid') ? 'Check the order number: it looks like WRK-1A2B3C4D.'
      : 'That did not work. Check your connection and try again.';
