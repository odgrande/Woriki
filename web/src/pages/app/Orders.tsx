import { useEffect, useMemo, useState } from 'react';
import { Check, ChevronDown, Copy, MessageCircle, X } from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { useMerchant } from '../../lib/merchant';
import { friendlyError } from '../../lib/auth';
import { naira } from '../../lib/money';
import { PageHead } from './AppLayout';
import { findOrders, ORDER_LIMIT, useCustomers, useOrders, type OrderRowDb } from './data';
import { filterCustomers, filterOrders, type OrderFilters } from '../../lib/listFilter';
import { FilterBar, Menu, NoMatch, Pick, useFilters, usePage } from './Filters';

const steps = [
  { key: 'paid', label: 'Paid' },
  { key: 'packaged', label: 'Packed' },
  { key: 'dispatched', label: 'Sent' },
  { key: 'arrived', label: 'At the park' },
  { key: 'delivered', label: 'Delivered' },
] as const;
const next: Record<string, string> = { paid: 'packaged', packaged: 'dispatched', dispatched: 'arrived', arrived: 'delivered' };
const action: Record<string, string> = { packaged: 'Mark packed', dispatched: 'Mark sent', arrived: 'Mark at the park', delivered: 'Mark delivered' };
const filters = [
  { key: 'todo', label: 'To do', match: (s: string) => ['paid', 'packaged', 'dispatched', 'arrived'].includes(s) },
  { key: 'waiting', label: 'Unpaid', match: (s: string) => s === 'pending_payment' },
  { key: 'done', label: 'Delivered', match: (s: string) => s === 'delivered' },
  { key: 'problems', label: 'Refunds', match: (s: string) => ['refund_due', 'refunded', 'expired', 'cancelled'].includes(s) },
];
const OTHER: Record<string, string> = { pending_payment: 'Waiting for payment', refund_due: 'Refund due', refunded: 'Refunded', expired: 'Expired', cancelled: 'Cancelled' };

const waPhone = (p: string) => p.replace(/[^\d]/g, '').replace(/^0/, '234');
const when = (iso: string) => new Date(iso).toLocaleString('en-NG', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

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
      <PageHead title="Orders" sub="Every step you mark shows on the buyer's tracking link." />
      <div>
        <div className="flex overflow-x-auto no-scrollbar border-b-2 border-ink" role="tablist">
          {filters.map((t) => {
            const n = found.filter((o) => t.match(o.status)).length;
            return (
              <button key={t.key} role="tab" aria-selected={tab === t.key} onClick={() => setTab(t.key)}
                className={`px-5 py-3 border-r-2 border-ink label text-[10px] whitespace-nowrap ${tab === t.key ? 'bg-ink text-concrete' : 'hover:bg-paper'}`}>
                {t.label} <span className="tabular-nums opacity-60 ml-0.5">{n}</span>
              </button>
            );
          })}
        </div>
      </div>
      {error && <p className="px-5 lg:px-8 text-signal text-sm">{error}</p>}
      {all.length > 0 && (
        <FilterBar q={f.q} onQ={(q) => setF({ q })} placeholder="Search WRK-, buyer, phone, item or waybill" shown={found.length} total={all.length} active={filtered} onClear={clearF}>
          <Pick label="Channel" value={f.channel} onChange={(channel) => setF({ channel })} options={[['', 'All channels'], ['web', 'Website'], ['whatsapp', 'WhatsApp']]} />
          <Pick label="Date" value={f.since} onChange={(since) => setF({ since })} options={[['', 'Any date'], ['today', 'Today'], ['7d', '7 days'], ['30d', '30 days']]} />
          <Pick label="Sort" value={f.sort} onChange={(sort) => setF({ sort })} options={[['', 'Newest'], ['old', 'Oldest'], ['big', 'Biggest']]} />
        </FilterBar>
      )}
      {data && list.length === 0 && (filtered ? <NoMatch onClear={clearF} /> : <p className="px-5 lg:px-8 py-6 muted">Nothing here.</p>)}
      {page.length > 0 && (
        <div>
          <ul className="divide-y-2 divide-ink border-b-2 border-ink">{page.map((o) => <OrderRow key={o.id} o={o} onChange={reload} />)}</ul>
        </div>
      )}
      {more}
      {all.length >= ORDER_LIMIT && <p className="px-5 lg:px-8 pb-6 muted">Showing your latest {ORDER_LIMIT} orders. Search a WRK- number to find older ones.</p>}
    </>
  );
}

