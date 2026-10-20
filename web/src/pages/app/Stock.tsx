import { useMemo, useState, type FormEvent } from 'react';
import { appPath } from '../../lib/demo';
import { filterVariants, type VariantFilters } from '../../lib/listFilter';
import { FilterBar, NoMatch, Pick, useFilters, usePage } from './Filters';
import { Link } from 'react-router-dom';
import { AlertTriangle, Plus } from 'lucide-react';
import { useMerchant } from '../../lib/merchant';
import { enqueue, flush } from '../../lib/offline';
import { naira } from '../../lib/money';
import { PageHead } from './AppLayout';
import { FREE_LIMITS } from '../../lib/plan';
import { useCustomers, useOrders, useProducts } from './data';

export function Today() {
  const { current } = useMerchant();
  const products = useProducts(current?.id);
  const orders = useOrders(current?.id);
  const customers = useCustomers(current?.id);
  const variants = (products.data ?? []).flatMap((p) => p.product_variants);
  const toPack = (orders.data ?? []).filter((o) => o.status === 'paid').length;
  const awaiting = (orders.data ?? []).filter((o) => o.status === 'pending_payment').length;
  const requests = (customers.data ?? []).filter((c) => c.wholesale_status === 'pending').length;
  const recount = variants.filter((v) => v.stock_on_hand < 0).length;
  const low = variants.filter((v) => v.stock_on_hand - v.stock_reserved > 0 && v.stock_on_hand - v.stock_reserved <= 5).length;
  const todaySales = (orders.data ?? []).filter((o) => ['paid', 'packaged', 'dispatched', 'arrived', 'delivered'].includes(o.status)
    && new Date(o.created_at).toDateString() === new Date().toDateString()).reduce((s, o) => s + o.subtotal_kobo, 0);

  if (products.data && products.data.length === 0) {
    return (
      <>
        <PageHead title="Today" />
        <div className="p-5 lg:p-10 max-w-xl grid gap-4">
          <p className="text-2xl font-extrabold uppercase tracking-tight">Add your first product to start selling.</p>
          <Link to={appPath('/app/products/new')} className="justify-self-start bg-signal text-white px-6 py-3 font-bold uppercase flex items-center gap-2"><Plus className="w-4 h-4" /> Add a product</Link>
        </div>
      </>
    );
  }

  return (
    <>
      <PageHead title="Today" sub={todaySales ? `${naira(todaySales)} paid today.` : 'No paid orders yet today.'} />
      <div className="grid grid-cols-2 xl:grid-cols-5 gap-0.5 bg-ink border-beam-b">
        <Tally label="Orders to pack" value={toPack} to="/app/orders" hot={toPack > 0} />
        <Tally label="Waiting for payment" value={awaiting} to="/app/orders" />
        <Tally label="Wholesaler requests" value={requests} to="/app/wholesalers" hot={requests > 0} />
        <Tally label="Running low" value={low} to="/app/stock?stock=low" />
        <Tally label="Items to recount" value={recount} to="/app/stock?stock=recount" hot={recount > 0} />
      </div>
      {current?.plan !== 'pro' && <Usage products={(products.data ?? []).length} ordersThisMonth={(orders.data ?? []).filter((o) => new Date(o.created_at).getMonth() === new Date().getMonth() && new Date(o.created_at).getFullYear() === new Date().getFullYear()).length} />}
    </>
  );
}

function Tally({ label, value, to, hot = false }: { label: string; value: number; to: string; hot?: boolean }) {
  return (
    <Link to={appPath(to)} className={`group p-5 flex flex-col gap-6 bg-concrete ${hot ? 'hover:bg-signal hover:text-white' : 'hover:bg-paper'}`}>
      <span className="label text-[10px]">{label}</span>
      <span className={`text-5xl font-extrabold tracking-tightest [font-variant-numeric:tabular-nums] ${hot && value > 0 ? 'text-signal group-hover:text-white' : ''}`}>{value}</span>
    </Link>
  );
}

type Move = 'sale' | 'restock' | 'count';

