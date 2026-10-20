import { useMemo, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { appPath } from '../../lib/demo';
import { filterVariants, stockState, type VariantFilters } from '../../lib/listFilter';
import { FilterBar, NoMatch, Pick, useFilters, usePage } from './Filters';
import { useMerchant } from '../../lib/merchant';
import { enqueue, flush } from '../../lib/offline';
import { naira } from '../../lib/money';
import { PageHead } from './AppLayout';
import { useProducts } from './data';

type Move = 'sale' | 'restock' | 'count';
const MOVES: [Move, string][] = [['sale', 'Sold'], ['restock', 'Arrived'], ['count', 'Counted']];
const STATUS = { recount: 'Recount', out: 'Sold out', low: 'Low', in: '' } as const;

export function Stock() {
  const { current } = useMerchant();
  const { data, error, reload } = useProducts(current?.id);
  const [toast, setToast] = useState<string | null>(null);
  const rows = useMemo(() => (data ?? []).flatMap((p) => p.product_variants.map((v) => ({ ...v, product: p.name }))), [data]);
  const [open, setOpen] = useState<string | null>(null);
  const [f, setF, clearF, filtered] = useFilters<VariantFilters>({ q: '', stock: '' });
  const shown = useMemo(() => filterVariants(rows, f), [rows, f]);
  const [page, more] = usePage(shown, JSON.stringify(f), 50);

  const say = (m: string) => { setToast(m); window.setTimeout(() => setToast(null), 3000); };

  async function record(v: (typeof rows)[number], kind: Move, n: number) {
    if (!current) return;
    const delta = kind === 'sale' ? -n : kind === 'restock' ? n : n - v.stock_on_hand;
    if (delta === 0) { say('That is already the count.'); return; }
    enqueue(current.id, {
      variant_id: v.id, delta, reason: kind === 'count' ? 'count' : kind, note: kind === 'sale' ? 'Sold at the stall' : null,
      label: `${v.product} · ${v.label}`,
    });
    const r = await flush(current.id);
    say(r.left > 0 ? 'Saved on this phone. It syncs when you are back online.' : 'Saved. Your store is up to date.');
    setOpen(null);
    reload();
  }

  return (
    <>
      <PageHead title="Stock" sub="One count for website, WhatsApp and stall. Tap an item to record a sale or new stock." />
      {error && <p className="px-5 lg:px-8 text-signal text-sm">{error}</p>}
      {data && rows.length === 0 && (
        <p className="px-5 lg:px-8">No products yet. <Link to={appPath('/app/products/new')} className="underline font-semibold">Add your first product</Link>.</p>
      )}
      {rows.length > 0 && (
        <FilterBar q={f.q} onQ={(q) => setF({ q })} placeholder="Search stock" shown={shown.length} total={rows.length} active={filtered} onClear={clearF}>
          <Pick label="Stock" value={f.stock} onChange={(stock) => setF({ stock })} options={[['', 'Any stock'], ['in', 'In stock'], ['low', 'Running low'], ['out', 'Sold out'], ['recount', 'Recount']]} />
        </FilterBar>
      )}
      {rows.length > 0 && shown.length === 0 && <NoMatch onClear={clearF} />}
      {shown.length > 0 && (
        <div className="px-5 lg:px-8 pb-8">
          <div className="panel overflow-hidden">
            <div className="hidden sm:grid grid-cols-[1fr_90px_70px_100px_100px] gap-4 px-4 py-2.5 text-xs opacity-60 border-b border-ink/10">
              <span>Item</span><span className="text-right">Available</span><span className="text-right">Held</span><span className="text-right">Price</span><span className="text-right">Wholesale</span>
            </div>
            <ul className="divide-y divide-ink/10">
              {page.map((v) => {
                const available = Math.max(v.stock_on_hand - v.stock_reserved, 0);
                const s = stockState(v);
                return (
                  <li key={v.id}>
                    <button type="button" onClick={() => setOpen(open === v.id ? null : v.id)} aria-expanded={open === v.id}
                      className={`w-full text-left grid grid-cols-[1fr_auto] sm:grid-cols-[1fr_90px_70px_100px_100px] gap-4 items-center px-4 py-3 hover:bg-concrete ${open === v.id ? 'bg-concrete' : ''}`}>
                      <span className="flex items-center gap-3 min-w-0">
                        <span className="w-4 h-4 rounded-full border border-ink/20 shrink-0" style={{ background: v.swatch_hex ?? undefined }} aria-hidden />
                        <span className="min-w-0">
                          <span className="block truncate"><span className="font-semibold">{v.product}</span><span className="opacity-60"> · {v.label}</span></span>
                          <span className="block text-[11px] opacity-50">{v.sku}</span>
                        </span>
                      </span>
                      <span className="text-right tabular-nums">
                        <span className={`font-semibold ${s === 'recount' || s === 'out' ? 'text-signal' : ''}`}>{s === 'recount' ? v.stock_on_hand : available}</span>
                        {STATUS[s] && <span className={`block text-[11px] ${s === 'low' ? 'opacity-60' : 'text-signal'}`}>{STATUS[s]}</span>}
                      </span>
                      <span className="hidden sm:block text-right tabular-nums opacity-60">{v.stock_reserved || '—'}</span>
                      <span className="hidden sm:block text-right tabular-nums">{naira(v.retail_price_kobo)}</span>
                      <span className="hidden sm:block text-right tabular-nums opacity-70">{naira(v.wholesale_price_kobo)}</span>
                    </button>
                    {open === v.id && <Recorder onDone={(k, n) => record(v, k, n)} onCancel={() => setOpen(null)} onHand={v.stock_on_hand} />}
                  </li>
                );
              })}
            </ul>
          </div>
        </div>
      )}
      {more}
      {toast && <div role="status" className="fixed bottom-20 lg:bottom-6 left-1/2 -translate-x-1/2 bg-ink text-concrete px-5 py-3 text-sm max-w-[92vw] z-50 shadow-lg">{toast}</div>}
    </>
  );
}

/** Opens under a stock row: what happened, how many, save. */
function Recorder({ onDone, onCancel, onHand }: { onDone: (k: Move, n: number) => void; onCancel: () => void; onHand: number }) {
  const [kind, setKind] = useState<Move>('sale');
  const [qty, setQty] = useState(kind === 'count' ? String(onHand) : '1');
  const [err, setErr] = useState<string | null>(null);
  const submit = (e: FormEvent) => {
    e.preventDefault();
    const n = Number(qty);
    if (!Number.isInteger(n) || n < 0 || (kind !== 'count' && n === 0)) { setErr('Enter a whole number.'); return; }
    onDone(kind, n);
  };
  return (
    <form onSubmit={submit} className="px-4 pb-4 pt-1 bg-concrete flex flex-wrap items-center gap-2">
      <div className="flex border border-ink/20 bg-paper" role="radiogroup" aria-label="What happened">
        {MOVES.map(([k, label]) => (
          <button type="button" key={k} role="radio" aria-checked={kind === k} onClick={() => { setKind(k); if (k === 'count') setQty(String(Math.max(onHand, 0))); }}
            className={`px-3 py-2 text-sm ${kind === k ? 'bg-ink text-concrete font-semibold' : ''}`}>{label}</button>
        ))}
      </div>
      <input autoFocus inputMode="numeric" value={qty} onChange={(e) => setQty(e.target.value.replace(/\D/g, ''))} aria-label={kind === 'count' ? 'Pieces you counted' : 'Pieces'}
        className="field w-20 text-center" />
      <span className="muted">{kind === 'count' ? 'pieces counted' : 'pieces'}</span>
      <button className="btn btn-dark ml-auto">Save</button>
      <button type="button" onClick={onCancel} className="btn">Cancel</button>
      {err && <p role="alert" className="w-full text-xs text-signal">{err}</p>}
    </form>
  );
}
