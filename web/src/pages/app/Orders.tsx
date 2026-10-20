import { useEffect, useMemo, useState } from 'react';
import { Check, Copy, MessageCircle, X } from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { useMerchant } from '../../lib/merchant';
import { friendlyError } from '../../lib/auth';
import { naira } from '../../lib/money';
import { PageHead } from './AppLayout';
import { findOrders, ORDER_LIMIT, useCustomers, useOrders, type OrderRowDb } from './data';
import { filterCustomers, filterOrders, type OrderFilters } from '../../lib/listFilter';
import { FilterBar, NoMatch, Pick, useFilters, usePage } from './Filters';

const steps = [
  { key: 'paid', label: 'Paid' },
  { key: 'packaged', label: 'Packaged' },
  { key: 'dispatched', label: 'Waybill sent' },
  { key: 'arrived', label: 'At the park' },
  { key: 'delivered', label: 'Delivered' },
] as const;
const next: Record<string, string> = { paid: 'packaged', packaged: 'dispatched', dispatched: 'arrived', arrived: 'delivered' };
const filters = [
  { key: 'todo', label: 'To do', match: (s: string) => ['paid', 'packaged', 'dispatched', 'arrived'].includes(s) },
  { key: 'waiting', label: 'Waiting for payment', match: (s: string) => s === 'pending_payment' },
  { key: 'done', label: 'Delivered', match: (s: string) => s === 'delivered' },
  { key: 'problems', label: 'Refunds & expired', match: (s: string) => ['refund_due', 'refunded', 'expired', 'cancelled'].includes(s) },
];

const waPhone = (p: string) => p.replace(/[^\d]/g, '').replace(/^0/, '234');

export default function Orders() {
  const { current } = useMerchant();
  const { data, error, reload } = useOrders(current?.id);
  const [tab, setTab] = useState('todo');
  const [f, setF, clearF, filtered] = useFilters<OrderFilters>({ q: '', channel: '', since: '', sort: '' });
  const [older, setOlder] = useState<OrderRowDb[]>([]);
  const all = useMemo(() => {
    const seen = new Set((data ?? []).map((o) => o.id));
    return [...(data ?? []), ...older.filter((o) => !seen.has(o.id))];
  }, [data, older]);
  // A WRK- number from before the latest orders is fetched from the server.
  useEffect(() => {
    const ref = f.q.trim();
    if (!current || !/^wrk-[a-z0-9]{2,}/i.test(ref) || (data ?? []).length < ORDER_LIMIT) { setOlder([]); return; }
    let live = true;
    findOrders(current.id, ref).then((rows) => { if (live) setOlder(rows); });
    return () => { live = false; };
  }, [f.q, current, data]);
  const found = useMemo(() => filterOrders(all, f), [all, f]);
  // A search looks through every tab; the tab counts show where the matches are.
  const list = found.filter((o) => filters.find((x) => x.key === tab)!.match(o.status));
  const [page, more] = usePage(list, tab + JSON.stringify(f));

  return (
    <>
      <PageHead title="Orders" sub="Each step you tick shows on the buyer's tracking link." />
      <div className="flex overflow-x-auto border-beam-b label text-[10px]">
        {filters.map((t) => {
          const n = found.filter((o) => t.match(o.status)).length;
          return (
            <button key={t.key} onClick={() => setTab(t.key)}
              className={`px-5 py-3 border-r-2 border-ink whitespace-nowrap ${tab === t.key ? 'bg-ink text-concrete' : 'hover:bg-paper'}`}>
              {t.label} <span className="opacity-60">({n})</span>
            </button>
          );
        })}
      </div>
      {error && <p className="p-5 text-signal font-tech text-xs">{error}</p>}
      {all.length > 0 && (
        <FilterBar q={f.q} onQ={(q) => setF({ q })} placeholder="Search WRK- number, buyer, phone, item or waybill" shown={found.length} total={all.length} active={filtered} onClear={clearF}>
          <Pick label="Channel" value={f.channel} onChange={(channel) => setF({ channel })} options={[['', 'All channels'], ['web', 'Website'], ['whatsapp', 'WhatsApp']]} />
          <Pick label="Date" value={f.since} onChange={(since) => setF({ since })} options={[['', 'Any date'], ['today', 'Today'], ['7d', 'Last 7 days'], ['30d', 'Last 30 days']]} />
          <Pick label="Sort" value={f.sort} onChange={(sort) => setF({ sort })} options={[['', 'Newest first'], ['old', 'Oldest first'], ['big', 'Biggest first']]} />
        </FilterBar>
      )}
      {data && list.length === 0 && (filtered ? <NoMatch onClear={clearF} /> : <p className="p-5 font-tech text-xs uppercase opacity-60">Nothing here.</p>)}
      <ul>{page.map((o) => <OrderRow key={o.id} o={o} onChange={reload} />)}</ul>
      {more}
      {all.length >= ORDER_LIMIT && <p className="p-5 font-tech text-[10px] uppercase opacity-60">Showing your latest {ORDER_LIMIT} orders. Search finds a WRK- number from any date.</p>}
    </>
  );
}

