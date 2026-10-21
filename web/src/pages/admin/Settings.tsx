import { useEffect, useState } from 'react';
import { naira } from '../../lib/money';
import { api, when } from '../../lib/admin';
import { Confirm, Err, Head, Panel, useFlash, useLoad } from './ui';

const SWITCHES: { key: string; title: string; on: string; off: string; danger?: boolean }[] = [
  { key: 'checkout_open', title: 'Online checkout', on: 'Buyers can pay on every store.', off: 'Payments are paused on every store. Buyers are asked to try again soon.', danger: true },
  { key: 'signups_open', title: 'New stores', on: 'Anyone can open a store.', off: 'Nobody can open a new store. Existing stores keep working.' },
  { key: 'market_open', title: 'Woriki Market', on: 'The Market directory is open.', off: 'The Market page says it is paused. Stores keep selling.' },
  { key: 'woriki_delivery', title: 'Woriki Delivery (plan 2)', on: 'Stores you switch to Woriki Delivery use Woriki’s courier account.', off: 'Off: every store uses its own courier account or confirms delivery itself.' },
];

type Markup = { flat_kobo: number; percent: number };
type Banner = { text: string; level: 'info' | 'warning' } | null;

export default function Settings() {
  const s = useLoad(() => api.settings(), []);
  const admins = useLoad(() => api.admins(), []);
  const [flash, say] = useFlash();
  const [ask, setAsk] = useState<{ key: string; value: unknown; title: string; body: string; danger?: boolean } | null>(null);
  const [markup, setMarkup] = useState({ flat: '200', pct: '0' });
  const [banner, setBanner] = useState<{ text: string; level: 'info' | 'warning' }>({ text: '', level: 'info' });

  useEffect(() => {
    const m = s.data?.delivery_markup?.value as Markup | undefined;
    if (m) setMarkup({ flat: String(m.flat_kobo / 100), pct: String(m.percent) });
    const b = s.data?.site_banner?.value as Banner | undefined;
    if (b) setBanner(b);
  }, [s.data]);

  const val = (k: string) => s.data?.[k]?.value;
  const flatKobo = Math.round(Number(markup.flat || 0) * 100);
  const pct = Number(markup.pct || 0);
  const example = 250000 + flatKobo + Math.ceil((250000 * pct) / 100);

  return (
    <>
      <Head title="Switches" sub="Site-wide switches. Each change is logged and can be undone from the audit log." />
      {s.error && <Err>{s.error}</Err>}
      <div className="grid md:grid-cols-2 gap-0.5 bg-ink border-beam-b">
        {SWITCHES.map((w) => {
          const on = val(w.key) === true;
          return (
            <Panel key={w.key} title={w.title} note={s.data?.[w.key] ? `${s.data[w.key].by ?? 'set'} · ${when(s.data[w.key].updated_at)}` : undefined}>
              <p className="text-sm opacity-80">{on ? w.on : w.off}</p>
              <button onClick={() => setAsk({ key: w.key, value: !on, title: `${on ? 'Turn off' : 'Turn on'}: ${w.title}`, body: on ? w.off : w.on, danger: w.danger && on })}
                className={`justify-self-start flex items-center gap-3 border-2 border-ink px-1 py-1 ${on ? 'bg-emerald-600' : 'bg-paper'}`} role="switch" aria-checked={on}>
                <span className={`w-8 h-8 bg-ink transition-transform ${on ? 'translate-x-0 order-2' : ''}`} aria-hidden />
                <span className={`label text-[11px] px-2 ${on ? 'text-white' : ''}`}>{on ? 'On' : 'Off'}</span>
              </button>
            </Panel>
          );
        })}
      </div>
      <div className="grid xl:grid-cols-2 gap-0.5 bg-ink border-beam-b">
        <Panel title="Woriki Delivery margin" note="added to the courier’s price">
          <div className="grid grid-cols-2 gap-2">
            <label className="grid gap-1"><span className="muted">Flat, in naira</span><input value={markup.flat} onChange={(e) => setMarkup({ ...markup, flat: e.target.value.replace(/[^0-9.]/g, '') })} inputMode="decimal" className="field" /></label>
            <label className="grid gap-1"><span className="muted">Percent</span><input value={markup.pct} onChange={(e) => setMarkup({ ...markup, pct: e.target.value.replace(/[^0-9.]/g, '') })} inputMode="decimal" className="field" /></label>
          </div>
          <p className="text-sm">Example: the courier charges {naira(250000)} → the buyer pays about <b>{naira(Math.ceil(example / 1000) * 1000)}</b>, and Woriki keeps about <b className="text-signal">{naira(Math.ceil(example / 1000) * 1000 - 250000)}</b>.</p>
          <p className="muted">The buyer sees one delivery price at checkout. Up to ₦5,000 flat and 50%.</p>
          <button className="btn btn-dark justify-self-start" onClick={() => setAsk({ key: 'delivery_markup', value: { flat_kobo: flatKobo, percent: pct }, title: 'Change the delivery margin', body: 'New prices apply to quotes from now on.' })}>Save margin</button>
        </Panel>
        <Panel title="Site banner" note="a strip across the top of Woriki and every dashboard">
          <textarea value={banner.text} onChange={(e) => setBanner({ ...banner, text: e.target.value })} maxLength={200} rows={2} placeholder="e.g. Payouts to bank accounts open on Monday." className="field" />
          <div className="flex flex-wrap gap-2 items-center">
            <select value={banner.level} onChange={(e) => setBanner({ ...banner, level: e.target.value as 'info' | 'warning' })} className="field w-auto py-2 text-xs">
              <option value="info">Information (black)</option><option value="warning">Warning (orange)</option>
            </select>
            <button className="btn btn-dark" disabled={!banner.text.trim()} onClick={() => setAsk({ key: 'site_banner', value: { text: banner.text.trim(), level: banner.level }, title: 'Show this banner', body: banner.text })}>Show banner</button>
            {val('site_banner') ? <button className="btn" onClick={() => setAsk({ key: 'site_banner', value: null, title: 'Remove the banner', body: 'The strip disappears everywhere.' })}>Remove</button> : null}
          </div>
        </Panel>
      </div>
      <Panel title="Admins" note="owners with full control">
        {admins.error && <p className="text-signal text-sm">{admins.error}</p>}
        <ul className="grid gap-1 text-sm">{(admins.data ?? []).map((a) => <li key={a.user_id}><b>{a.label}</b> · <span className="font-tech text-xs">{a.email}</span> · since {when(a.added_at)}</li>)}</ul>
        <div className="text-sm opacity-80 grid gap-2 max-w-[70ch]">
          <p>To keep owner access safe, admins can be added or removed only in the Supabase SQL editor, never from this website. To add your co-owner:</p>
          <ol className="list-decimal pl-5 grid gap-1">
            <li>They sign in to Woriki once with their email.</li>
            <li>In Supabase, SQL editor, run: <code className="font-tech text-xs bg-paper px-1 break-all">select public.grant_platform_admin('their@email.com', 'Co-founder');</code></li>
            <li>They open /admin and set up their authenticator app.</li>
          </ol>
        </div>
      </Panel>
      {ask && <Confirm title={ask.title} body={ask.body} danger={ask.danger} reason={false} confirm="Confirm" onCancel={() => setAsk(null)}
        onConfirm={async () => { await api.setSetting(ask.key, ask.value); setAsk(null); say('Saved. Undo it from the audit log.'); s.reload(); }} />}
      {flash}
    </>
  );
}
