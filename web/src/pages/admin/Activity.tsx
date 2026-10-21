import { useCallback, useEffect, useRef, useState } from 'react';
import { api, when, type Activity } from '../../lib/admin';
import { Chips, Pill } from './ui';

const KINDS = [
  { v: null, label: 'Everything' }, { v: 'order', label: 'Orders' }, { v: 'payment', label: 'Payments' }, { v: 'delivery', label: 'Delivery' },
  { v: 'store', label: 'New stores' }, { v: 'user', label: 'New accounts' }, { v: 'pro', label: 'Pro' }, { v: 'admin', label: 'Admin' },
] as const;
const key = (a: Activity) => `${a.at}|${a.kind}|${a.title}`;

/**
 * The live feed, built for thousands of events: it scrolls inside its own box,
 * new events appear at the top by themselves, older ones load as you reach
 * the bottom (or tap "Load older"), and you can show one kind only.
 */
export default function ActivityFeed({ height = 'h-[520px]' }: { height?: string }) {
  const [kind, setKind] = useState<string | null>(null);
  const [rows, setRows] = useState<Activity[]>([]);
  const [more, setMore] = useState(true);
  const [busy, setBusy] = useState(false);
  const [paused, setPaused] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const box = useRef<HTMLDivElement>(null);

  const reset = useCallback(async () => {
    setBusy(true);
    try { const r = await api.activity(50, null, kind); setRows(r); setMore(r.length === 50); setErr(null); } catch (e) { setErr((e as Error).message); }
    setBusy(false);
    box.current?.scrollTo({ top: 0 });
  }, [kind]);
  useEffect(() => { reset(); }, [reset]);

  // New events every 15 seconds, added on top without losing your place.
  useEffect(() => {
    if (paused) return;
    const id = window.setInterval(async () => {
      if (document.visibilityState !== 'visible') return;
      try {
        const fresh = await api.activity(50, null, kind);
        setRows((old) => { const seen = new Set(old.map(key)); const add = fresh.filter((a) => !seen.has(key(a))); return add.length ? [...add, ...old] : old; });
      } catch { /* keep what we have */ }
    }, 15_000);
    return () => window.clearInterval(id);
  }, [kind, paused]);

  const older = useCallback(async () => {
    if (busy || !more || rows.length === 0) return;
    setBusy(true);
    try {
      const r = await api.activity(50, rows[rows.length - 1].at, kind);
      setRows((old) => { const seen = new Set(old.map(key)); return [...old, ...r.filter((a) => !seen.has(key(a)))]; });
      setMore(r.length === 50);
    } catch (e) { setErr((e as Error).message); }
    setBusy(false);
  }, [busy, more, rows, kind]);

  return (
    <div className="grid gap-3 min-w-0">
      <div className="flex flex-wrap items-center justify-between gap-2 min-w-0">
        <Chips value={kind} onChange={(v) => setKind(v)} options={KINDS.map((k) => ({ v: k.v, label: k.label }))} />
        <button onClick={() => setPaused((p) => !p)} className={`label text-[10px] px-3 py-2 border-2 border-ink ${paused ? 'bg-amber-400 text-black' : 'hover:bg-paper'}`}>
          {paused ? 'Paused · tap to go live' : '● Live'}
        </button>
      </div>
      {err && <p className="text-signal text-sm">{err}</p>}
      <div ref={box} onScroll={(e) => { const t = e.currentTarget; if (t.scrollHeight - t.scrollTop - t.clientHeight < 120) older(); }}
        className={`${height} overflow-y-auto border-2 border-ink`}>
        <ul className="grid">
          {rows.map((a) => (
            <li key={key(a)} className="grid grid-cols-[86px_1fr] gap-3 px-3 py-2.5 border-b border-ink/15 text-sm">
              <span className="muted pt-0.5">{when(a.at)}</span>
              <span className="min-w-0">
                <span className="flex items-center gap-2 flex-wrap"><Pill v={a.kind === 'payment' ? 'paid' : a.kind === 'admin' ? 'rule' : 'info'}>{a.kind}</Pill>
                  {a.link ? <a href={a.link} target="_blank" rel="noreferrer" className="font-bold hover:text-signal">{a.title}</a> : <b>{a.title}</b>}</span>
                {a.detail && <span className="block opacity-70 truncate">{a.detail}</span>}
              </span>
            </li>
          ))}
        </ul>
        {rows.length === 0 && !busy && <p className="p-6 text-center muted">Nothing yet.</p>}
        <div className="p-3 text-center">
          {more ? <button onClick={older} disabled={busy} className="btn py-1.5">{busy ? 'Loading…' : 'Load older'}</button> : rows.length > 0 && <span className="muted">That is everything.</span>}
        </div>
      </div>
      <p className="muted min-w-0">{rows.length.toLocaleString('en-NG')} shown · scroll down for older</p>
    </div>
  );
}