function OrderRow({ o, onChange }: { o: OrderRowDb; onChange: () => void }) {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [courier, setCourier] = useState('');
  const [waybill, setWaybill] = useState('');
  const [copied, setCopied] = useState(false);
  const at = steps.findIndex((s) => s.key === o.status);
  const nextStep = next[o.status];
  const trackUrl = `${window.location.origin}/t/${o.tracking_token}`;
  const lastWaybill = [...o.order_events].reverse().find((e) => e.waybill_number);

  async function advance() {
    if (!supabase || !nextStep) return;
    if (nextStep === 'dispatched' && !waybill.trim()) { setErr('Enter the waybill number first.'); return; }
    setBusy(true); setErr(null);
    const { error } = await supabase.rpc('update_order_status', {
      p_order_id: o.id, p_status: nextStep, p_note: null,
      p_courier: nextStep === 'dispatched' ? courier.trim() || null : null,
      p_waybill: nextStep === 'dispatched' ? waybill.trim() : null,
    });
    setBusy(false);
    if (error) setErr(friendlyError(error.message)); else onChange();
  }

  const msg = `Hi ${o.customers?.name.split(' ')[0] ?? ''}, your order ${o.reference} is now "${steps[Math.max(at, 0)]?.label ?? o.status}". Track it here: ${trackUrl}`;
  return (
    <li className="grid lg:grid-cols-[1.3fr_2fr_auto] gap-4 lg:items-center p-5 border-b-2 border-ink">
      <div className="min-w-0">
        <p className="font-tech text-xs font-bold">{o.reference} <span className="opacity-50 font-normal">· {new Date(o.created_at).toLocaleString('en-NG', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}</span></p>
        <p className="font-semibold">{o.customers?.name ?? 'Buyer'} <span className="font-tech text-[10px] opacity-60">{o.customers?.phone}</span></p>
        <p className="font-tech text-[10px] uppercase opacity-60">{o.channel} · {naira(o.subtotal_kobo)}</p>
        <ul className="text-xs opacity-80 mt-1">
          {o.order_items.map((i, k) => (
            <li key={k}>{i.quantity} × {i.product_variants?.products?.name} · {i.product_variants?.label} @ {naira(i.unit_price_kobo)}{i.price_tier === 'wholesale' ? ' (wholesale)' : ''}</li>
          ))}
        </ul>
      </div>
      <div className="grid gap-2 min-w-0">
        {o.status === 'pending_payment' ? (
          <p className="font-tech text-xs uppercase border-2 border-dashed border-ink px-3 py-2 justify-self-start">Stock held · waiting for payment</p>
        ) : at >= 0 ? (
          <ol className="grid grid-cols-5 gap-1">
            {steps.map((s, i) => (
              <li key={s.key} className="grid gap-1">
                <span className={`h-2 ${i <= at ? 'bg-signal' : 'bg-ink/15'}`} />
                <span className={`font-tech text-[9px] uppercase ${i === at ? 'font-bold' : 'opacity-50'}`}>{s.label}</span>
              </li>
            ))}
          </ol>
        ) : (
          <p className="font-tech text-xs uppercase text-signal">{o.status.replace('_', ' ')}</p>
        )}
        {lastWaybill && <p className="font-tech text-[10px] uppercase">Waybill {lastWaybill.waybill_number}{lastWaybill.courier ? ` · ${lastWaybill.courier}` : ''}</p>}
        {nextStep === 'dispatched' && (
          <div className="grid grid-cols-2 gap-2">
            <input value={courier} onChange={(e) => setCourier(e.target.value)} placeholder="Courier (GIG, park name…)" aria-label="Courier" className="border-beam bg-paper px-3 py-2 font-tech text-xs min-w-0" />
            <input value={waybill} onChange={(e) => setWaybill(e.target.value)} placeholder="Waybill number" aria-label="Waybill number" className="border-beam bg-paper px-3 py-2 font-tech text-xs min-w-0" />
          </div>
        )}
        {err && <p role="alert" className="font-tech text-[10px] text-signal">{err}</p>}
      </div>
      <div className="flex flex-wrap gap-2 lg:justify-end">
        {nextStep && (
          <button disabled={busy} onClick={advance} className="bg-ink text-concrete px-4 py-2 label hover:bg-signal hover:text-white disabled:opacity-50 whitespace-nowrap">
            Mark {steps.find((s) => s.key === nextStep)!.label.toLowerCase()}
          </button>
        )}
        {o.status === 'delivered' && <span className="label text-[10px] flex items-center gap-1"><Check className="w-3 h-3" /> Done</span>}
        <button onClick={async () => { try { await navigator.clipboard.writeText(trackUrl); setCopied(true); setTimeout(() => setCopied(false), 1500); } catch { /* manual */ } }}
          className="border-beam px-3 py-2 label text-[10px] flex items-center gap-1 hover:bg-ink hover:text-concrete"><Copy className="w-3 h-3" /> {copied ? 'Copied' : 'Tracking link'}</button>
        {o.customers?.phone && (
          <a href={`https://wa.me/${waPhone(o.customers.phone)}?text=${encodeURIComponent(msg)}`} target="_blank" rel="noreferrer"
            className="border-beam px-3 py-2 label text-[10px] flex items-center gap-1 hover:bg-ink hover:text-concrete"><MessageCircle className="w-3 h-3" /> Tell buyer</a>
        )}
      </div>
    </li>
  );
}

export function Wholesalers() {
  const { current } = useMerchant();
  const { data, error, reload } = useCustomers(current?.id);
  const [busy, setBusy] = useState<string | null>(null);
  const [f, setF, clearF, filtered] = useFilters({ q: '' });
  const all = useMemo(() => data ?? [], [data]);
  const found = useMemo(() => filterCustomers(all, f.q), [all, f.q]);
  const pending = found.filter((c) => c.wholesale_status === 'pending');
  const approved = found.filter((c) => c.wholesale_status === 'approved');
  const [approvedPage, more] = usePage(approved, f.q);

  async function decide(id: string, approve: boolean) {
    if (!supabase) return;
    setBusy(id);
    await supabase.rpc('decide_wholesaler', { p_customer_id: id, p_approve: approve });
    setBusy(null); reload();
  }
  const registerUrl = current ? `${window.location.origin}/s/${current.slug}/wholesale` : '';

  return (
    <>
      <PageHead title="Wholesalers" sub="Approved buyers see wholesale prices at any quantity, even below your minimum.">
        <button onClick={() => navigator.clipboard?.writeText(registerUrl).catch(() => {})} className="border-beam px-4 py-2.5 label flex items-center gap-2 hover:bg-ink hover:text-concrete">
          <Copy className="w-4 h-4" /> Copy sign-up link for resellers
        </button>
      </PageHead>
      {error && <p className="p-5 text-signal font-tech text-xs">{error}</p>}
      {all.length > 0 && <FilterBar q={f.q} onQ={(q) => setF({ q })} placeholder="Search name, business or phone" shown={found.length} total={all.length} active={filtered} onClear={clearF} />}
      <section>
        <h2 className="px-5 pt-5 pb-2 label">Waiting for you ({pending.length})</h2>
        {pending.length === 0 && <p className="px-5 pb-5 font-tech text-xs uppercase opacity-60">{filtered ? 'No request matches.' : 'No requests. Share the sign-up link above with your resellers.'}</p>}
        <ul>
          {pending.map((c) => (
            <li key={c.id} className="flex flex-wrap justify-between items-center gap-4 p-5 border-b-2 border-ink">
              <div><p className="font-semibold">{c.business_name ?? c.name}</p><p className="font-tech text-[10px] uppercase opacity-60">{c.name} · {c.phone}</p></div>
              <div className="flex gap-2">
                <button disabled={busy === c.id} onClick={() => decide(c.id, true)} className="bg-signal text-white px-4 py-2 label flex items-center gap-1 hover:bg-ink hover:text-concrete"><Check className="w-3 h-3" /> Approve</button>
                <button disabled={busy === c.id} onClick={() => decide(c.id, false)} className="border-beam px-4 py-2 label flex items-center gap-1 hover:bg-ink hover:text-concrete"><X className="w-3 h-3" /> Decline</button>
              </div>
            </li>
          ))}
        </ul>
      </section>
      <section>
        <h2 className="px-5 pt-8 pb-2 label">Approved ({approved.length})</h2>
        <ul>
          {approvedPage.map((c) => (
            <li key={c.id} className="flex flex-wrap justify-between items-center gap-4 px-5 py-3 border-b-2 border-ink/20">
              <div><p className="font-semibold">{c.business_name ?? c.name}</p><p className="font-tech text-[10px] uppercase opacity-60">{c.name} · {c.phone}</p></div>
              <button disabled={busy === c.id} onClick={() => decide(c.id, false)} className="label text-[10px] underline">Remove wholesale</button>
            </li>
          ))}
        </ul>
        {more}
      </section>
    </>
  );
}
