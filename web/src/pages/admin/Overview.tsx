import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { naira } from '../../lib/money';
import { api, when, type DayRow } from '../../lib/admin';
import { Err, Head, Panel, Pill, Tile, useLoad } from './ui';

const n = (v: unknown) => Number(v ?? 0).toLocaleString('en-NG');
/** Big amounts in short form so they fit a tile: N12.8m, N482k. */
export const short = (kobo: number) => {
  const v = kobo / 100;
  if (v >= 1e9) return `₦${(v / 1e9).toFixed(v >= 1e10 ? 0 : 1)}bn`;
  if (v >= 1e6) return `₦${(v / 1e6).toFixed(v >= 1e7 ? 1 : 2)}m`;
  if (v >= 1e5) return `₦${Math.round(v / 1e3)}k`;
  return naira(kobo);
};

/** One bar per day for any column of the daily series. */
export function Bars({ rows, pick, money = false }: { rows: DayRow[]; pick: (r: DayRow) => number; money?: boolean }) {
  const [at, setAt] = useState(rows.length - 1);
  const max = Math.max(...rows.map(pick), 1);
  const sel = rows[at] ?? rows[rows.length - 1];
  const fmt = (v: number) => (money ? naira(v) : v.toLocaleString('en-NG'));
  return (
    <div className="grid gap-3">
      <div className="flex items-baseline justify-between gap-3">
        <p className="text-3xl font-extrabold tracking-tightest tabular-nums">{fmt(sel ? pick(sel) : 0)}</p>
        <p className="muted">{sel ? new Date(sel.day).toLocaleDateString('en-NG', { weekday: 'short', day: 'numeric', month: 'short' }) : ''}</p>
      </div>
      <div className="flex items-end gap-[3px] h-28" role="list">
        {rows.map((r, i) => (
          <button key={r.day} role="listitem" type="button" onMouseEnter={() => setAt(i)} onFocus={() => setAt(i)} onClick={() => setAt(i)}
            aria-label={`${r.day}: ${fmt(pick(r))}`} className="flex-1 h-full flex items-end">
            <span className={`w-full ${i === rows.length - 1 ? 'bg-signal' : i === at ? 'bg-ink' : 'bg-ink/25'}`}
              style={{ height: `${Math.max(pick(r) ? 4 : 1.5, (pick(r) / max) * 100)}%` }} />
          </button>
        ))}
      </div>
      <div className="flex justify-between muted"><span>{rows.length} days ago</span><span>Today</span></div>
    </div>
  );
}