function OrderRow({ o, onChange }: { o: OrderRowDb; onChange: () => void }) {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [courier, setCourier] = useState('');
  const [waybill, setWaybill] = useState('');
  const [copied, setCopied] = useState(false);
  const [open, setOpen] = useState(false);
  const at = steps.findIndex((s) => s.key === o.status);
  const nextStep = next[o.status];
  const trackUrl = `${window.location.origin}/t/${o.tracking_token}`;
  const lastWaybill = [...o.order_events].reverse().find((e) => e.waybill_number);
  const pieces = o.order_items.reduce((s, i) => s + i.quantity, 0);
  const wholesale = o.order_items.some((i) => i.price_tier === 'wholesale');

  async function advance() {
    if (!supabase || !nextStep) return;
    if (nextStep === 'dispatched' && !waybill.trim()) { setOpen(true); setErr('Add the waybill number first.'); return; }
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
    <li>
      <div className="grid grid-cols-[1fr_auto] lg:grid-cols-[1.2fr_1fr_auto] gap-x-4 gap-y-2 items-center px-5 lg:px-8 py-4">
        <button type="button" onClick={() => setOpen(!open)} className="text-left min-w-0" aria-expanded={open}>
          <span className="flex items-center gap-2 min-w-0">
            <span className="font-semibold truncate">{o.customers?.name ?? 'Buyer'}</span>
            {wholesale && <span className="font-tech text-[9px] uppercase border-2 border-signal text-signal px-1.5 shrink-0">Wholesale</span>}
            <ChevronDown className={`w-3.5 h-3.5 opacity-40 shrink-0 transition-transform ${open ? 'rotate-180' : ''}`} />
          </span>
          <span className="block font-tech text-[10px] uppercase opacity-60 truncate">{o.reference} · {when(o.created_at)} · {o.channel === 'whatsapp' ? 'WhatsApp' : 'Website'}</span>
        </button>
        <div className="text-right lg:text-left lg:order-none">
          <p className="font-extrabold text-lg tracking-tight tabular-nums">{naira(o.subtotal_kobo)}</p>
          <p className="font-tech text-[10px] uppercase opacity-60">{pieces} piece{pieces === 1 ? '' : 's'}</p>
        </div>
        <div className="col-span-2 lg:col-span-1 flex items-center gap-2 sm:gap-3 lg:justify-end min-w-0">
          {at >= 0 ? (
            <span className="flex items-center gap-2 mr-auto lg:mr-0 min-w-0">
              <span className="flex gap-0.5" aria-hidden>{steps.map((s, i) => <span key={s.key} className={`w-2.5 sm:w-4 h-1 ${i <= at ? 'bg-signal' : 'bg-ink/15'}`} />)}</span>
              <span className="font-tech text-[10px] uppercase whitespace-nowrap truncate">{steps[at].label}</span>
            </span>
          ) : <span className={`text-xs mr-auto lg:mr-0 ${o.status === 'pending_payment' ? 'opacity-60' : 'text-signal font-semibold'}`}>{OTHER[o.status] ?? o.status}</span>}
          {nextStep && <button disabled={busy} onClick={advance} className="btn btn-dark py-1.5 px-3 whitespace-nowrap">{action[nextStep]}</button>}
          {o.status === 'delivered' && <Check className="w-4 h-4 text-signal" aria-label="Done" />}
          <Menu label={`More for ${o.reference}`}>
            <button onClick={async () => { try { await navigator.clipboard.writeText(trackUrl); setCopied(true); setTimeout(() => setCopied(false), 1500); } catch { /* manual */ } }}>
              <Copy className="w-4 h-4" /> {copied ? 'Copied' : 'Copy tracking link'}
            </button>
            {o.customers?.phone && <a href={`https://wa.me/${waPhone(o.customers.phone)}?text=${encodeURIComponent(msg)}`} target="_blank" rel="noreferrer"><MessageCircle className="w-4 h-4" /> Tell buyer on WhatsApp</a>}
          </Menu>
        </div>
      </div>
      {(open || nextStep === 'dispatched') && (
        <div className="px-5 lg:px-8 pb-4 grid gap-3 text-sm">
          {open && (
            <ul className="grid gap-1 opacity-80">
              {o.order_items.map((i, k) => (
                <li key={k} className="flex justify-between gap-4"><span>{i.quantity} × {i.product_variants?.products?.name} · {i.product_variants?.label}</span>
                  <span className="tabular-nums shrink-0">{naira(i.unit_price_kobo * i.quantity)}</span></li>
              ))}
              {o.customers?.phone && <li className="text-xs opacity-70 pt-1">{o.customers.phone}</li>}
              {lastWaybill && <li className="text-xs opacity-70">Waybill {lastWaybill.waybill_number}{lastWaybill.courier ? ` · ${lastWaybill.courier}` : ''}</li>}
            </ul>
          )}
          {nextStep === 'dispatched' && (
            <div className="grid sm:grid-cols-2 gap-2 max-w-lg">
              <input value={courier} onChange={(e) => setCourier(e.target.value)} placeholder="Courier or park (GIG, Ojota…)" aria-label="Courier" className="field" />
              <input value={waybill} onChange={(e) => setWaybill(e.target.value)} placeholder="Waybill number" aria-label="Waybill number" className="field" />
            </div>
          )}
          {err && <p role="alert" className="text-xs text-signal">{err}</p>}
        </div>
      )}
    </li>
  );
}

