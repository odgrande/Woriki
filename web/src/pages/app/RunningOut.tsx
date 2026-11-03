import { useEffect, useState } from 'react';
import { Copy, MessageCircle, Printer } from 'lucide-react';
import { supabase } from '../../lib/supabase';
import type { Forecast } from './MoneyAndStock';

/** The reorder list as plain text, for a supplier on WhatsApp or a note. */
export function reorderText(store: string, rows: Forecast[], day = new Date()) {
  const date = day.toLocaleDateString('en-NG', { day: 'numeric', month: 'short', year: 'numeric' });
  return [`Reorder list · ${store} · ${date}`, ...rows.map((r) => `• ${r.reorder} × ${r.product}${r.label ? ` (${r.label})` : ''}`)].join('\n');
}

/**
 * Stock → Running out: each item's sales speed over the last 28 days, how many days what is
 * left will last, and how many to reorder to cover the next 30 days. Free.
 */
export default function RunningOut({ merchantId, store, refreshKey }: { merchantId: string; store: string; refreshKey?: unknown }) {
  const [rows, setRows] = useState<Forecast[] | null>(null);
  const [all, setAll] = useState(false);
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    supabase?.rpc('stock_forecast', { p_merchant: merchantId }).then(({ data }) => setRows((data ?? []) as Forecast[]));
  }, [merchantId, refreshKey]);
  if (!rows || rows.length === 0) return <div id="running-out" className="scroll-mt-24" />;
  const soon = rows.filter((r) => r.days_left <= 14);
  const shown = all ? rows : soon.length ? soon : rows.slice(0, 5);
  const toOrder = rows.filter((r) => r.reorder > 0 && r.days_left <= 14);
  const text = reorderText(store, toOrder);
  return (
    <section id="running-out" className="p-5 lg:px-8 border-beam-b grid gap-3 scroll-mt-24 print:p-0">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <h2 className="label text-[11px]">Running out · at your sales speed of the last 28 days</h2>
        {rows.length > shown.length || all ? <button type="button" onClick={() => setAll((v) => !v)} className="label text-[10px] underline">{all ? 'Only the next two weeks' : `All ${rows.length} selling items`}</button> : null}
      </div>
      <ul className="grid sm:grid-cols-2 xl:grid-cols-3 gap-2">
        {shown.map((r) => (
          <li key={r.variant_id} className="border-2 border-ink bg-paper p-3 grid grid-cols-[minmax(0,1fr)_auto] gap-x-3 gap-y-0.5 items-baseline">
            <span className="font-bold truncate">{r.product}{r.label ? <span className="font-normal opacity-70"> · {r.label}</span> : null}</span>
            <span className={`font-extrabold tabular-nums ${r.days_left <= 7 ? 'text-signal' : ''}`}>{r.days_left === 0 ? 'Out' : `${r.days_left} day${r.days_left === 1 ? '' : 's'}`}</span>
            <span className="font-tech text-[10px] uppercase opacity-60 col-span-2">{r.available} left · {r.sold_28d} sold in 28 days{r.reorder > 0 ? ` · reorder ${r.reorder}` : ''}</span>
          </li>
        ))}
      </ul>
      {toOrder.length > 0 && (
        <div className="flex flex-wrap gap-2 items-center print:hidden">
          <span className="label text-[10px] mr-1">Reorder list ({toOrder.length}):</span>
          <a href={`https://wa.me/?text=${encodeURIComponent(text)}`} target="_blank" rel="noreferrer" className="btn py-2 flex items-center gap-2"><MessageCircle className="w-4 h-4" aria-hidden /> Send to my supplier</a>
          <button type="button" className="btn py-2 flex items-center gap-2" onClick={async () => { try { await navigator.clipboard.writeText(text); setCopied(true); window.setTimeout(() => setCopied(false), 2000); } catch { /* blocked */ } }}>
            <Copy className="w-4 h-4" aria-hidden /> {copied ? 'Copied' : 'Copy'}
          </button>
          <button type="button" className="btn py-2 flex items-center gap-2" onClick={() => {
            const w = window.open('', '_blank', 'width=600,height=700');
            if (!w) return;
            w.document.title = 'Reorder list';
            const pre = w.document.createElement('pre');
            pre.style.cssText = 'font:14px/1.6 monospace;padding:24px;white-space:pre-wrap';
            pre.textContent = text;
            w.document.body.appendChild(pre);
            w.print();
          }}><Printer className="w-4 h-4" aria-hidden /> Print</button>
        </div>
      )}
      <p className="muted">Enough to cover the next 30 days. Sales from your website, WhatsApp, stall and credit sales all count.</p>
    </section>
  );
}
