import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { X } from 'lucide-react';

/** Loads data, keeps the last good result, and can be reloaded. */
export function useLoad<T>(load: () => Promise<T>, deps: unknown[] = [], everyMs = 0) {
  const [data, setData] = useState<T | undefined>(undefined);
  const [error, setError] = useState<string | null>(null);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const run = useCallback(() => load().then((d) => { setData(d); setError(null); }, (e: Error) => setError(e.message)), deps);
  useEffect(() => {
    run();
    if (!everyMs) return;
    const id = window.setInterval(() => { if (document.visibilityState === 'visible') run(); }, everyMs);
    return () => window.clearInterval(id);
  }, [run, everyMs]);
  return { data, error, reload: run };
}

export function Head({ title, sub, children }: { title: string; sub?: string; children?: ReactNode }) {
  return (
    <div className="p-5 lg:px-8 border-beam-b flex flex-wrap justify-between items-end gap-4">
      <div className="min-w-0">
        <h1 className="text-3xl font-extrabold uppercase tracking-tight">{title}</h1>
        {sub && <p className="text-sm opacity-70 mt-1 max-w-[70ch]">{sub}</p>}
      </div>
      {children}
    </div>
  );
}

export function Tile({ label, value, note, hot = false, onClick }: { label: string; value: ReactNode; note?: string; hot?: boolean; onClick?: () => void }) {
  const Tag = onClick ? 'button' : 'div';
  return (
    <Tag onClick={onClick} className={`bg-concrete p-4 lg:p-5 flex flex-col gap-4 text-left min-w-0 ${onClick ? 'hover:bg-paper' : ''}`}>
      <span className="label text-[10px] truncate">{label}</span>
      <span className={`text-3xl lg:text-4xl font-extrabold tracking-tightest tabular-nums truncate ${hot ? 'text-signal' : ''}`}>{value}</span>
      {note && <span className="muted -mt-2 truncate">{note}</span>}
    </Tag>
  );
}

export function Panel({ title, note, children, className = '' }: { title: string; note?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={`bg-concrete p-5 lg:p-6 grid gap-4 content-start min-w-0 ${className}`}>
      <div className="flex items-baseline justify-between gap-3">
        <h2 className="label text-[11px]">{title}</h2>
        {note && <span className="muted">{note}</span>}
      </div>
      {children}
    </section>
  );
}

const PILL: Record<string, string> = {
  active: 'bg-emerald-600 text-white', suspended: 'bg-amber-400 text-black', banned: 'bg-signal text-white',
  pro: 'bg-ink text-concrete', free: 'border border-current', paid: 'bg-emerald-600 text-white', pending_payment: 'border border-current',
  refund_due: 'bg-signal text-white', refunded: 'bg-ink text-concrete', cancelled: 'opacity-60 border border-current', expired: 'opacity-60 border border-current',
  delivered: 'bg-emerald-600 text-white', dispatched: 'bg-sky-600 text-white', packaged: 'bg-sky-600 text-white', arrived: 'bg-sky-600 text-white',
  info: 'bg-sky-600 text-white', success: 'bg-emerald-600 text-white', warning: 'bg-amber-400 text-black', rule: 'bg-signal text-white',
};
export function Pill({ v, children }: { v: string; children?: ReactNode }) {
  return <span className={`font-tech text-[10px] uppercase px-1.5 py-0.5 whitespace-nowrap ${PILL[v] ?? 'border border-current'}`}>{children ?? v.replace('_', ' ')}</span>;
}

/** Right-hand panel for one store, account or order. */
export function Drawer({ title, onClose, children }: { title: ReactNode; onClose: () => void; children: ReactNode }) {
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [onClose]);
  return (
    <div className="fixed inset-0 z-50 bg-black/50" onClick={onClose}>
      <aside role="dialog" aria-modal="true" onClick={(e) => e.stopPropagation()}
        className="cart-in absolute right-0 top-0 h-full w-[640px] max-w-full bg-concrete text-rebar border-l-2 border-ink overflow-y-auto">
        <div className="sticky top-0 z-10 bg-concrete border-b-2 border-ink px-5 py-4 flex items-center justify-between gap-3">
          <div className="min-w-0 font-extrabold uppercase tracking-tight text-lg truncate">{title}</div>
          <button onClick={onClose} className="icon-btn" aria-label="Close"><X className="w-4 h-4" /></button>
        </div>
        <div className="p-5 grid gap-6">{children}</div>
      </aside>
    </div>
  );
}