export function Wholesalers() {
  const { current } = useMerchant();
  const { data, error, reload } = useCustomers(current?.id);
  const [busy, setBusy] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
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
  const copy = async () => { try { await navigator.clipboard.writeText(registerUrl); setCopied(true); setTimeout(() => setCopied(false), 1500); } catch { /* manual */ } };

  return (
    <>
      <PageHead title="Wholesalers" sub="Approved buyers see wholesale prices on every order, even for a few pieces.">
        <button onClick={copy} className="btn">{copied ? <><Check className="w-4 h-4" /> Copied</> : <><Copy className="w-4 h-4" /> Copy sign-up link</>}</button>
      </PageHead>
      {error && <p className="px-5 lg:px-8 text-signal text-sm">{error}</p>}
      {all.length > 0 && <FilterBar q={f.q} onQ={(q) => setF({ q })} placeholder="Search name, business or phone" shown={found.length} total={all.length} active={filtered} onClear={clearF} />}
      <div className="grid">
        <section className="grid gap-2">
          <h2 className="px-5 lg:px-8 pt-6 pb-2 label text-[11px] border-b-2 border-ink">Waiting for you <span className="opacity-50 tabular-nums">{pending.length}</span></h2>
          {pending.length === 0
            ? <p className="muted">{filtered ? 'No request matches.' : 'No requests. Share the sign-up link with your resellers.'}</p>
            : (
              <ul className="divide-y-2 divide-ink border-b-2 border-ink">
                {pending.map((c) => (
                  <li key={c.id} className="flex flex-wrap justify-between items-center gap-3 px-5 lg:px-8 py-4">
                    <div className="min-w-0"><p className="font-semibold truncate">{c.business_name ?? c.name}</p><p className="font-tech text-[10px] uppercase opacity-60">{c.name} · {c.phone}</p></div>
                    <div className="flex gap-2">
                      <button disabled={busy === c.id} onClick={() => decide(c.id, true)} className="btn btn-accent py-1.5 px-3"><Check className="w-3.5 h-3.5" /> Approve</button>
                      <button disabled={busy === c.id} onClick={() => decide(c.id, false)} className="btn py-1.5 px-3"><X className="w-3.5 h-3.5" /> Decline</button>
                    </div>
                  </li>
                ))}
              </ul>
            )}
        </section>
        <section className="grid gap-2">
          <h2 className="px-5 lg:px-8 pt-8 pb-2 label text-[11px] border-b-2 border-ink">Approved <span className="opacity-50 tabular-nums">{approved.length}</span></h2>
          {approved.length > 0 && (
            <ul className="divide-y-2 divide-ink border-b-2 border-ink">
              {approvedPage.map((c) => (
                <li key={c.id} className="flex flex-wrap justify-between items-center gap-3 px-5 lg:px-8 py-4">
                  <div className="min-w-0"><p className="font-semibold truncate">{c.business_name ?? c.name}</p><p className="font-tech text-[10px] uppercase opacity-60">{c.name} · {c.phone}</p></div>
                  <button disabled={busy === c.id} onClick={() => decide(c.id, false)} className="font-tech text-[10px] uppercase opacity-60 hover:opacity-100 hover:text-signal">Remove wholesale</button>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
      {more}
    </>
  );
}
