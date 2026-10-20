import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Search, X } from 'lucide-react';

/**
 * Filters kept in the address bar (?q=hoops&stock=low), so they survive a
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
    <div className="border-beam-b p-3 lg:px-5 flex flex-wrap items-center gap-2 bg-concrete">
      <label className="flex items-center border-beam bg-paper flex-1 min-w-[200px]">
        <Search className="w-4 h-4 mx-3 shrink-0 opacity-60" aria-hidden />
        <input type="search" value={text} onChange={(e) => setText(e.target.value)} placeholder={placeholder} aria-label="Search"
          className="py-2.5 pr-3 font-tech text-sm w-full min-w-0 bg-paper" />
      </label>
      {children}
      <span className="font-tech text-[10px] uppercase opacity-70 whitespace-nowrap" role="status">{shown === total ? `${total}` : `${shown} of ${total}`}</span>
      {active && <button type="button" onClick={() => { setText(''); onClear(); }} className="label text-[10px] flex items-center gap-1 underline"><X className="w-3 h-3" /> Clear</button>}
    </div>
  );
}

export function Pick<T extends string>({ label, value, onChange, options }: {
  label: string; value: T; onChange: (v: T) => void; options: readonly (readonly [T, string])[];
}) {
  return (
    <select aria-label={label} value={value} onChange={(e) => onChange(e.target.value as T)}
      className={`border-beam px-3 py-2.5 font-tech text-xs uppercase max-w-[48%] sm:max-w-none ${value ? 'bg-ink text-concrete' : 'bg-paper'}`}>
      {options.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
    </select>
  );
}

/** Renders a long list 30 at a time. Starts again from the top when the filters change. */
export function usePage<T>(items: T[], resetKey: string, size = 30) {
  const [n, setN] = useState(size);
  useEffect(() => { setN(size); }, [resetKey, size]);
  const more = items.length > n
    ? <div className="p-5 flex justify-center"><button type="button" onClick={() => setN(n + size * 2)} className="border-beam px-6 py-3 label hover:bg-ink hover:text-concrete">Show more ({items.length - n} left)</button></div>
    : null;
  return [items.slice(0, n), more] as const;
}

export const NoMatch = ({ onClear }: { onClear: () => void }) => (
  <p className="p-5 font-tech text-xs uppercase opacity-70">Nothing matches. <button onClick={onClear} className="underline">Clear filters</button></p>
);