/** "Are you sure?" with a reason, for anything that affects someone. */
export function Confirm({ title, body, danger = false, reason = true, confirm, onCancel, onConfirm, children }: {
  title: string; body?: string; danger?: boolean; reason?: boolean; confirm: string; onCancel: () => void;
  onConfirm: (reason: string) => Promise<void>; children?: ReactNode;
}) {
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  return (
    <div className="fixed inset-0 z-[60] bg-black/60 grid place-items-center p-4" onClick={onCancel}>
      <div role="alertdialog" aria-modal="true" onClick={(e) => e.stopPropagation()} className="w-full max-w-md bg-concrete text-rebar border-2 border-ink shadow-[6px_6px_0_#000] grid">
        <div className={`px-5 py-3 label text-[11px] ${danger ? 'bg-signal text-white' : 'bg-ink text-concrete'}`}>{title}</div>
        <form className="p-5 grid gap-4" onSubmit={async (e) => {
          e.preventDefault(); setBusy(true); setErr(null);
          try { await onConfirm(text.trim()); } catch (x) { setErr((x as Error).message); setBusy(false); }
        }}>
          {body && <p className="text-sm opacity-80">{body}</p>}
          {children}
          {reason && (
            <label className="grid gap-1">
              <span className="label text-[10px]">Reason · the person sees this</span>
              <textarea value={text} onChange={(e) => setText(e.target.value)} maxLength={500} rows={3} className="field" required={danger} />
            </label>
          )}
          {err && <p className="text-sm text-signal font-bold">{err}</p>}
          <div className="flex gap-2 justify-end">
            <button type="button" onClick={onCancel} className="btn">Cancel</button>
            <button disabled={busy} className={`btn ${danger ? 'btn-accent' : 'btn-dark'}`}>{busy ? 'Working…' : confirm}</button>
          </div>
        </form>
      </div>
    </div>
  );
}

/**
 * Page through a long list: numbered pages around the current one, first and
 * last, and how many rows per page. Thousands of rows stay one tap away.
 */
export function Pager({ offset, total, size = 50, onPage, onSize }: { offset: number; total: number; size?: number; onPage: (o: number) => void; onSize?: (n: number) => void }) {
  if (total === 0) return null;
  const pages = Math.max(1, Math.ceil(total / size));
  const at = Math.floor(offset / size) + 1;
  const near = Array.from(new Set([1, at - 2, at - 1, at, at + 1, at + 2, pages])).filter((p) => p >= 1 && p <= pages).sort((a, b) => a - b);
  const go = (p: number) => onPage((Math.min(Math.max(p, 1), pages) - 1) * size);
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-3 border-t-2 border-ink font-tech text-[11px] uppercase">
      <span className="opacity-70">{(offset + 1).toLocaleString('en-NG')}–{Math.min(offset + size, total).toLocaleString('en-NG')} of {total.toLocaleString('en-NG')}</span>
      <div className="flex flex-wrap items-center gap-1">
        <button className="btn py-1.5 px-2.5" disabled={at === 1} onClick={() => go(at - 1)} aria-label="Previous page">‹</button>
        {near.map((p, i) => (
          <span key={p} className="flex items-center gap-1">
            {i > 0 && p - near[i - 1] > 1 && <span className="opacity-50 px-1">…</span>}
            <button onClick={() => go(p)} aria-current={p === at} className={`min-w-[34px] py-1.5 px-2 border-2 border-ink ${p === at ? 'bg-ink text-concrete' : 'hover:bg-paper'}`}>{p}</button>
          </span>
        ))}
        <button className="btn py-1.5 px-2.5" disabled={at === pages} onClick={() => go(at + 1)} aria-label="Next page">›</button>
        {pages > 7 && (
          <form className="flex items-center gap-1 ml-2" onSubmit={(e) => { e.preventDefault(); const n = Number(new FormData(e.currentTarget).get('p')); if (n) go(n); }}>
            <span className="opacity-60">Go to</span>
            <input name="p" inputMode="numeric" className="field w-16 py-1 px-2 text-xs" aria-label="Page number" />
          </form>
        )}
        {onSize && (
          <select value={size} onChange={(e) => onSize(Number(e.target.value))} className="field w-auto py-1 px-2 text-xs ml-2" aria-label="Rows per page">
            {[25, 50, 100, 200].map((n) => <option key={n} value={n}>{n} a page</option>)}
          </select>
        )}
      </div>
    </div>
  );
}

