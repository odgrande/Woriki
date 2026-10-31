import { createPortal } from 'react-dom';
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useSearchParams } from 'react-router-dom';
import { MoreHorizontal, Search, X } from 'lucide-react';

/**
 * Filters kept in the address bar (?q=earrings&stock=low), so they survive a
 * refresh and a filtered list can be bookmarked or shared with staff.
 */
export function useFilters<T extends Record<string, string>>(defaults: T): [T, (patch: Partial<T>) => void, () => void, boolean] {
  const [params, setParams] = useSearchParams();
  const values = useMemo(() => {
    const out = { ...defaults };
    for (const k of Object.keys(defaults) as (keyof T)[]) out[k] = (params.get(k as string) ?? defaults[k]) as T[keyof T];
    return out;
  }, [params]); // eslint-disable-line react-hooks/exhaustive-deps
  const set = (patch: Partial<T>) => {
    const next = new URLSearchParams(params);
    for (const [k, v] of Object.entries(patch)) { if (v) next.set(k, v as string); else next.delete(k); }
    setParams(next, { replace: true });
  };
  const clear = () => {
    const next = new URLSearchParams(params);
    for (const k of Object.keys(defaults)) next.delete(k);
    setParams(next, { replace: true });
  };
  const active = Object.keys(defaults).some((k) => values[k] !== defaults[k]);
  return [values, set, clear, active];
}

/** Search box, any selects, and "12 of 340 · Clear". */
export function FilterBar({ q, onQ, placeholder, shown, total, active, onClear, children }: {
  q: string; onQ: (q: string) => void; placeholder: string; shown: number; total: number;
  active: boolean; onClear: () => void; children?: ReactNode;
}) {
  // Typing stays instant; the list (and the address bar) follow a moment later.
  const [text, setText] = useState(q);
  useEffect(() => { setText(q); }, [q]);
  useEffect(() => {
    if (text === q) return;
    const id = window.setTimeout(() => onQ(text), 200);
    return () => window.clearTimeout(id);
  }, [text]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div className="px-5 lg:px-8 py-3 border-b-2 border-ink flex flex-wrap items-center gap-2">
      <label className="flex items-center border-2 border-ink bg-paper flex-1 min-w-[200px] focus-within:border-ink">
        <Search className="w-4 h-4 mx-3 shrink-0 opacity-60" aria-hidden />
        <input type="search" value={text} onChange={(e) => setText(e.target.value)} placeholder={placeholder} aria-label="Search"
          className="py-2.5 pr-3 font-tech text-sm w-full min-w-0 bg-paper outline-none" />
      </label>
      {children}
      <span className="font-tech text-[10px] uppercase opacity-60 whitespace-nowrap tabular-nums" role="status">{shown === total ? `${total}` : `${shown} of ${total}`}</span>
      {active && <button type="button" onClick={() => { setText(''); onClear(); }} className="label text-[10px] flex items-center gap-1 underline hover:text-signal"><X className="w-3 h-3" /> Clear</button>}
    </div>
  );
}

export function Pick<T extends string>({ label, value, onChange, options }: {
  label: string; value: T; onChange: (v: T) => void; options: readonly (readonly [T, string])[];
}) {
  return (
    <select aria-label={label} value={value} onChange={(e) => onChange(e.target.value as T)}
      className={`border-2 border-ink px-3 py-2.5 font-tech text-xs uppercase max-w-[48%] sm:max-w-none outline-none ${value ? 'bg-ink text-concrete' : 'bg-paper'}`}>
      {options.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
    </select>
  );
}

/** Renders a long list 30 at a time. Starts again from the top when the filters change. */
export function usePage<T>(items: T[], resetKey: string, size = 30) {
  const [n, setN] = useState(size);
  useEffect(() => { setN(size); }, [resetKey, size]);
  const more = items.length > n
    ? <div className="p-5 flex justify-center"><button type="button" onClick={() => setN(n + size * 2)} className="btn">Show more ({items.length - n} left)</button></div>
    : null;
  return [items.slice(0, n), more] as const;
}

export const NoMatch = ({ onClear }: { onClear: () => void }) => (
  <p className="px-5 lg:px-8 py-6 text-sm opacity-70">Nothing matches. <button onClick={onClear} className="underline">Clear filters</button></p>
);

/**
 * A small "⋯" menu. It opens in its own layer above the page, so cards,
 * tables and scroll areas never cover it; it opens upwards near the bottom
 * of the screen. Closes on outside click, Escape, scroll, or after choosing.
 */
export function Menu({ label, icon, wide = false, children }: { label: string; icon?: React.ReactNode; wide?: boolean; children: React.ReactNode }) {
  const [pos, setPos] = useState<{ top: number; left: number; up: boolean } | null>(null);
  const btn = useRef<HTMLButtonElement>(null);
  const box = useRef<HTMLDivElement>(null);
  const width = wide ? 256 : 224;

  const openMenu = () => {
    const r = btn.current!.getBoundingClientRect();
    const up = r.bottom + 260 > window.innerHeight && r.top > 260;
    setPos({ top: up ? r.top - 4 : r.bottom + 4, left: Math.max(8, Math.min(r.right - width, window.innerWidth - width - 8)), up });
  };
  useEffect(() => {
    if (!pos) return;
    const close = () => setPos(null);
    const off = (e: MouseEvent | KeyboardEvent) => {
      if (e instanceof KeyboardEvent) { if (e.key === 'Escape') close(); return; }
      const t = e.target as Node;
      if (!box.current?.contains(t) && !btn.current?.contains(t)) close();
    };
    document.addEventListener('mousedown', off); document.addEventListener('keydown', off);
    window.addEventListener('scroll', close, true); window.addEventListener('resize', close);
    return () => {
      document.removeEventListener('mousedown', off); document.removeEventListener('keydown', off);
      window.removeEventListener('scroll', close, true); window.removeEventListener('resize', close);
    };
  }, [pos]);

  // Render inside the nearest themed root so dark mode still applies.
  const host = btn.current?.closest('[data-theme]') ?? document.body;
  return (
    <>
      <button ref={btn} type="button" onClick={() => (pos ? setPos(null) : openMenu())} aria-expanded={!!pos} aria-haspopup="menu" aria-label={label} className={icon ? 'btn' : 'icon-btn'}>
        {icon ?? <MoreHorizontal className="w-4 h-4" />}
      </button>
      {pos && createPortal(
        <div ref={box} role="menu" onClick={() => setPos(null)}
          style={{ position: 'fixed', left: pos.left, width, ...(pos.up ? { bottom: window.innerHeight - pos.top } : { top: pos.top }) }}
          className="z-[60] bg-paper text-rebar border-2 border-ink shadow-[6px_6px_0_rgb(var(--c-ink))] py-1 text-sm
            [&>*]:flex [&>*]:w-full [&>*]:items-center [&>*]:gap-3 [&>*]:px-3 [&>*]:py-2.5 [&>*]:text-left [&>*:hover]:bg-concrete [&>*:disabled]:opacity-40">
          {children}
        </div>,
        host,
      )}
    </>
  );
}
