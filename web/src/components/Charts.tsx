import { useState } from 'react';
import { naira } from '../lib/money';
import type { DayTotal } from '../lib/insights';

// Small SVG charts: no chart library, so the dashboard stays light on data.

/** One bar per day; tap or hover a bar to read it. Today is the accent colour. */
export function DayBars({ days }: { days: DayTotal[] }) {
  const [at, setAt] = useState(days.length - 1);
  const max = Math.max(...days.map((d) => d.kobo), 1);
  const sel = days[at];
  return (
    <div className="grid gap-3">
      <div className="flex items-baseline justify-between gap-3">
        <p className="text-4xl font-extrabold tracking-tightest tabular-nums">{naira(sel?.kobo ?? 0)}</p>
        <p className="font-tech text-[10px] uppercase opacity-60">{sel?.label} · {sel?.orders ?? 0} order{sel?.orders === 1 ? '' : 's'}</p>
      </div>
      <div className="flex items-end gap-1 h-36" role="list" aria-label="Paid sales per day">
        {days.map((d, i) => (
          <button key={d.day} type="button" role="listitem" onMouseEnter={() => setAt(i)} onFocus={() => setAt(i)} onClick={() => setAt(i)}
            aria-label={`${d.label}: ${naira(d.kobo)}`} className="flex-1 h-full flex items-end group">
            <span className={`w-full transition-all ${i === days.length - 1 ? 'bg-signal' : i === at ? 'bg-ink' : 'bg-ink/20 group-hover:bg-ink/40'}`}
              style={{ height: `${Math.max(d.kobo ? 4 : 1.5, (d.kobo / max) * 100)}%` }} />
          </button>
        ))}
      </div>
      <div className="flex justify-between font-tech text-[10px] uppercase opacity-50"><span>{days[0]?.label}</span><span>Today</span></div>
    </div>
  );
}

/** A two-part ring with its legend. */
export function Donut({ parts }: { parts: { label: string; value: number; color: string }[] }) {
  const total = parts.reduce((s, p) => s + p.value, 0);
  const r = 40, c = 2 * Math.PI * r;
  let offset = 0;
  return (
    <div className="flex items-center gap-6">
      <svg viewBox="0 0 100 100" className="w-28 h-28 shrink-0 -rotate-90" aria-hidden>
        <circle cx="50" cy="50" r={r} fill="none" stroke="currentColor" strokeOpacity={0.15} strokeWidth="16" />
        {total > 0 && parts.map((p) => {
          const len = (p.value / total) * c;
          const el = <circle key={p.label} cx="50" cy="50" r={r} fill="none" stroke={p.color} strokeWidth="16" strokeDasharray={`${len} ${c - len}`} strokeDashoffset={-offset} />;
          offset += len;
          return el;
        })}
      </svg>
      <ul className="grid gap-2 font-tech text-[11px] uppercase min-w-0">
        {parts.map((p) => (
          <li key={p.label} className="flex items-center gap-2 min-w-0">
            <span className="w-3 h-3 shrink-0" style={{ background: p.color }} aria-hidden />
            <span className="truncate">{p.label}</span>
            <span className="ml-auto pl-3 font-bold tabular-nums">{total ? Math.round((p.value / total) * 100) : 0}%</span>
          </li>
        ))}
        <li className="opacity-60 pt-1">{naira(total)} sold</li>
      </ul>
    </div>
  );
}

/** Horizontal bars for a short ranked list. */
export function RankBars({ rows }: { rows: { name: string; pieces: number }[] }) {
  const max = Math.max(...rows.map((r) => r.pieces), 1);
  return (
    <ol className="grid gap-3">
      {rows.map((r) => (
        <li key={r.name} className="grid gap-1">
          <div className="flex justify-between gap-3 text-sm"><span className="truncate font-semibold">{r.name}</span><span className="font-tech text-[11px] tabular-nums opacity-70 shrink-0">{r.pieces} PCS</span></div>
          <div className="h-2 bg-ink/15"><div className="h-full bg-ink" style={{ width: `${(r.pieces / max) * 100}%` }} /></div>
        </li>
      ))}
    </ol>
  );
}