export function Stock() {
  const { current } = useMerchant();
  const { data, error, reload } = useProducts(current?.id);
  const [toast, setToast] = useState<string | null>(null);
  const rows = useMemo(() => (data ?? []).flatMap((p) => p.product_variants.map((v) => ({ ...v, product: p.name }))), [data]);
  const [sel, setSel] = useState('');
  const [kind, setKind] = useState<Move>('sale');
  const [qty, setQty] = useState('1');
  const [f, setF, clearF, filtered] = useFilters<VariantFilters>({ q: '', stock: '' });
  const shown = useMemo(() => filterVariants(rows, f), [rows, f]);
  const [page, more] = usePage(shown, JSON.stringify(f), 50);
  // The item picker follows the search, so a long catalogue stays short.
  const choices = filtered && shown.length > 0 ? shown : rows;
  const chosen = choices.find((r) => r.id === sel) ?? choices[0];

  const say = (m: string) => { setToast(m); window.setTimeout(() => setToast(null), 3000); };

  async function record(e: FormEvent) {
    e.preventDefault();
    if (!current) return;
    const v = chosen;
    const n = Number(qty);
    if (!v || !Number.isInteger(n) || n < 0 || (kind !== 'count' && n === 0)) { say('Enter a whole number of pieces.'); return; }
    const delta = kind === 'sale' ? -n : kind === 'restock' ? n : n - v.stock_on_hand;
    if (delta === 0) { say('That is already the count.'); return; }
    enqueue(current.id, {
      variant_id: v.id, delta, reason: kind === 'count' ? 'count' : kind, note: kind === 'sale' ? 'Sold at the stall' : null,
      label: `${v.product} · ${v.label}`,
    });
    const r = await flush(current.id);
    say(r.left > 0 ? `Saved on this phone. It will sync when you are back online.` : `Recorded. Website stock updated.`);
    setQty('1');
    reload();
  }

  return (
    <>
      <PageHead title="Stock" sub="One count per item. Website, WhatsApp and stall sales all come off it. Works without data: changes sync when you are back online.">
        <form onSubmit={record} className="flex flex-wrap gap-2 items-end">
          <label className="grid gap-1"><span className="label text-[10px]">Item</span>
            <select id="st-item" value={chosen?.id ?? ''} onChange={(e) => setSel(e.target.value)} className="border-beam bg-paper px-3 py-2 font-tech text-xs max-w-[220px]">
              {choices.map((r) => <option key={r.id} value={r.id}>{r.product} · {r.label}</option>)}
            </select>
          </label>
          <label className="grid gap-1"><span className="label text-[10px]">What happened</span>
            <select id="st-kind" value={kind} onChange={(e) => setKind(e.target.value as Move)} className="border-beam bg-paper px-3 py-2 font-tech text-xs">
              <option value="sale">Sold at the stall</option>
              <option value="restock">New stock arrived</option>
              <option value="count">I counted it: set to</option>
            </select>
          </label>
          <label className="grid gap-1"><span className="label text-[10px]">Pieces</span>
            <input id="st-qty" inputMode="numeric" value={qty} onChange={(e) => setQty(e.target.value.replace(/\D/g, ''))} className="border-beam bg-paper px-3 py-2 font-tech text-xs w-20" />
          </label>
          <button disabled={rows.length === 0} className="bg-ink text-concrete px-4 py-2.5 label hover:bg-signal hover:text-white disabled:opacity-40">Record</button>
        </form>
      </PageHead>
      {error && <p className="p-5 text-signal font-tech text-xs">{error}</p>}
      {data && rows.length === 0 && (
        <p className="p-5">No products yet. <Link to={appPath('/app/products/new')} className="underline font-bold">Add your first product</Link>.</p>
      )}
      {rows.length > 0 && (
        <FilterBar q={f.q} onQ={(q) => setF({ q })} placeholder="Search item, colour or SKU" shown={shown.length} total={rows.length} active={filtered} onClear={clearF}>
          <Pick label="Stock" value={f.stock} onChange={(stock) => setF({ stock })} options={[['', 'Any stock'], ['in', 'In stock'], ['low', 'Running low'], ['out', 'Sold out'], ['recount', 'Recount needed']]} />
        </FilterBar>
      )}
      {rows.length > 0 && shown.length === 0 && <NoMatch onClear={clearF} />}
      {shown.length > 0 && (
        <div className="overflow-x-auto">
          <table className="w-full text-sm min-w-[760px]">
            <thead className="label text-[10px] text-left bg-slab">
              <tr className="border-beam-b">
                {['Item', 'On hand', 'Held', 'Available', 'Price', 'Wholesale', 'Status'].map((h, i) => (
                  <th key={h} className={`px-4 py-3 font-normal ${i >= 1 && i <= 5 ? 'text-right' : ''}`}>{h}</th>
                ))}
              </tr>
            </thead>
            <tbody className="[font-variant-numeric:tabular-nums]">
              {page.map((v) => {
                const available = Math.max(v.stock_on_hand - v.stock_reserved, 0);
                const status = v.stock_on_hand < 0 ? 'Recount needed' : available === 0 ? 'Sold out' : available <= 5 ? 'Running low' : 'In stock';
                return (
                  <tr key={v.id} onClick={() => { setSel(v.id); window.scrollTo({ top: 0, behavior: 'smooth' }); document.getElementById('st-qty')?.focus({ preventScroll: true }); }}
                    title="Tap to record a sale or new stock for this item"
                    className={`border-b-2 border-ink last:border-b-0 hover:bg-paper cursor-pointer ${chosen?.id === v.id ? 'bg-paper outline outline-2 -outline-offset-2 outline-signal' : ''}`}>
                    <td className="px-4 py-3">
                      <span className="flex items-center gap-3">
                        <span className="w-5 h-5 border-2 border-ink shrink-0" style={{ background: v.swatch_hex ?? undefined }} aria-hidden />
                        <span><span className="font-semibold">{v.product}</span><span className="opacity-60"> · {v.label}</span><span className="block font-tech text-[10px] opacity-50">{v.sku}</span></span>
                      </span>
                    </td>
                    <td className={`px-4 py-3 text-right font-tech ${v.stock_on_hand < 0 ? 'text-signal font-bold' : ''}`}>{v.stock_on_hand}</td>
                    <td className="px-4 py-3 text-right font-tech opacity-70">{v.stock_reserved}</td>
                    <td className="px-4 py-3 text-right font-tech font-bold">{available}</td>
                    <td className="px-4 py-3 text-right font-tech">{naira(v.retail_price_kobo)}</td>
                    <td className="px-4 py-3 text-right font-tech">{naira(v.wholesale_price_kobo)}</td>
                    <td className="px-4 py-3">
                      <span className={`font-tech text-[10px] uppercase border-2 px-2 py-1 whitespace-nowrap inline-flex items-center gap-1 ${v.stock_on_hand < 0 ? 'bg-signal text-white border-signal' : available <= 5 ? 'border-ink' : 'border-ink/30 opacity-70'}`}>
                        {v.stock_on_hand < 0 && <AlertTriangle className="w-3 h-3" />}{status}
                      </span>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      {more}
      {toast && <div role="status" className="fixed bottom-4 left-1/2 -translate-x-1/2 bg-ink text-concrete px-5 py-3 font-tech text-xs uppercase max-w-[92vw] z-50">{toast}</div>}
    </>
  );
}

/** Free plan usage. Information only: nothing is blocked during early access. */
function Usage({ products, ordersThisMonth }: { products: number; ordersThisMonth: number }) {
  const bars = [
    { label: 'Products', used: products, max: FREE_LIMITS.products },
    { label: 'Orders this month', used: ordersThisMonth, max: FREE_LIMITS.ordersPerMonth },
  ];
  return (
    <section className="p-5 border-beam-b grid gap-3 max-w-3xl">
      <div className="flex flex-wrap justify-between gap-2 items-baseline">
        <h2 className="label">Free plan</h2>
        <Link to="/pricing" className="font-tech text-[10px] uppercase underline">See plans</Link>
      </div>
      <div className="grid sm:grid-cols-2 gap-4">
        {bars.map((b) => {
          const pct = Math.min(100, Math.round((b.used / b.max) * 100));
          return (
            <div key={b.label} className="grid gap-1">
              <div className="flex justify-between font-tech text-[10px] uppercase"><span>{b.label}</span><span>{b.used} of {b.max}</span></div>
              <div className="h-2 bg-ink/15"><div className={`h-2 ${pct >= 90 ? 'bg-signal' : 'bg-ink'}`} style={{ width: `${pct}%` }} /></div>
            </div>
          );
        })}
      </div>
      <p className="text-xs opacity-60">Everything is free during early access. We will tell you at least 30 days before any limit applies.</p>
    </section>
  );
}