/** Filter tabs with a count on each, e.g. All 1,203 · Paid 840 · Refund due 2. */
export function Chips<T extends string>({ value, options, onChange }: { value: T | null; options: { v: T | null; label: string; n?: number }[]; onChange: (v: T | null) => void }) {
  return (
    <div className="flex gap-1 overflow-x-auto no-scrollbar max-w-full min-w-0" role="tablist">
      {options.map((o) => (
        <button key={o.v ?? 'all'} role="tab" aria-selected={value === o.v} onClick={() => onChange(o.v)}
          className={`shrink-0 px-3 py-2 border-2 border-ink label text-[10px] whitespace-nowrap ${value === o.v ? 'bg-ink text-concrete' : 'hover:bg-paper'}`}>
          {o.label}{o.n !== undefined && <span className="ml-1.5 opacity-70 tabular-nums">{o.n.toLocaleString('en-NG')}</span>}
        </button>
      ))}
    </div>
  );
}

/** A value that settles after the person stops typing. */
export function useDebounced<T>(value: T, ms = 350): T {
  const [v, setV] = useState(value);
  useEffect(() => { const t = window.setTimeout(() => setV(value), ms); return () => window.clearTimeout(t); }, [value, ms]);
  return v;
}

/** Long tables scroll inside their own box with the header kept in view, so the page never becomes endless. */
export function Scroll({ children }: { children: ReactNode }) {
  return <div className="overflow-auto max-h-[calc(100vh-260px)] min-h-[240px] [&_thead]:sticky [&_thead]:top-0 [&_thead]:z-[1] [&_thead]:bg-concrete">{children}</div>;
}

/** Since when: today, 7 days, 30 days, a year, or everything. */
export const RANGES = [
  { v: null, label: 'All time' }, { v: '1', label: 'Today' }, { v: '7', label: '7 days' }, { v: '30', label: '30 days' }, { v: '365', label: '12 months' },
] as const;
export function since(days: string | null): string | null {
  if (!days) return null;
  const d = new Date();
  if (days === '1') { d.setHours(0, 0, 0, 0); return d.toISOString(); }
  return new Date(Date.now() - Number(days) * 864e5).toISOString();
}

export function Empty({ children }: { children: ReactNode }) {
  return <p className="p-8 text-center font-tech text-xs uppercase opacity-60">{children}</p>;
}

export function Err({ children }: { children: ReactNode }) {
  return <p className="m-5 p-4 border-2 border-signal text-signal font-bold text-sm">{children}</p>;
}

/** A short-lived message after an action. */
export function useFlash() {
  const [msg, setMsg] = useState<string | null>(null);
  useEffect(() => { if (!msg) return; const t = window.setTimeout(() => setMsg(null), 4000); return () => window.clearTimeout(t); }, [msg]);
  const node = msg ? <div role="status" className="fixed z-[70] bottom-5 left-1/2 -translate-x-1/2 bg-ink text-concrete px-5 py-3 font-tech text-xs uppercase shadow-[4px_4px_0_#FF3300] max-w-[90vw]">{msg}</div> : null;
  return [node, setMsg] as const;
}
