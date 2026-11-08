import { useState } from 'react';
import { RefreshCw } from 'lucide-react';
import { api, runHealthChecks, type HealthAdmin } from '../../lib/admin';
import { Err, Panel, useLoad } from './ui';

/** What the database's own checks are called (the outside checks carry their own names). */
const INSIDE: Record<string, string> = {
  emails: 'Email queue', bookings: 'Courier bookings', photos: 'Photo copying', jobs: 'Scheduled jobs',
  journey_store: 'Robot: store page', journey_buy: 'Robot: order, bus park and payment', journey_track: 'Robot: order steps and tracking',
  journey_whatsapp: 'Robot: WhatsApp order paid directly', journey_setup: 'Robot: test store',
};
const ORDER = ['site', 'store', 'api', 'checkout', 'shipping', 'webhook', 'copier', 'bachs', 'shipbubble', 'tables',
  'journey_store', 'journey_buy', 'journey_track', 'journey_whatsapp', 'journey_setup', 'emails', 'bookings', 'photos', 'jobs'];
const rank = (k: string) => { const i = ORDER.indexOf(k); return i < 0 ? ORDER.length : i; };

const lagos = (iso: string) => new Date(iso).toLocaleString('en-NG', { timeZone: 'Africa/Lagos', weekday: 'short', hour: '2-digit', minute: '2-digit' });
const ago = (iso: string) => {
  const m = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 60000));
  return m < 1 ? 'just now' : m < 60 ? `${m} min ago` : `${Math.round(m / 60)} h ago`;
};
const Dot = ({ ok }: { ok: boolean }) => <span className={`inline-block w-2.5 h-2.5 rounded-full shrink-0 ${ok ? 'bg-[#16a34a]' : 'bg-[#dc2626]'}`} aria-hidden />;

/**
 * System health: Woriki checks itself every 15 minutes (the health-check function plus
 * what the database sees). Founders are emailed when a check fails twice in a row, and
 * when it is fixed. The public view is woriki.app/status.
 */
export default function Health() {
  const h = useLoad<HealthAdmin>(api.health, [], 60_000);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const latest = h.data?.latest;
  const rows = latest ? Object.entries(latest.results).sort(([a], [b]) => rank(a) - rank(b)) : [];
  const failing = rows.filter(([, r]) => !r.ok).length;
  const stale = latest ? Date.now() - new Date(latest.checked_at).getTime() > 45 * 60_000 : false;
  const since = new Map((h.data?.failing ?? []).map((f) => [f.key, f]));
  const day = (h.data?.rounds ?? []).filter((r) => Date.now() - new Date(r.at).getTime() < 24 * 3600_000).reverse();

  async function runNow() {
    setBusy(true); setMsg(null);
    try { await runHealthChecks(); setMsg('Checked just now.'); h.reload(); } catch (e) { setMsg((e as Error).message); }
    setBusy(false);
  }

  return (
    <div id="health" className="border-beam-b scroll-mt-20">
      <Panel title="System health" note={<a href="/status" target="_blank" rel="noreferrer" className="underline">Public status page</a>}>
        {h.error && <Err>{h.error}</Err>}
        <div className="flex flex-wrap items-center gap-3 justify-between">
          <p className={`flex items-center gap-2 text-xl font-extrabold uppercase tracking-tight ${!latest ? '' : failing || stale ? 'text-[#dc2626]' : 'text-[#16a34a]'}`}>
            {!latest ? 'No checks yet' : stale ? 'Checks are late' : failing ? `${failing} failing` : 'All green'}
            {latest && <span className="font-tech text-[10px] uppercase opacity-70 text-current">checked {ago(latest.checked_at)}</span>}
          </p>
          <button onClick={runNow} disabled={busy} className="border-2 border-ink px-4 py-2 label text-[11px] inline-flex items-center gap-2 hover:bg-ink hover:text-concrete disabled:opacity-60">
            <RefreshCw className={`w-3.5 h-3.5 ${busy ? 'animate-spin' : ''}`} /> {busy ? 'Checking…' : 'Run checks now'}
          </button>
        </div>
        {msg && <p role="status" className="font-tech text-xs">{msg}</p>}
        {stale && <p className="text-sm">The last round was {ago(latest!.checked_at)}. The every-15-minutes job may have stopped: run checks now, and look at the woriki-health-check job in Supabase.</p>}
        {rows.length > 0 && (
          <ul className="grid gap-0.5 bg-ink border-2 border-ink">
            {rows.map(([key, r]) => {
              const f = since.get(key);
              return (
                <li key={key} className="bg-concrete px-3 py-2 grid grid-cols-[auto_1fr] sm:grid-cols-[auto_minmax(0,14rem)_1fr_auto] items-center gap-x-3 gap-y-0.5 text-sm">
                  <Dot ok={r.ok} />
                  <b className="truncate">{r.name ?? INSIDE[key] ?? key}</b>
                  <span className={`col-start-2 sm:col-start-auto min-w-0 ${r.ok ? 'opacity-70' : 'text-[#dc2626] font-bold'}`}>
                    {r.note}{f ? ` · failing since ${lagos(f.since)}${f.alerted ? ' · founders emailed' : ''}` : ''}
                  </span>
                  <span className="col-start-2 sm:col-start-auto font-tech text-[10px] uppercase opacity-60 tabular-nums">{typeof r.ms === 'number' ? `${(r.ms / 1000).toFixed(1)}s` : 'inside'}</span>
                </li>
              );
            })}
          </ul>
        )}
        {day.length > 0 && (
          <div className="grid gap-1.5">
            <span className="label text-[10px]">Last 24 hours · {day.filter((r) => r.ok).length} of {day.length} rounds all green</span>
            <div className="flex gap-px h-6" role="img" aria-label={`${day.filter((r) => !r.ok).length} rounds with a problem in the last 24 hours`}>
              {day.map((r) => (
                <span key={r.at} title={`${lagos(r.at)}${r.ok ? ' · all green' : ` · ${r.failed.map((k) => INSIDE[k] ?? latest?.results[k]?.name ?? k).join(', ')}`}`}
                  className={`flex-1 min-w-[2px] ${r.ok ? 'bg-[#16a34a]' : 'bg-[#dc2626]'}`} />
              ))}
            </div>
          </div>
        )}
        <p className="text-xs opacity-60">Every 15 minutes. A check failing twice in a row emails every founder, and again when it is fixed; the 8am digest has the 24-hour line.</p>
      </Panel>
    </div>
  );
}
