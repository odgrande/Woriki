import { useEffect, useState } from 'react';
import { naira } from '../../lib/money';
import { api, when, type ThroneBid } from '../../lib/admin';
import { Confirm, Err, Head, Panel, useFlash, useLoad } from './ui';

// For each switch: what is true now (on / off), and what pressing it will do.
const SWITCHES: { key: string; title: string; on: string; off: string; turnOn: string; turnOff: string; danger?: boolean }[] = [
  { key: 'checkout_open', title: 'Online checkout', danger: true,
    on: 'On: buyers can pay on every store.',
    off: 'Off: payments are paused on every store.',
    turnOff: 'Buyers on every store will not be able to pay. They are asked to try again soon or order on WhatsApp. Orders already paid are not affected.',
    turnOn: 'Buyers on every store can pay again straight away.' },
  { key: 'connect_only', title: 'Bachs Connect only', danger: true,
    on: 'On: only stores with their own active Bachs account take card or transfer payments. Others take orders on WhatsApp and are paid directly. Woriki takes in no store’s money.',
    off: 'Off: stores without their own Bachs account are paid into Woriki’s account and Woriki pays them out (Woriki holds their money).',
    turnOff: 'Stores without their own Bachs account will be paid into Woriki’s account again, and Woriki holds that money until it pays them out. Only for sandbox tests, or once your lawyer and Bachs have confirmed Woriki may do this.',
    turnOn: 'Card and transfer checkout stays open only for stores whose own Bachs account is active. Every other store’s checkout sends the order to its WhatsApp. Money Woriki already holds can still be withdrawn.' },
  { key: 'test_mode', title: 'Test mode', danger: true,
    on: 'On: online payments use Bachs practice money and couriers book only with Shipbubble test keys, so no real money moves and no rider comes. Every new order is marked Test.',
    off: 'Off: couriers book for real. Online payments run only with the live Bachs key; until it is in place, buyers pay stores directly.',
    turnOff: 'Couriers will book for real (live Shipbubble keys only). With the sandbox Bachs key still in place, online checkout closes and buyers pay stores directly; with the live key, payments are real. Do this at launch.',
    turnOn: 'Online payments switch to practice money, couriers book only with test keys, and every new order is marked Test. It cannot be turned on once the live Bachs key is in place.' },
  { key: 'signups_open', title: 'New stores',
    on: 'On: anyone can open a store.',
    off: 'Off: nobody can open a new store.',
    turnOff: 'Nobody will be able to open a new store until you turn this back on. Existing stores keep selling as normal.',
    turnOn: 'Anyone can open a store again.' },
  { key: 'market_open', title: 'Woriki Market',
    on: 'On: the Market directory is open.',
    off: 'Off: the Market page says it is paused.',
    turnOff: 'The Market page will say it is paused. Stores keep selling through their own links.',
    turnOn: 'The Market directory shows stores again.' },
  { key: 'throne_open', title: 'The Throne (Market adverts)',
    on: 'On: verified stores can bid for next week’s crown in their market.',
    off: 'Off: no new bids. Crowns already paid for still show.',
    turnOff: 'Stores cannot place or raise bids until you turn this back on. Crowns already paid for keep showing; this week’s bidding still closes on Sunday.',
    turnOn: 'Verified stores can bid for next week’s crown again.' },
  { key: 'woriki_delivery', title: 'Woriki Delivery (plan 2)',
    on: 'On: stores you move to Woriki Delivery use Woriki’s courier account.',
    off: 'Off: every store uses its own courier account, or confirms delivery itself.',
    turnOff: 'Stores on Woriki Delivery go back to confirming delivery themselves. Orders already paid keep their courier.',
    turnOn: 'This only affects stores you move to Woriki Delivery from Stores. Before turning it on: the checkout courier screen must be live, the Shipbubble company key must be saved as a server secret, and the Woriki wallet must have money in it. Until then, keep it off.' },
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
  const [minBid, setMinBid] = useState('5000');
  const [feat, setFeat] = useState({ price: '3000', max: '12' });
  const bids = useLoad(() => api.throne(), []);
  const bachs = useLoad(() => api.bachsStatus(), []);

  useEffect(() => {
    const m = s.data?.delivery_markup?.value as Markup | undefined;
    if (m) setMarkup({ flat: String(m.flat_kobo / 100), pct: String(m.percent) });
    const b = s.data?.site_banner?.value as Banner | undefined;
    if (b) setBanner(b);
    const mb = s.data?.throne_min_bid_kobo?.value;
    if (typeof mb === 'number') setMinBid(String(mb / 100));
    const fp = s.data?.featured_week_kobo?.value, fm = s.data?.featured_max?.value;
    if (typeof fp === 'number' && typeof fm === 'number') setFeat({ price: String(fp / 100), max: String(fm) });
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
              <button onClick={() => setAsk({ key: w.key, value: !on, title: `${on ? 'Turn off' : 'Turn on'}: ${w.title}`, body: on ? w.turnOff : w.turnOn, danger: (w.danger && on) || (w.key === 'woriki_delivery' && !on) })}
                className={`justify-self-start flex items-center gap-3 border-2 border-ink px-1 py-1 ${on ? 'bg-emerald-600' : 'bg-paper'}`} role="switch" aria-checked={on}>
                <span className={`w-8 h-8 bg-ink transition-transform ${on ? 'translate-x-0 order-2' : ''}`} aria-hidden />
                <span className={`label text-[11px] px-2 ${on ? 'text-white' : ''}`}>{on ? 'On' : 'Off'}</span>
              </button>
            </Panel>
          );
        })}
      </div>
      <div className="bg-ink border-beam-b">
        <Panel title="Bachs Connect for Woriki" note="read from Bachs, nothing changed">
          {bachs.error && <p className="text-sm text-signal">{bachs.error}</p>}
          {bachs.data && (
            <div className="grid gap-1.5 text-sm">
              <p><b>{bachs.data.connect ? 'Active' : 'Not active yet'}</b>{bachs.data.env ? ` on the ${bachs.data.env} Bachs account` : ''}.{' '}
                {bachs.data.connect
                  ? `Stores can open their own Bachs account from Verify & get paid, and buyers pay them directly.${typeof bachs.data.stores === 'number' ? ` ${bachs.data.stores} store account${bachs.data.stores === 1 ? '' : 's'} so far.` : ''}`
                  : 'Until Bachs switches Connect on, stores take orders on WhatsApp and buyers pay them directly. Bachs turns it on after Woriki’s business details are approved in the Bachs dashboard.'}</p>
              <p className="font-tech text-[10px] uppercase opacity-60">Account {bachs.data.account ?? 'unknown'}{bachs.data.connect_status ? ` · connect: ${bachs.data.connect_status}` : ''} · Switched on at Bachs: {bachs.data.capabilities?.length ? bachs.data.capabilities.join(', ') : 'none listed'}{bachs.data.note ? ` · ${bachs.data.note}` : ''}</p>
            </div>
          )}
        </Panel>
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
      <Panel title="Featured spots" note="stores pay by the week to show first on Market">
        <div className="flex flex-wrap items-end gap-2">
          <label className="grid gap-1"><span className="muted">Price a week, in naira</span><input value={feat.price} onChange={(e) => setFeat({ ...feat, price: e.target.value.replace(/[^0-9]/g, '') })} inputMode="numeric" className="field w-40" /></label>
          <button className="btn btn-dark" disabled={!feat.price || Number(feat.price) < 100} onClick={() => setAsk({ key: 'featured_week_kobo', value: Number(feat.price) * 100, title: 'Change the Featured price', body: `New Featured spots cost ${naira(Number(feat.price) * 100)} a week. Spots already paid for are not affected.` })}>Save price</button>
          <label className="grid gap-1"><span className="muted">Stores featured at once</span><input value={feat.max} onChange={(e) => setFeat({ ...feat, max: e.target.value.replace(/[^0-9]/g, '') })} inputMode="numeric" className="field w-24" /></label>
          <button className="btn" disabled={!feat.max || Number(feat.max) < 1 || Number(feat.max) > 100} onClick={() => setAsk({ key: 'featured_max', value: Number(feat.max), title: 'Change how many stores can be featured', body: `Up to ${feat.max} stores can be featured at the same time. Stores already featured keep their spot and can add weeks.` })}>Save limit</button>
        </div>
        <p className="muted">Sellers buy 1, 2 or 4 weeks in Market &amp; Pro. You can still feature a store by hand from Stores.</p>
      </Panel>
      <Panel title="The Throne" note="one sponsored crown per market per week">
        <div className="flex flex-wrap items-end gap-2">
          <label className="grid gap-1"><span className="muted">Minimum bid, in naira</span><input value={minBid} onChange={(e) => setMinBid(e.target.value.replace(/[^0-9]/g, ''))} inputMode="numeric" className="field w-40" /></label>
          <button className="btn btn-dark" disabled={!minBid || Number(minBid) < 100} onClick={() => setAsk({ key: 'throne_min_bid_kobo', value: Number(minBid) * 100, title: 'Change the minimum Throne bid', body: `New bids must be at least ${naira(Number(minBid) * 100)}. Bids already placed stay.` })}>Save minimum</button>
        </div>
        <p className="muted">Bids close Sunday 8pm Lagos. The winner has 24 hours to pay; the crown shows Monday to Sunday. ₦100 to ₦1,000,000.</p>
        {bids.error && <p className="text-signal text-sm">{bids.error}</p>}
        <ThroneTable rows={bids.data ?? []} />
      </Panel>
      <Panel title="Admins" note="co-founders with full control">
        {admins.error && <p className="text-signal text-sm">{admins.error}</p>}
        <ul className="grid gap-1 text-sm">{(admins.data ?? []).map((a) => <li key={a.user_id}><b>{a.label}</b> · Co-founder · <span className="font-tech text-xs">{a.email}</span> · since {when(a.added_at)}</li>)}</ul>
        <div className="text-sm opacity-80 grid gap-2 max-w-[70ch]">
          <p>To keep owner access safe, admins can be added or removed only in the Supabase SQL editor, never from this website. To add an admin:</p>
          <ol className="list-decimal pl-5 grid gap-1">
            <li>They sign in to Woriki once with their email.</li>
            <li>In Supabase, SQL editor, run: <code className="font-tech text-xs bg-paper px-1 break-all">select public.grant_platform_admin('their@email.com', 'Adeniyi');</code></li>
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

function ThroneTable({ rows }: { rows: ThroneBid[] }) {
  if (!rows.length) return <p className="text-sm opacity-70">No bids this week or next yet.</p>;
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm">
        <thead><tr className="text-left font-tech text-[10px] uppercase opacity-60"><th className="py-1 pr-3">Week of</th><th className="pr-3">Market</th><th className="pr-3">Store</th><th className="pr-3 text-right">Bid</th><th>Status</th></tr></thead>
        <tbody>{rows.map((r) => (
          <tr key={r.id} className="border-t border-ink/20">
            <td className="py-1.5 pr-3 font-tech text-xs whitespace-nowrap">{r.week}</td>
            <td className="pr-3">{r.market}</td>
            <td className="pr-3"><a href={`/s/${r.slug}`} className="underline">{r.store}</a></td>
            <td className="pr-3 text-right font-tech">{naira(r.amount_kobo)}</td>
            <td className={`font-tech text-[10px] uppercase ${r.status === 'paid' ? 'text-emerald-700 font-bold' : r.status === 'won' ? 'text-signal font-bold' : 'opacity-70'}`}>{r.status === 'won' ? 'won · awaiting payment' : r.status}</td>
          </tr>
        ))}</tbody>
      </table>
    </div>
  );
}