export default function Overview() {
  const nav = useNavigate();
  const o = useLoad(api.overview, [], 30_000);
  const s = useLoad(() => api.series(30), []);
  const feed = useLoad(() => api.activity(60), [], 15_000);
  const d = useLoad(() => api.delivery(30), []);
  const v = o.data ?? {};

  return (
    <>
      <Head title="Overview" sub="Everything happening on Woriki, live. Numbers refresh every 30 seconds; the feed every 15." />
      {o.error && <Err>{o.error}</Err>}
      <div className="grid grid-cols-2 md:grid-cols-4 xl:grid-cols-6 gap-0.5 bg-ink border-beam-b">
        <Tile label="On the site now" value={n(v.live_now)} note={`${n(v.visitors_today)} visitors today`} hot={Number(v.live_now) > 0} onClick={() => nav('/admin/traffic')} />
        <Tile label="Sales today" value={short(Number(v.sales_today_kobo ?? 0))} note={`${n(v.paid_today)} paid orders`} />
        <Tile label="Sales · 30 days" value={short(Number(v.sales_30d_kobo ?? 0))} note={`${short(Number(v.sales_all_kobo ?? 0))} all time`} />
        <Tile label="Pro income · 30 days" value={short(Number(v.pro_revenue_30d_kobo ?? 0))} note={`${n(v.stores_pro)} Pro stores`} />
        <Tile label="Stores" value={n(v.stores)} note={`${n(v.stores_open)} open · ${n(v.stores_today)} new today`} onClick={() => nav('/admin/stores')} />
        <Tile label="Accounts" value={n(v.users)} note={`${n(v.users_today)} today · ${n(v.users_7d)} this week`} onClick={() => nav('/admin/users')} />
        <Tile label="Orders today" value={n(v.orders_today)} note={`${n(v.orders_waiting_payment)} waiting for payment`} onClick={() => nav('/admin/orders')} />
        <Tile label="To be sent" value={n(v.orders_to_send)} note="paid, no courier yet" />
        <Tile label="Refunds due" value={n(v.refunds_due)} hot={Number(v.refunds_due) > 0} note="money in, order not filled" onClick={() => nav('/admin/orders?status=refund_due')} />
        <Tile label="Held stores" value={n(Number(v.stores_suspended ?? 0) + Number(v.stores_banned ?? 0))} note={`${n(v.stores_suspended)} suspended · ${n(v.stores_banned)} banned`} onClick={() => nav('/admin/stores?status=suspended')} />
        <Tile label="Held accounts" value={n(v.users_blocked)} onClick={() => nav('/admin/users?status=suspended')} />
        <Tile label="Emails" value={n(v.emails_queued)} note={`queued · ${n(v.emails_failed_7d)} failed this week`} hot={Number(v.emails_failed_7d) > 0} />
      </div>
      <div className="grid xl:grid-cols-2 gap-0.5 bg-ink border-beam-b">
        <Panel title="Paid sales · 30 days">{s.data ? <Bars rows={s.data} pick={(r) => Number(r.sales_kobo)} money /> : null}</Panel>
        <Panel title="Visitors · 30 days">{s.data ? <Bars rows={s.data} pick={(r) => Number(r.visitors)} /> : null}</Panel>
        <Panel title="New accounts · 30 days">{s.data ? <Bars rows={s.data} pick={(r) => Number(r.signups)} /> : null}</Panel>
        <Panel title="Orders placed · 30 days">{s.data ? <Bars rows={s.data} pick={(r) => Number(r.orders)} /> : null}</Panel>
      </div>
      <div className="grid xl:grid-cols-[1.6fr_1fr] gap-0.5 bg-ink border-beam-b">
        <Panel title="Live activity" note="refreshes by itself">
          {feed.error ? <p className="text-signal text-sm">{feed.error}</p> : (
            <ul className="grid">
              {(feed.data ?? []).map((a, i) => (
                <li key={`${a.at}-${i}`} className="grid grid-cols-[86px_1fr] gap-3 py-2.5 border-b border-ink/15 text-sm">
                  <span className="muted pt-0.5">{when(a.at)}</span>
                  <span className="min-w-0">
                    <span className="flex items-center gap-2 flex-wrap"><Pill v={a.kind === 'payment' ? 'paid' : a.kind === 'admin' ? 'rule' : 'info'}>{a.kind}</Pill>
                      {a.link ? <a href={a.link} target="_blank" rel="noreferrer" className="font-bold hover:text-signal">{a.title}</a> : <b>{a.title}</b>}</span>
                    {a.detail && <span className="block opacity-70 truncate">{a.detail}</span>}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </Panel>
        <Panel title="Woriki Delivery · 30 days">
          <dl className="grid grid-cols-2 gap-4">
            <div><dt className="muted">Orders</dt><dd className="text-2xl font-extrabold">{n(d.data?.orders)}</dd></div>
            <div><dt className="muted">Margin earned</dt><dd className="text-2xl font-extrabold text-signal">{naira(Number(d.data?.margin_kobo ?? 0))}</dd></div>
            <div><dt className="muted">Fees collected</dt><dd className="font-bold">{naira(Number(d.data?.fees_kobo ?? 0))}</dd></div>
            <div><dt className="muted">Paid to couriers</dt><dd className="font-bold">{naira(Number(d.data?.courier_cost_kobo ?? 0))}</dd></div>
            <div><dt className="muted">Stores on it</dt><dd className="font-bold">{n(d.data?.stores)}</dd></div>
            <div><dt className="muted">Pickups set</dt><dd className="font-bold">{n(d.data?.pickups)}</dd></div>
          </dl>
          <p className="text-xs opacity-60">Off until you switch it on in Switches. Wholesaler requests waiting across all stores: {n(v.wholesalers_pending)}.</p>
        </Panel>
      </div>
    </>
  );
}
