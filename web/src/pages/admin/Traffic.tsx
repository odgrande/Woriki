import { useState } from 'react';
import { api } from '../../lib/admin';
import { Bars } from './Overview';
import { Err, Head, Panel, Tile, useLoad } from './ui';

function Ranked({ rows }: { rows: { name: string; views: number; href?: string }[] }) {
  const max = Math.max(...rows.map((r) => r.views), 1);
  if (rows.length === 0) return <p className="muted">Nothing yet.</p>;
  return (
    <ol className="grid gap-2">
      {rows.map((r) => (
        <li key={r.name} className="grid grid-cols-[1fr_auto] gap-3 items-center text-sm">
          <span className="min-w-0 relative">
            <span className="absolute inset-y-0 left-0 bg-ink/10" style={{ width: `${(r.views / max) * 100}%` }} aria-hidden />
            <span className="relative block truncate px-2 py-1 font-tech text-xs">{r.href ? <a href={r.href} target="_blank" rel="noreferrer" className="hover:text-signal">{r.name}</a> : r.name}</span>
          </span>
          <span className="font-bold tabular-nums">{r.views.toLocaleString('en-NG')}</span>
        </li>
      ))}
    </ol>
  );
}

export default function Traffic() {
  const [days, setDays] = useState(7);
  const t = useLoad(() => api.traffic(days), [days], 30_000);
  const s = useLoad(() => api.series(Math.max(days, 14)), [days]);
  const total = (s.data ?? []).slice(-days).reduce((a, r) => ({ views: a.views + Number(r.views), visitors: a.visitors + Number(r.visitors) }), { views: 0, visitors: 0 });
  return (
    <>
      <Head title="Traffic" sub="Page views and visitors, counted without cookies or tracking. A visitor is one device on one day; nobody can be followed from day to day.">
        <div className="flex border-2 border-ink">
          {[1, 7, 30, 90].map((d) => (
            <button key={d} onClick={() => setDays(d)} className={`px-3 py-2 label text-[10px] ${days === d ? 'bg-ink text-concrete' : 'hover:bg-paper'}`}>{d === 1 ? 'Today' : `${d} days`}</button>
          ))}
        </div>
      </Head>
      {t.error && <Err>{t.error}</Err>}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-0.5 bg-ink border-beam-b">
        <Tile label="On the site now" value={t.data?.live_now ?? 0} note="last 5 minutes" hot={(t.data?.live_now ?? 0) > 0} />
        <Tile label="Page views" value={total.views.toLocaleString('en-NG')} note={days === 1 ? 'today' : `${days} days`} />
        <Tile label="Visitors" value={total.visitors.toLocaleString('en-NG')} note="devices per day, added up" />
        <Tile label="Views per visitor" value={total.visitors ? (total.views / total.visitors).toFixed(1) : '0'} />
      </div>
      <div className="grid xl:grid-cols-2 gap-0.5 bg-ink border-beam-b">
        <Panel title="Visitors per day">{s.data ? <Bars rows={s.data} pick={(r) => Number(r.visitors)} /> : null}</Panel>
        <Panel title="Page views per day">{s.data ? <Bars rows={s.data} pick={(r) => Number(r.views)} /> : null}</Panel>
        <Panel title="Top pages"><Ranked rows={(t.data?.pages ?? []).map((p) => ({ name: p.path, views: p.views }))} /></Panel>
        <div className="grid gap-0.5">
          <Panel title="Busiest stores"><Ranked rows={(t.data?.stores ?? []).map((p) => ({ name: p.slug, views: p.views, href: `/s/${p.slug}` }))} /></Panel>
          <Panel title="Where visitors came from"><Ranked rows={(t.data?.referrers ?? []).map((p) => ({ name: p.host, views: p.views }))} /></Panel>
        </div>
      </div>
    </>
  );
}
