import { useCallback, useEffect, useMemo, useState } from 'react';
import { BellRing, Camera, Check, ChevronDown, Copy, Download, Flag, MessageCircle, Package, Printer, Trash2, Truck, Undo2, X, MessagesSquare } from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { useMerchant } from '../../lib/merchant';
import { friendlyError } from '../../lib/auth';
import { naira } from '../../lib/money';
import { toCsv } from '../../lib/importers';
import { has } from '../../lib/plan';
import { Link } from 'react-router-dom';
import { nairaExact } from '../../lib/money';
import { waLink as wa } from '../../lib/whatsapp';
import { PageHead } from './AppLayout';
import { findOrders, ORDER_LIMIT, useCustomers, useOrders, type OrderRowDb } from './data';
import { filterCustomers, filterOrders, type OrderFilters } from '../../lib/listFilter';
import { FilterBar, Menu, NoMatch, Pick, useFilters, usePage } from './Filters';
import { orderUpdate, saveWaLang, savedWaLang, waLink, WA_LANGS, type WaLang } from '../../lib/whatsapp';
import { TestChip } from '../../components/TestMode';

const steps = [
  { key: 'paid', label: 'Paid' },
  { key: 'packaged', label: 'Packed' },
  { key: 'dispatched', label: 'Sent' },
  { key: 'arrived', label: 'At the park' },
  { key: 'delivered', label: 'Delivered' },
] as const;
const next: Record<string, string> = { paid: 'packaged', packaged: 'dispatched', dispatched: 'arrived', arrived: 'delivered' };
const action: Record<string, string> = { packaged: 'Mark packed', dispatched: 'Mark sent', arrived: 'Mark at the park', delivered: 'Mark delivered' };
// A WhatsApp order paid to the store directly waits for the store, so it is on the To do list.
const waitingForStore = (o: { status: string; pay_route?: string }) => o.status === 'pending_payment' && o.pay_route === 'direct';
const filters = [
  { key: 'todo', label: 'To do', match: (o: OrderRowDb) => ['paid', 'packaged', 'dispatched', 'arrived'].includes(o.status) || waitingForStore(o) },
  { key: 'waiting', label: 'Unpaid', match: (o: OrderRowDb) => o.status === 'pending_payment' && !waitingForStore(o) },
  { key: 'done', label: 'Delivered', match: (o: OrderRowDb) => o.status === 'delivered' },
  { key: 'problems', label: 'Refunds', match: (o: OrderRowDb) => ['refund_due', 'refunded', 'expired', 'cancelled'].includes(o.status) },
];
const OTHER: Record<string, string> = { pending_payment: 'Waiting for payment', refund_due: 'Refund due', refunded: 'Refunded', expired: 'Expired', cancelled: 'Cancelled' };

const when = (iso: string) => new Date(iso).toLocaleString('en-NG', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
const where = (o: OrderRowDb) => o.delivery?.method === 'pickup' ? `Pickup · ${o.delivery.pickup ?? ''}`
  : o.delivery?.method === 'park' ? `Bus park · ${[o.delivery.park, o.delivery.city].filter(Boolean).join(', ')}`
  : o.delivery?.city ? `${o.delivery.city}${o.delivery.state ? `, ${o.delivery.state}` : ''}` : null;

export default function Orders() {
  const { current } = useMerchant();
  const { data, error, reload } = useOrders(current?.id);
  const [tab, setTab] = useState(() => new URLSearchParams(window.location.search).get('tab') === 'credit' ? 'credit' : 'todo');
  const credit = useCredit(current?.id);
  const [f, setF, clearF, filtered] = useFilters<OrderFilters>({ q: '', channel: '', since: '', sort: '' });
  const [older, setOlder] = useState<OrderRowDb[]>([]);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [bulk, setBulk] = useState<string | null>(null);
  const [shipping, setShipping] = useState(false);
  const pro = has(current?.plan, 'bulk_orders');
  // Unpaid orders per buyer phone: a second one may be a mistake (a WhatsApp order and a store order).
  const unpaidByPhone = useMemo(() => {
    const m = new Map<string, number>();
    for (const o of data ?? []) if (o.status === 'pending_payment' && o.customers?.phone) m.set(o.customers.phone, (m.get(o.customers.phone) ?? 0) + 1);
    return m;
  }, [data]);
  const [flags, setFlags] = useState<Record<string, string>>({});
  const [checks, setChecks] = useState<Record<string, CourierCheckRow>>({});
  const loadFlags = useCallback(() => {
    if (!current || !supabase) return;
    supabase.from('reports').select('order_id, kind, status, admin_note').eq('merchant_id', current.id).in('kind', ['buyer', 'courier']).order('created_at').limit(2000)
      .then(({ data: r }) => {
        const rows = ((r ?? []) as ({ order_id: string; kind: string } & CourierCheckRow)[]).filter((x) => x.order_id);
        setFlags(Object.fromEntries(rows.filter((x) => x.kind === 'buyer').map((x) => [x.order_id, x.status])));
        setChecks(Object.fromEntries(rows.filter((x) => x.kind === 'courier').map((x) => [x.order_id, { status: x.status, admin_note: x.admin_note }])));
      });
  }, [current]);
  useEffect(() => { loadFlags(); }, [loadFlags]);
  useEffect(() => {
    if (!current || !supabase) return;
    supabase.rpc('shipping_status', { p_merchant: current.id }).then(({ data: s }) => setShipping(((s as unknown[]) ?? []).length > 0));
  }, [current]);
  const all = useMemo(() => {
    const seen = new Set((data ?? []).map((o) => o.id));
    return [...(data ?? []), ...older.filter((o) => !seen.has(o.id))];
  }, [data, older]);
  // A WRK- number from before the loaded orders is fetched from the server.
  useEffect(() => {
    const ref = f.q.trim();
    if (!current || !/^wrk-[a-z0-9]{2,}/i.test(ref)) { setOlder([]); return; }
    let live = true;
    findOrders(current.id, ref).then((rows) => { if (live) setOlder(rows); });
    return () => { live = false; };
  }, [f.q, current]);
  const found = useMemo(() => filterOrders(all, f), [all, f]);
  // A search looks through every tab; the tab counts show where the matches are.
  // The Credit tab lists credit sales (invoices), not orders.
  const list = tab === 'credit' ? [] : found.filter((o) => filters.find((x) => x.key === tab)!.match(o));
  const [page, more] = usePage(list, tab + JSON.stringify(f));
  useEffect(() => { setPicked(new Set()); }, [tab, f]);

  const chosen = list.filter((o) => picked.has(o.id));
  const toggle = (id: string) => setPicked((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const allOnPage = page.length > 0 && page.every((o) => picked.has(o.id));
  const print = (kind: 'packing' | 'receipt') => window.open(`/app/print?kind=${kind}&orders=${chosen.map((o) => o.id).join(',')}`, '_blank', 'noopener');

  // Mark many paid orders packed in one go (each one is still checked by the database).
  async function packAll() {
    if (!supabase) return;
    const todo = chosen.filter((o) => o.status === 'paid');
    setBulk(`Packing ${todo.length}…`);
    let ok = 0;
    for (const o of todo) {
      const { error: e } = await supabase.rpc('update_order_status', { p_order_id: o.id, p_status: 'packaged', p_note: null, p_courier: null, p_waybill: null });
      if (!e) ok++;
    }
    setBulk(`${ok} marked packed.`); setPicked(new Set()); reload();
    setTimeout(() => setBulk(null), 3000);
  }
  // Book the cheapest courier for every selected paid delivery order, one after another.
  const canShip = (o: OrderRowDb) => ['paid', 'packaged'].includes(o.status) && !o.courier_order_id && (o.delivery as { method?: string } | null)?.method === 'delivery';
  async function shipAll() {
    if (!supabase) return;
    const todo = chosen.filter(canShip);
    let ok = 0;
    const failed: string[] = [];
    for (const [i, o] of todo.entries()) {
      setBulk(`Booking couriers ${i + 1} of ${todo.length}…`);
      const { error: e } = await supabase.functions.invoke('shipping', { body: { action: 'auto', order_id: o.id } });
      if (e) failed.push(o.reference); else ok++;
    }
    setBulk(`${ok} booked.${failed.length ? ` Not booked: ${failed.slice(0, 5).join(', ')}${failed.length > 5 ? '…' : ''}. Open them to see why.` : ''}`);
    setPicked(new Set()); reload();
    setTimeout(() => setBulk(null), 8000);
  }
  function exportCsv() {
    const rows: (string | number)[][] = [['Order', 'Date', 'Status', 'Buyer', 'Phone', 'Channel', 'Delivery', 'Address', 'Items', 'Pieces', 'Total (NGN)', 'Courier', 'Waybill']];
    for (const o of (chosen.length ? chosen : list)) {
      const wb = [...o.order_events].reverse().find((e) => e.waybill_number);
      rows.push([o.reference, o.created_at.slice(0, 16).replace('T', ' '), o.status, o.customers?.name ?? '', o.customers?.phone ?? '', o.channel,
        o.delivery?.method ?? '', [o.delivery?.park ? `${o.delivery.park}${o.delivery.company ? ` (${o.delivery.company})` : ''}` : o.delivery?.address, o.delivery?.city, o.delivery?.state].filter(Boolean).join(', ') || o.delivery?.pickup || '',
        o.order_items.map((i) => `${i.quantity} x ${i.product_variants?.products?.name} ${i.product_variants?.label}`).join('; '),
        o.order_items.reduce((s, i) => s + i.quantity, 0), (o.subtotal_kobo / 100).toFixed(2), wb?.courier ?? '', wb?.waybill_number ?? '']);
    }
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([toCsv(rows)], { type: 'text/csv;charset=utf-8' }));
    a.download = `orders-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }

  return (
    <>
      <PageHead title="Orders" sub="Every step shows on the buyer's tracking link. Tick orders to pack, print or export many at once.">
        <button onClick={exportCsv} disabled={list.length === 0} className="btn"><Download className="w-4 h-4" /> Export</button>
      </PageHead>
      <div className="flex overflow-x-auto no-scrollbar border-b-2 border-ink" role="tablist">
        {filters.map((t) => {
          const n = found.filter((o) => t.match(o)).length;
          return (
            <button key={t.key} role="tab" aria-selected={tab === t.key} onClick={() => setTab(t.key)}
              className={`px-5 py-3 border-r-2 border-ink label text-[10px] whitespace-nowrap ${tab === t.key ? 'bg-ink text-concrete' : 'hover:bg-paper'}`}>
              {t.label} <span className="tabular-nums opacity-60 ml-0.5">{n}</span>
            </button>
          );
        })}
        <button role="tab" aria-selected={tab === 'credit'} onClick={() => setTab('credit')}
          className={`px-5 py-3 border-r-2 border-ink label text-[10px] whitespace-nowrap ${tab === 'credit' ? 'bg-signal text-white' : 'hover:bg-paper'}`}>
          Credit · unpaid <span className="tabular-nums opacity-70 ml-0.5">{credit.rows?.length ?? 0}</span>
        </button>
      </div>
      {error && <p className="px-5 lg:px-8 text-signal text-sm">{error}</p>}
      {all.length > 0 && (
        <FilterBar q={f.q} onQ={(q) => setF({ q })} placeholder="Search WRK-, buyer, phone, item or waybill" shown={found.length} total={all.length} active={filtered} onClear={clearF}>
          <Pick label="Channel" value={f.channel} onChange={(channel) => setF({ channel })} options={[['', 'All channels'], ['web', 'Website'], ['whatsapp', 'WhatsApp']]} />
          <Pick label="Date" value={f.since} onChange={(since) => setF({ since })} options={[['', 'Any date'], ['today', 'Today'], ['7d', '7 days'], ['30d', '30 days']]} />
          <Pick label="Sort" value={f.sort} onChange={(sort) => setF({ sort })} options={[['', 'Newest'], ['old', 'Oldest'], ['big', 'Biggest']]} />
        </FilterBar>
      )}
      {tab !== 'credit' && page.length > 0 && (
        <div className="px-5 lg:px-8 py-2.5 border-b-2 border-ink flex flex-wrap items-center gap-3 bg-slab">
          <label className="flex items-center gap-2 label text-[10px]">
            <input type="checkbox" checked={allOnPage} onChange={() => setPicked(allOnPage ? new Set() : new Set(page.map((o) => o.id)))} className="w-4 h-4 accent-[#FF3300]" />
            {chosen.length ? `${chosen.length} selected` : 'Select all'}
          </label>
          {chosen.length > 0 && !pro && <span className="muted">Bulk pack, print and export come with <Link to="/pricing" className="underline">Pro</Link>. Single orders: use each order's menu.</span>}
          {chosen.length > 0 && pro && (
            <div className="flex flex-wrap gap-2">
              {chosen.some((o) => o.status === 'paid') && <button onClick={packAll} disabled={!!bulk} className="btn btn-dark py-1.5 px-3"><Package className="w-3.5 h-3.5" /> Mark packed</button>}
              {shipping && chosen.some(canShip) && <button onClick={shipAll} disabled={!!bulk} className="btn btn-dark py-1.5 px-3"><Truck className="w-3.5 h-3.5" /> Book couriers ({chosen.filter(canShip).length})</button>}
              <button onClick={() => print('packing')} className="btn py-1.5 px-3"><Printer className="w-3.5 h-3.5" /> Packing slips</button>
              <button onClick={() => print('receipt')} className="btn py-1.5 px-3"><Printer className="w-3.5 h-3.5" /> Receipts</button>
              <button onClick={exportCsv} className="btn py-1.5 px-3"><Download className="w-3.5 h-3.5" /> CSV</button>
            </div>
          )}
          {bulk && <span role="status" className="muted">{bulk}</span>}
        </div>
      )}
      {tab === 'credit' && <CreditList rows={credit.rows} onChange={credit.reload} />}
      {tab !== 'credit' && data && list.length === 0 && (filtered ? <NoMatch onClear={clearF} /> : <Empty tab={tab} credit={credit.rows?.length ?? 0} onCredit={() => setTab('credit')} />)}
      {tab !== 'credit' && page.length > 0 && (
        <ul className="divide-y-2 divide-ink border-b-2 border-ink">
          {page.map((o) => <OrderRow key={o.id} o={o} onChange={reload} picked={picked.has(o.id)} onPick={() => toggle(o.id)} shipping={shipping} flag={flags[o.id]} check={checks[o.id]} onFlagged={loadFlags}
            twins={o.status === 'pending_payment' && o.customers?.phone ? (unpaidByPhone.get(o.customers.phone) ?? 1) - 1 : 0} />)}
        </ul>
      )}
      {more}
      {(data?.length ?? 0) >= ORDER_LIMIT && <p className="px-5 lg:px-8 py-4 muted">All open orders are here. Older finished orders: search their WRK- number.</p>}
    </>
  );
}

type Rate = { courier_id: string; service_code: string; name: string; image?: string; fee_kobo: number; eta?: string };

type CourierCheckRow = { status: string; admin_note: string | null };
/** No courier news for this long after packing: offer to have Woriki check. */
const QUIET_MS = 48 * 3600_000;

function OrderRow({ o, onChange, picked, onPick, shipping, flag, check, onFlagged, twins = 0 }: { twins?: number; o: OrderRowDb; onChange: () => void; picked: boolean; onPick: () => void; shipping: boolean; flag?: string; check?: CourierCheckRow; onFlagged: () => void }) {
  const [flagging, setFlagging] = useState(false);
  const [checking, setChecking] = useState(false);
  // After a step: the one-tap WhatsApp message for the buyer, until sent or closed.
  const [nudge, setNudge] = useState<string | null>(null);
  const [lang, setLang] = useState<WaLang>(savedWaLang);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [courier, setCourier] = useState('');
  const [waybill, setWaybill] = useState('');
  const [copied, setCopied] = useState(false);
  const [open, setOpen] = useState(false);
  const [rates, setRates] = useState<{ token: string; list: Rate[]; cheapest?: string; fastest?: string } | null>(null);
  const [deleting, setDeleting] = useState(false);
  const { current } = useMerchant();
  // Only the owner, and only orders that were never paid: paid orders are the store's sales record.
  const canDelete = current?.role === 'owner' && ['pending_payment', 'cancelled', 'expired'].includes(o.status);
  const at = steps.findIndex((s) => s.key === o.status);
  const nextStep = next[o.status];
  const trackUrl = `${window.location.origin}/t/${o.tracking_token}`;
  const lastWaybill = [...o.order_events].reverse().find((e) => e.waybill_number);
  const pieces = o.order_items.reduce((s, i) => s + i.quantity, 0);
  const wholesale = o.order_items.some((i) => i.price_tier === 'wholesale');
  const canBook = shipping && o.delivery_by !== 'woriki' && !o.courier_order_id && ['paid', 'packaged'].includes(o.status) && o.delivery?.method === 'delivery';
  // Woriki Delivery whose automatic booking did not go through: book the courier the buyer paid for.
  const retryWoriki = o.delivery_by === 'woriki' && !o.courier_order_id && ['paid', 'packaged'].includes(o.status);
  const place = where(o);
  // A WhatsApp order the buyer pays to the store: confirm the money, or decline.
  const direct = waitingForStore(o);
  // What the buyer pays: the agreed total, nothing added.
  const due = Number(o.subtotal_kobo) + Number(o.delivery_fee_kobo ?? 0);
  // "Sent" tapped by mistake: undo within 48 hours, for goods the store sends itself.
  const sentAt = o.status === 'dispatched' ? [...o.order_events].reverse().find((e) => e.status === 'dispatched')?.created_at : undefined;
  const canUndoSent = o.status === 'dispatched' && !o.courier_order_id && (!sentAt || Date.now() - Date.parse(sentAt) < 48 * 3600_000);
  async function undoSent() {
    if (!supabase || busy) return;
    setBusy(true); setErr(null);
    const { error } = await supabase.rpc('undo_sent', { p_order_id: o.id });
    setBusy(false);
    if (error) { setErr(error.message.includes('too_late') ? 'Sent more than 48 hours ago, so it stays sent. Ask Woriki if this is wrong.' : error.message.includes('courier_booked') ? 'A courier is booked, so its own updates move this order.' : friendlyError(error.message)); setOpen(true); }
    else { setNote('Undone. It is back to waiting to be sent, and the waybill photo is off the buyer’s page.'); onChange(); }
  }
  const [declining, setDeclining] = useState(false);
  const [declineWhy, setDeclineWhy] = useState('');
  const [note, setNote] = useState<string | null>(null);
  // Once a courier is booked only its updates move the order; if it goes quiet, Woriki checks.
  const checkingNow = check?.status === 'open' || check?.status === 'reviewing';
  const canCheck = Boolean(o.courier_order_id) && ['paid', 'packaged', 'dispatched', 'arrived'].includes(o.status) && !checkingNow;
  const lastNews = o.order_events.reduce((t, e) => Math.max(t, Date.parse(e.created_at) || 0), 0);
  const quiet = canCheck && o.status !== 'paid' && lastNews > 0 && Date.now() - lastNews > QUIET_MS;

  async function advance() {
    if (!supabase || !nextStep) return;
    if (nextStep === 'dispatched' && !waybill.trim()) { setOpen(true); setErr(canBook ? 'Book a courier, or type the waybill yourself.' : 'Add the waybill number first.'); return; }
    setBusy(true); setErr(null);
    const { error } = await supabase.rpc('update_order_status', {
      p_order_id: o.id, p_status: nextStep, p_note: null,
      p_courier: nextStep === 'dispatched' ? courier.trim() || null : null,
      p_waybill: nextStep === 'dispatched' ? waybill.trim() : null,
    });
    setBusy(false);
    if (error) setErr(friendlyError(error.message)); else { if (o.customers?.phone) setNudge(nextStep); onChange(); }
  }
  // Fake "transfer successful" screenshots are the commonest trick: the seller confirms only
  // after seeing the money in their own bank app, and can undo for 15 minutes before a courier is booked.
  // Opened from the Bank alert page (?pay=<order id>): the money check opens by itself.
  const [confirming, setConfirming] = useState(() => direct && new URLSearchParams(window.location.search).get('pay') === o.id);
  const [undoing, setUndoing] = useState(false);
  const [undoWhy, setUndoWhy] = useState('');
  const [courierCancelled, setCourierCancelled] = useState(false);
  const paidDirect = o.pay_route === 'direct' && ['paid', 'packaged'].includes(o.status);
  const bookingAt = o.auto_book_at && Date.parse(o.auto_book_at) > Date.now() ? o.auto_book_at : null;
  async function received() {
    setBusy(true); setErr(null); setNote(null);
    try {
      const r = await call({ action: 'received', order_id: o.id });
      setNote(r?.scheduled
        ? `Payment recorded and the pieces taken off stock. The courier is booked at ${new Date(r.scheduled).toLocaleTimeString('en-NG', { hour: '2-digit', minute: '2-digit' })}: if the money is not really in your account, tap Undo before then.`
        : 'Payment recorded and the pieces taken off stock. If the money is not really in your account, use Undo in this order’s menu.');
      setConfirming(false);
      if (o.customers?.phone) setNudge('paid');
      onChange();
    } catch (x) { setErr((x as Error).message); setOpen(true); }
    setBusy(false);
  }
  async function undoPayment() {
    if (!supabase) return;
    setBusy(true); setErr(null);
    const { error } = await supabase.rpc('undo_direct_payment', { p_order_id: o.id, p_reason: undoWhy.trim() || null, p_courier_cancelled: courierCancelled });
    setBusy(false);
    if (error) {
      if (error.message.includes('courier_booked')) onChange(); // shows the cancel-the-courier step
      setErr(error.message.includes('courier_booked') ? 'A courier is already booked for this order. Cancel it first in your Shipbubble account (or call the courier) before they pick it up, then tick the box and undo.'
        : error.message.includes('too_late_to_undo') ? 'This order has already left with the courier. Call the courier now, and flag the buyer to Woriki.'
        : error.message.includes('courier_booking') ? 'A courier is being booked for this order right now. Wait a minute, then cancel it with the courier and undo.'
        : error.message.includes('invoice_sale') ? 'This sale came from a paid invoice. Mark the invoice instead, from Invoices.' : friendlyError(error.message));
      return;
    }
    setUndoing(false); setUndoWhy(''); setCourierCancelled(false);
    setNote('Undone. The pieces are back in stock and held, and the order is waiting for payment again. Do not send anything until the money is in your own bank app. Flag the buyer so Woriki can warn others.');
    setFlagging(true);
    onChange();
  }
  async function undoPacked() {
    if (!supabase || busy) return;
    if (!window.confirm(`Undo packed for ${o.reference}? It goes back to paid, waiting to be packed.`)) return;
    setBusy(true); setErr(null);
    const { error } = await supabase.rpc('undo_packed', { p_order_id: o.id });
    setBusy(false);
    if (error) { setErr(error.message.includes('courier_booked') ? 'A courier is already booked, so it stays packed. Cancel the courier first if this was a mistake.' : friendlyError(error.message)); setOpen(true); }
    else onChange();
  }
  async function call(body: Record<string, unknown>) {
    const { data, error } = await supabase!.functions.invoke('shipping', { body });
    if (error) {
      let m = 'The courier service did not answer. Try again.';
      try { const b = await (error as { context?: Response }).context?.json(); if (b?.error) m = b.error; } catch { /* keep */ }
      throw new Error(m);
    }
    return data;
  }
  async function getRates() {
    setBusy(true); setErr(null); setOpen(true);
    try {
      const r = await call({ action: 'rates', order_id: o.id });
      setRates({ token: r.request_token, list: r.couriers, cheapest: r.cheapest, fastest: r.fastest });
    } catch (e) { setErr((e as Error).message); }
    setBusy(false);
  }
  async function book(rate: Rate) {
    if (!rates) return;
    setBusy(true); setErr(null);
    try { await call({ action: 'book', order_id: o.id, request_token: rates.token, courier_id: rate.courier_id, service_code: rate.service_code }); setRates(null); onChange(); }
    catch (e) { setErr((e as Error).message); }
    setBusy(false);
  }

  const msg = orderUpdate({ ...o, courier: lastWaybill?.courier ?? null, waybill: lastWaybill?.waybill_number ?? null },
    { name: current?.name ?? '', slug: current?.slug ?? '' }, window.location.origin, lang);
  const first = (o.customers?.name ?? '').trim().split(/\s+/)[0] || 'the buyer';
  // The store's reply to a WhatsApp order: the total, how to pay, and the tracking link.
  const payMsg = `Hi ${first === 'the buyer' ? '' : first}, thank you for your order ${o.reference} from ${current?.name ?? ''}: ${naira(due)}.\n\nAmount to pay: ${naira(due)}.\n${current?.pay_note ? `Pay to: ${current.pay_note}` : 'We will send our account details here.'}\n\nTrack your order: ${trackUrl}`;
  return (
    <li className={picked ? 'bg-paper' : ''}>
      <div className="grid grid-cols-[auto_1fr_auto] lg:grid-cols-[auto_1.2fr_1fr_auto] gap-x-3 lg:gap-x-4 gap-y-2 items-center px-5 lg:px-8 py-4">
        <input type="checkbox" checked={picked} onChange={onPick} aria-label={`Select ${o.reference}`} className="w-4 h-4 accent-[#FF3300] row-span-2 lg:row-span-1" />
        <button type="button" onClick={() => setOpen(!open)} className="text-left min-w-0" aria-expanded={open}>
          <span className="flex items-center gap-2 min-w-0">
            <span className="font-semibold truncate">{o.customers?.name ?? 'Buyer'}</span>
            {o.test && <TestChip className="shrink-0" />}
            {twins > 0 && <span className="font-tech text-[9px] uppercase border-2 border-ink px-1.5 shrink-0" title="The same phone has another unpaid order: maybe the buyer ordered twice by mistake">+{twins} unpaid from this buyer</span>}
            {wholesale && <span className="font-tech text-[9px] uppercase border-2 border-signal text-signal px-1.5 shrink-0">Wholesale</span>}
            {flag && <span className="font-tech text-[9px] uppercase bg-signal text-white px-1.5 shrink-0" title="You flagged this buyer to Woriki">{flag === 'open' || flag === 'reviewing' ? 'Flagged' : flag === 'actioned' ? 'Flagged · acted on' : 'Flagged · reviewed'}</span>}
            <ChevronDown className={`w-3.5 h-3.5 opacity-40 shrink-0 transition-transform ${open ? 'rotate-180' : ''}`} />
          </span>
          <span className="block font-tech text-[10px] uppercase opacity-60 truncate">{o.reference} · {when(o.created_at)} · {o.channel === 'whatsapp' ? 'WhatsApp' : 'Website'}{place ? ` · ${place}` : ''}</span>
        </button>
        <div className="text-right lg:text-left">
          <p className="font-extrabold text-lg tracking-tight tabular-nums">{naira(o.subtotal_kobo)}</p>
          <p className="font-tech text-[10px] uppercase opacity-60">{pieces} piece{pieces === 1 ? '' : 's'}</p>
        </div>
        <div className="col-span-2 lg:col-span-1 flex flex-wrap items-center gap-2 sm:gap-3 lg:justify-end min-w-0">
          {at >= 0 ? (
            <span className="flex items-center gap-2 mr-auto lg:mr-0 min-w-0">
              <span className="flex gap-0.5" aria-hidden>{steps.map((s, i) => <span key={s.key} className={`w-2.5 sm:w-4 h-1 ${i <= at ? 'bg-signal' : 'bg-ink/15'}`} />)}</span>
              <span className="font-tech text-[10px] uppercase whitespace-nowrap truncate">{steps[at].label}</span>
            </span>
          ) : direct ? <span className="text-xs mr-auto lg:mr-0 text-signal font-semibold">Waiting for you · held until {o.hold_expires_at ? when(o.hold_expires_at) : ''}</span>
            : <span className={`text-xs mr-auto lg:mr-0 ${o.status === 'pending_payment' ? 'opacity-60' : 'text-signal font-semibold'}`}>{OTHER[o.status] ?? o.status}</span>}
          {o.status === 'pending_payment' && !direct && o.customers?.phone && (
            <a href={waLink(o.customers.phone, `Hello ${(o.buyer_name || o.customers.name || '').split(/\s+/)[0]}, this is ${current?.name ?? 'the store'}. Your order ${o.reference} is still waiting for payment${o.hold_expires_at ? `, and we keep the items for you until ${when(o.hold_expires_at)}` : ''}. Pay or see how here: ${window.location.origin}/t/${o.tracking_token}`)}
              target="_blank" rel="noreferrer" className="btn py-1.5 px-3 whitespace-nowrap"><MessageCircle className="w-3.5 h-3.5" /> Remind</a>
          )}
          {direct && o.buyer_says_paid_at && <span className="font-tech text-[10px] uppercase bg-signal text-white px-2 py-1 whitespace-nowrap" title="The buyer tapped I have paid. Check your bank app before you confirm.">Buyer says paid · {when(o.buyer_says_paid_at)}</span>}
          {direct && <Link to="/app/alert" className="btn py-1.5 px-3 whitespace-nowrap"><BellRing className="w-3.5 h-3.5" /> Check bank alert</Link>}
          {direct && <button disabled={busy} onClick={() => { setErr(null); setConfirming(true); }} className="btn btn-accent py-1.5 px-3 whitespace-nowrap"><Check className="w-3.5 h-3.5" /> {busy ? 'Saving…' : 'Payment received'}</button>}
          {canUndoSent && <button disabled={busy} onClick={undoSent} className="btn py-1.5 px-3 whitespace-nowrap" title="Tapped Sent by mistake? It goes back to waiting to be sent."><Undo2 className="w-3.5 h-3.5" /> Undo sent</button>}
          {paidDirect && bookingAt && <button disabled={busy} onClick={() => { setErr(null); setUndoing(true); }} className="btn py-1.5 px-3 whitespace-nowrap border-signal text-signal" title="The courier is booked at this time">Courier at {new Date(bookingAt).toLocaleTimeString('en-NG', { hour: '2-digit', minute: '2-digit' })} · Undo</button>}
          {canBook && <button disabled={busy} onClick={getRates} className="btn btn-accent py-1.5 px-3 whitespace-nowrap"><Truck className="w-3.5 h-3.5" /> Book courier</button>}
          {retryWoriki && <button disabled={busy} onClick={async () => { setBusy(true); setErr(null); try { await call({ action: 'auto', order_id: o.id }); onChange(); } catch (x) { setErr((x as Error).message); setOpen(true); } setBusy(false); }} className="btn btn-accent py-1.5 px-3 whitespace-nowrap"><Truck className="w-3.5 h-3.5" /> Book the paid courier</button>}
          {/* Packing is always the store's step, even when the courier is already booked; after that the courier's updates move the order. */}
          {nextStep && !(canBook && nextStep === 'dispatched') && (!o.courier_order_id || nextStep === 'packaged') && <button disabled={busy} onClick={advance} className="btn btn-dark py-1.5 px-3 whitespace-nowrap">{action[nextStep]}</button>}
          {o.courier_order_id && o.status !== 'delivered' && (checkingNow
            ? <span className="font-tech text-[10px] uppercase text-signal whitespace-nowrap">Woriki is checking the courier</span>
            : quiet
              ? <button onClick={() => setChecking(true)} className="btn py-1.5 px-3 whitespace-nowrap" title="No courier news for 2 days"><Truck className="w-3.5 h-3.5" /> No news · tell Woriki</button>
              : <span className="font-tech text-[10px] uppercase opacity-70 whitespace-nowrap">{o.status === 'paid' ? `Courier booked${o.delivery?.courier ? ` · ${o.delivery.courier}` : ''} · pack it` : 'Courier updates live'}</span>)}
          {o.status === 'delivered' && <Check className="w-4 h-4 text-signal" aria-label="Done" />}
          <Menu label={`More for ${o.reference}`}>
            <button onClick={async () => { try { await navigator.clipboard.writeText(trackUrl); setCopied(true); setTimeout(() => setCopied(false), 1500); } catch { /* manual */ } }}>
              <Copy className="w-4 h-4" /> {copied ? 'Copied' : 'Copy tracking link'}
            </button>
            {direct && o.customers?.phone && (current?.pay_note
              ? <a href={waLink(o.customers.phone, payMsg)} target="_blank" rel="noreferrer"><MessageCircle className="w-4 h-4" /> Send payment details on WhatsApp</a>
              : <Link to="/app/settings#pay-to"><MessageCircle className="w-4 h-4" /> Add your bank details first</Link>)}
            {direct && <button onClick={() => { setErr(null); setDeclining(true); }} className="text-signal"><X className="w-4 h-4" /> Decline order</button>}
            {paidDirect && <button onClick={() => { setErr(null); setUndoing(true); }} className="text-signal"><X className="w-4 h-4" /> Undo payment received (I was tricked)</button>}
            {o.status === 'packaged' && !o.courier_order_id && <button onClick={undoPacked}><X className="w-4 h-4" /> Undo packed</button>}
            {!direct && o.customers?.phone && <a href={waLink(o.customers.phone, msg)} target="_blank" rel="noreferrer"><MessageCircle className="w-4 h-4" /> Send “{steps[Math.max(at, 0)]?.label ?? OTHER[o.status] ?? 'update'}” on WhatsApp</a>}
            <a href={`/app/print?kind=packing&orders=${o.id}`} target="_blank" rel="noreferrer"><Printer className="w-4 h-4" /> Print packing slip</a>
            <a href={`/app/print?kind=receipt&orders=${o.id}`} target="_blank" rel="noreferrer"><Printer className="w-4 h-4" /> Print receipt</a>
            {canBook && nextStep === 'dispatched' && <button onClick={() => setOpen(true)}><Truck className="w-4 h-4" /> Type waybill myself</button>}
            {o.tracking_url && <a href={o.tracking_url} target="_blank" rel="noreferrer"><Truck className="w-4 h-4" /> Courier tracking page</a>}
            {o.buyer_email && <Link to={`/app/messages?order=${o.id}&ref=${encodeURIComponent(o.reference)}&name=${encodeURIComponent(first)}`}><MessagesSquare className="w-4 h-4" /> Message buyer</Link>}
            {canCheck && <button onClick={() => setChecking(true)}><Truck className="w-4 h-4" /> Courier not updating?</button>}
            {!flag && <button onClick={() => setFlagging(true)}><Flag className="w-4 h-4" /> Flag buyer to Woriki</button>}
            {canDelete && <button onClick={() => { setErr(null); setDeleting(true); }} className="text-signal"><Trash2 className="w-4 h-4" /> Delete order</button>}
          </Menu>
          {flagging && <FlagBuyer o={o} onClose={() => setFlagging(false)} onDone={() => { setFlagging(false); onFlagged(); }} />}
          {declining && (
            <div className="fixed inset-0 z-[60] bg-black/60 grid place-items-center p-4" onClick={() => setDeclining(false)}>
              <div role="alertdialog" aria-modal="true" onClick={(e) => e.stopPropagation()} className="w-full max-w-sm bg-concrete text-rebar border-2 border-ink shadow-[6px_6px_0_#000] grid">
                <p className="px-5 py-3 label text-[11px] bg-ink text-concrete">Decline {o.reference}</p>
                <div className="p-5 grid gap-4">
                  <p className="text-sm">The pieces go back on sale at once and the buyer’s tracking page says the order was cancelled, with your reason.</p>
                  <input value={declineWhy} onChange={(e) => setDeclineWhy(e.target.value)} maxLength={200} placeholder="Reason (optional), e.g. Sold out at the shop" className="field" />
                  {err && <p className="text-sm text-signal font-bold">{err}</p>}
                  <div className="flex gap-2 justify-end">
                    <button onClick={() => setDeclining(false)} className="btn">Keep it</button>
                    <button disabled={busy} onClick={async () => { setBusy(true); setErr(null); const { error } = await supabase!.rpc('decline_direct_order', { p_order_id: o.id, p_reason: declineWhy }); setBusy(false); if (error) setErr(friendlyError(error.message)); else { setDeclining(false); onChange(); } }} className="btn btn-accent">{busy ? 'Saving…' : 'Decline order'}</button>
                  </div>
                </div>
              </div>
            </div>
          )}
          {confirming && (
            <div className="fixed inset-0 z-[60] bg-black/60 grid place-items-center p-4" onClick={() => setConfirming(false)}>
              <div role="alertdialog" aria-modal="true" onClick={(e) => e.stopPropagation()} className="w-full max-w-sm bg-concrete text-rebar border-2 border-ink shadow-[6px_6px_0_#000] grid">
                <p className="px-5 py-3 label text-[11px] bg-ink text-concrete">Check the money first · {o.reference}</p>
                <div className="p-5 grid gap-4">
                  <p className="text-sm"><b>Open your own bank app</b> and look for <b>{naira(due)}</b> from {first}. A screenshot, a “transfer successful” message or an SMS the buyer forwards is <b>not</b> proof: fraudsters fake them.</p>
                  <ul className="text-xs grid gap-1 opacity-80">
                    <li>• When you confirm, the pieces come off your stock and the buyer is told it is paid.</li>
                    <li>• With automatic booking on, the courier is booked 15 minutes later. Until then you can undo.</li>
                  </ul>
                  {err && <p className="text-sm text-signal font-bold">{err}</p>}
                  <div className="flex gap-2 justify-end">
                    <button onClick={() => setConfirming(false)} className="btn h-14">Not yet</button>
                    {/* One tap: pressing it says the money is in the seller's own bank app (the tick box is gone). */}
                    <button disabled={busy} onClick={received} className="btn btn-accent h-14 flex-1">{busy ? 'Saving…' : `I see ${naira(due)} · Payment received`}</button>
                  </div>
                </div>
              </div>
            </div>
          )}
          {undoing && (
            <div className="fixed inset-0 z-[60] bg-black/60 grid place-items-center p-4" onClick={() => setUndoing(false)}>
              <div role="alertdialog" aria-modal="true" onClick={(e) => e.stopPropagation()} className="w-full max-w-sm bg-concrete text-rebar border-2 border-ink shadow-[6px_6px_0_#000] grid">
                <p className="px-5 py-3 label text-[11px] bg-signal text-white">Undo payment received · {o.reference}</p>
                <div className="p-5 grid gap-4">
                  <p className="text-sm">Use this if the money is <b>not</b> in your own bank account. The pieces come back to your stock (held for this buyer again), the order goes back to waiting for payment, and {bookingAt ? 'the courier booking is cancelled before it happens.' : 'no courier is booked by Woriki.'}</p>
                  {o.courier_order_id && (
                    <div className="border-2 border-signal p-3 grid gap-2 text-sm">
                      <p><b>A courier is already booked.</b> Cancel it in your Shipbubble account (Shipments) or call the courier <b>before they pick it up</b>. If the parcel has left, call the courier now to stop it.</p>
                      <label className="flex gap-2 items-start font-semibold"><input type="checkbox" checked={courierCancelled} onChange={(e) => setCourierCancelled(e.target.checked)} className="w-4 h-4 mt-0.5 accent-[#FF3300]" /> I cancelled the courier.</label>
                    </div>
                  )}
                  <input value={undoWhy} onChange={(e) => setUndoWhy(e.target.value)} maxLength={200} placeholder="What happened? e.g. The screenshot was fake" className="field" />
                  {err && <p className="text-sm text-signal font-bold">{err}</p>}
                  <div className="flex gap-2 justify-end">
                    <button onClick={() => setUndoing(false)} className="btn">Keep it</button>
                    <button disabled={busy || (!!o.courier_order_id && !courierCancelled)} onClick={undoPayment} className="btn btn-accent">{busy ? 'Saving…' : 'Undo payment'}</button>
                  </div>
                </div>
              </div>
            </div>
          )}
          {checking && <CheckCourier o={o} onClose={() => setChecking(false)} onDone={() => { setChecking(false); onFlagged(); }} />}
          {deleting && (
            <div className="fixed inset-0 z-[60] bg-black/60 grid place-items-center p-4" onClick={() => setDeleting(false)}>
              <div role="alertdialog" aria-modal="true" onClick={(e) => e.stopPropagation()} className="w-full max-w-sm bg-concrete text-rebar border-2 border-ink shadow-[6px_6px_0_#000] grid">
                <p className="px-5 py-3 label text-[11px] bg-signal text-white">Delete {o.reference}</p>
                <div className="p-5 grid gap-4">
                  <p className="text-sm">{o.status === 'pending_payment' ? 'The pieces held for this order go back on sale. ' : ''}The order disappears from your dashboard and the buyer's tracking link stops working. This cannot be undone.</p>
                  {err && <p className="text-sm text-signal font-bold">{err}</p>}
                  <div className="flex gap-2 justify-end">
                    <button onClick={() => setDeleting(false)} className="btn">Keep it</button>
                    <button disabled={busy} onClick={async () => { setBusy(true); setErr(null); const { error } = await supabase!.rpc('delete_order', { p_order_id: o.id }); setBusy(false); if (error) setErr(error.message === 'only_unpaid_orders' ? 'Paid orders cannot be deleted: they are your sales record.' : 'Could not delete. Try again.'); else { setDeleting(false); onChange(); } }} className="btn btn-accent">{busy ? 'Deleting…' : 'Delete order'}</button>
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
      {nudge && nudge === o.status && o.customers?.phone && (
        <div className="mx-5 lg:mx-8 mb-3 lg:ml-[60px] flex flex-wrap items-center gap-2 bg-[#25D366]/15 border-2 border-[#25D366] px-3 py-2">
          <span className="text-sm flex-1 min-w-[180px]">Tell <b>{first}</b> it is <b>{steps.find((s) => s.key === o.status)?.label.toLowerCase() ?? 'updated'}</b>:</span>
          <span className="flex border-2 border-ink" role="group" aria-label="Message language">
            {WA_LANGS.map((l) => <button key={l.v} type="button" aria-pressed={lang === l.v} onClick={() => { setLang(l.v); saveWaLang(l.v); }}
              className={`px-2 py-1 font-tech text-[10px] uppercase ${lang === l.v ? 'bg-ink text-concrete' : 'bg-paper'}`}>{l.label}</button>)}
          </span>
          <a href={waLink(o.customers.phone, msg)} target="_blank" rel="noreferrer" onClick={() => setNudge(null)}
            className="bg-[#25D366] text-black border-2 border-ink px-3 py-1.5 label text-[10px] flex items-center gap-1.5"><MessageCircle className="w-3.5 h-3.5" /> Send on WhatsApp</a>
          <button type="button" onClick={() => setNudge(null)} aria-label="Not now" className="p-1 opacity-60 hover:opacity-100"><X className="w-4 h-4" /></button>
        </div>
      )}
      {(open || (nextStep === 'dispatched' && !canBook && !o.courier_order_id) || rates) && (
        <div className="px-5 lg:px-8 pb-4 grid gap-3 text-sm lg:pl-[60px]">
          {open && (
            <ul className="grid gap-1 opacity-80">
              {/* Bundles: the price as sold, then the pieces to pack. */}
              {(o.order_bundles ?? []).map((b, k) => (
                <li key={`b${k}`} className="grid gap-0.5">
                  <span className="flex justify-between gap-4"><span>{b.quantity} × <b>{b.name}</b> <span className="font-tech text-[10px] uppercase opacity-70">bundle</span></span><span className="tabular-nums shrink-0">{naira(Number(b.price_kobo) * b.quantity)}</span></span>
                  {o.order_items.filter((i) => i.bundle_id && i.bundle_id === b.bundle_id).map((i, j) => (
                    <span key={j} className="pl-4 text-xs opacity-80">↳ {i.quantity} × {i.product_variants?.products?.name} · {i.product_variants?.label}</span>
                  ))}
                </li>
              ))}
              {o.order_items.filter((i) => !i.bundle_id || !(o.order_bundles ?? []).some((b) => b.bundle_id === i.bundle_id)).map((i, k) => (
                <li key={k} className="flex justify-between gap-4"><span>{i.quantity} × {i.product_variants?.products?.name} · {i.product_variants?.label}</span>
                  <span className="tabular-nums shrink-0">{naira(i.unit_price_kobo * i.quantity)}</span></li>
              ))}
              {o.customers?.phone && <li className="text-xs opacity-70 pt-1">{o.customers.phone}</li>}
              {o.delivery && <li className="text-xs opacity-70">{o.delivery.method === 'pickup' ? `Collects from ${o.delivery.pickup}`
                : o.delivery.method === 'park' ? `Send by bus to ${[o.delivery.park, o.delivery.city, o.delivery.state].filter(Boolean).join(', ')}${o.delivery.company ? ` · bus: ${o.delivery.company}` : ''}. Type the bus waybill when you mark it sent.`
                : [o.delivery.address, o.delivery.city, o.delivery.state].filter(Boolean).join(', ')}{o.delivery.note ? ` · “${o.delivery.note}”` : ''}</li>}
              {lastWaybill && <li className="text-xs opacity-70">Waybill {lastWaybill.waybill_number}{lastWaybill.courier ? ` · ${lastWaybill.courier}` : ''}</li>}
              {check?.admin_note && <li className="text-xs border-l-4 border-ink pl-2 mt-1"><b>Woriki checked the courier:</b> {check.admin_note}</li>}
            </ul>
          )}
          {rates && (
            <div className="grid gap-2">
              <p className="label text-[10px]">Choose a courier · price you pay from your Shipbubble wallet</p>
              {rates.list.length === 0 && <p className="muted">No courier can take this route today.</p>}
              <ul className="border-2 border-ink divide-y-2 divide-ink bg-paper">
                {rates.list.map((r) => (
                  <li key={r.courier_id + r.service_code} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
                    <span className="flex items-center gap-3 min-w-0">
                      {r.image && <img src={r.image} alt="" className="w-8 h-8 object-contain bg-white" />}
                      <span className="min-w-0"><b className="block truncate">{r.name}</b><span className="muted">{r.eta ?? ''}{r.courier_id === rates.cheapest ? ' · cheapest' : ''}{r.courier_id === rates.fastest ? ' · fastest' : ''}</span></span>
                    </span>
                    <span className="flex items-center gap-3"><b className="tabular-nums">{naira(r.fee_kobo)}</b><button disabled={busy} onClick={() => book(r)} className="btn btn-dark py-1.5 px-3">Book</button></span>
                  </li>
                ))}
              </ul>
              <button onClick={() => setRates(null)} className="justify-self-start label text-[10px] underline">Cancel</button>
            </div>
          )}
          {nextStep === 'dispatched' && !o.courier_order_id && (open || !canBook) && !rates && (
            <p className="text-xs flex flex-wrap items-center gap-2"><Link to="/app/send" className="btn btn-dark py-1.5 px-3"><Camera className="w-3.5 h-3.5" /> Snap the waybill instead</Link>{o.pay_route === 'direct' && <span className="font-bold">Confirm the money is in your bank app before you mark it sent.</span>}</p>
          )}
          {nextStep === 'dispatched' && !o.courier_order_id && (open || !canBook) && !rates && (
            <div className="grid sm:grid-cols-[1fr_1fr_auto] gap-2">
              <input value={courier} onChange={(e) => setCourier(e.target.value)} placeholder="Courier or park (GIG, Ojota…)" aria-label="Courier" className="field" />
              <input value={waybill} onChange={(e) => setWaybill(e.target.value)} placeholder="Waybill number" aria-label="Waybill number" className="field" />
              {canBook && <button disabled={busy} onClick={advance} className="btn btn-dark">Mark sent</button>}
            </div>
          )}
          {err && <p role="alert" className="text-xs text-signal">{err}</p>}
        </div>
      )}
      {note && <p role="status" className="mx-5 lg:mx-8 mb-3 lg:ml-[60px] text-sm border-l-4 border-ink pl-3">{note}</p>}
    </li>
  );
}

const FLAG_REASONS = [
  ['fake_payment', 'Sent fake payment proof'],
  ['chargeback', 'Paid, then reversed the payment'],
  ['no_show', 'Booked and never collected or answered'],
  ['fake_order', 'Fake order or fake details'],
  ['abusive', 'Rude, threatening or abusive'],
  ['other', 'Something else'],
] as const;

/** Tell Woriki about a buyer you think is a fraud. Only Woriki sees it; the buyer is not told. */
function FlagBuyer({ o, onClose, onDone }: { o: OrderRowDb; onClose: () => void; onDone: () => void }) {
  const [reason, setReason] = useState('');
  const [details, setDetails] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  async function send() {
    if (!reason) { setErr('Choose what happened.'); return; }
    setBusy(true); setErr(null);
    const { error } = await supabase!.rpc('report_buyer', { p_order_id: o.id, p_reason: reason, p_details: details });
    setBusy(false);
    if (error) setErr(friendlyError(error.message)); else onDone();
  }
  return (
    <div className="fixed inset-0 z-[60] bg-black/60 grid place-items-center p-4" onClick={onClose}>
      <div role="dialog" aria-modal="true" aria-label={`Flag the buyer of ${o.reference}`} onClick={(e) => e.stopPropagation()} className="w-full max-w-md max-h-[90vh] overflow-y-auto bg-concrete text-rebar border-2 border-ink shadow-[6px_6px_0_#000] grid">
        <p className="px-5 py-3 label text-[11px] bg-ink text-concrete">Flag buyer to Woriki · {o.reference}</p>
        <div className="p-5 grid gap-4">
          <p className="text-sm opacity-80">{o.customers?.name ?? 'This buyer'}{o.customers?.phone ? ` · ${o.customers.phone}` : ''}. Only the Woriki team sees this; the buyer is not told. Woriki looks at it and tells you what it did.</p>
          <div className="grid gap-1.5" role="radiogroup" aria-label="What happened">
            {FLAG_REASONS.map(([v, label]) => (
              <label key={v} className={`flex items-center gap-3 border-2 border-ink px-3 py-2.5 text-sm cursor-pointer ${reason === v ? 'bg-ink text-concrete' : 'bg-paper'}`}>
                <input type="radio" name={`flag-${o.id}`} checked={reason === v} onChange={() => setReason(v)} className="w-4 h-4 accent-[#FF3300]" /> {label}
              </label>
            ))}
          </div>
          <label className="grid gap-1"><span className="label text-[10px]">What happened</span>
            <textarea value={details} onChange={(e) => setDetails(e.target.value)} rows={4} maxLength={2000} placeholder="e.g. Sent a transfer screenshot; no money arrived in my account." className="field" /></label>
          {err && <p role="alert" className="text-sm text-signal font-bold">{err}</p>}
          <div className="flex gap-2 justify-end">
            <button onClick={onClose} className="btn">Cancel</button>
            <button disabled={busy} onClick={send} className="btn btn-accent">{busy ? 'Sending…' : 'Send to Woriki'}</button>
          </div>
        </div>
      </div>
    </div>
  );
}

const CHECK_REASONS = [
  ['no_pickup', 'The rider has not picked it up'],
  ['no_news', 'Picked up, but no news for a long time'],
  ['delivered_not_shown', 'The buyer has it, but it does not say delivered'],
  ['other', 'Something else'],
] as const;

/** Ask Woriki to check the courier when its updates stop. Woriki answers here and moves the order on. */
function CheckCourier({ o, onClose, onDone }: { o: OrderRowDb; onClose: () => void; onDone: () => void }) {
  const [reason, setReason] = useState('');
  const [details, setDetails] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  async function send() {
    if (!reason) { setErr('Choose what is happening.'); return; }
    setBusy(true); setErr(null);
    const { error } = await supabase!.rpc('report_courier', { p_order_id: o.id, p_reason: reason, p_details: details });
    setBusy(false);
    if (error) setErr(friendlyError(error.message)); else onDone();
  }
  return (
    <div className="fixed inset-0 z-[60] bg-black/60 grid place-items-center p-4" onClick={onClose}>
      <div role="dialog" aria-modal="true" aria-label={`Courier not updating for ${o.reference}`} onClick={(e) => e.stopPropagation()} className="w-full max-w-md max-h-[90vh] overflow-y-auto bg-concrete text-rebar border-2 border-ink shadow-[6px_6px_0_#000] grid">
        <p className="px-5 py-3 label text-[11px] bg-ink text-concrete">Courier not updating? · {o.reference}</p>
        <div className="p-5 grid gap-4">
          <p className="text-sm opacity-80">Once a courier is booked, its own updates move the order, so you cannot mark it yourself. Tell Woriki what is happening: we check with {o.delivery?.courier ?? 'the courier'}, move the order on, and tell you here. The buyer is not told.</p>
          <div className="grid gap-1.5" role="radiogroup" aria-label="What is happening">
            {CHECK_REASONS.map(([v, label]) => (
              <label key={v} className={`flex items-center gap-3 border-2 border-ink px-3 py-2.5 text-sm cursor-pointer ${reason === v ? 'bg-ink text-concrete' : 'bg-paper'}`}>
                <input type="radio" name={`check-${o.id}`} checked={reason === v} onChange={() => setReason(v)} className="w-4 h-4 accent-[#FF3300]" /> {label}
              </label>
            ))}
          </div>
          <label className="grid gap-1"><span className="label text-[10px]">Anything else? (optional)</span>
            <textarea value={details} onChange={(e) => setDetails(e.target.value)} rows={3} maxLength={1500} placeholder="e.g. The buyer called: the rider dropped it yesterday at 4pm." className="field" /></label>
          {err && <p role="alert" className="text-sm text-signal font-bold">{err}</p>}
          <div className="flex gap-2 justify-end">
            <button onClick={onClose} className="btn">Cancel</button>
            <button disabled={busy} onClick={send} className="btn btn-accent">{busy ? 'Sending…' : 'Ask Woriki to check'}</button>
          </div>
        </div>
      </div>
    </div>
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


type CreditRow = { id: string; number: string; buyer_name: string; buyer_phone: string | null; total_kobo: number; paid_kobo: number; due_date: string | null;
  goods_sent_at: string | null; created_at: string; buyer_says_paid_at: string | null; token: string };
/** Unpaid credit sales (goods given, money later), for the Credit tab. */
function useCredit(merchantId: string | undefined) {
  const [rows, setRows] = useState<CreditRow[] | null>(null);
  const reload = useCallback(() => {
    if (!merchantId || !supabase) return;
    supabase.from('invoices').select('id, number, buyer_name, buyer_phone, total_kobo, paid_kobo, due_date, goods_sent_at, created_at, buyer_says_paid_at, token')
      .eq('merchant_id', merchantId).eq('credit', true).eq('status', 'sent').order('due_date', { ascending: true, nullsFirst: false }).limit(500)
      .then(({ data, error }) => setRows(error ? [] : (data ?? []) as CreditRow[]));
  }, [merchantId]);
  useEffect(reload, [reload]);
  return { rows, reload };
}
const today = () => new Date(Date.now() + 36e5).toISOString().slice(0, 10);
const shortDate = (d: string) => new Date(d + 'T12:00:00Z').toLocaleDateString('en-NG', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' });

function CreditList({ rows, onChange: _onChange }: { rows: CreditRow[] | null; onChange: () => void }) {
  const { current } = useMerchant();
  if (!rows) return <p className="px-5 lg:px-8 py-6 muted">Loading…</p>;
  if (rows.length === 0) return (
    <div className="px-5 lg:px-8 py-8 grid gap-3">
      <p className="text-2xl font-extrabold uppercase tracking-tight">Nobody owes you</p>
      <p className="opacity-80">Goods given now and paid later show here until the buyer pays. Say it: “Chidi carry 5 cartons, him go pay Friday”.</p>
      <Link to="/app/stock?voice=1" className="btn btn-dark justify-self-start">Speak a sale</Link>
    </div>
  );
  const origin = window.location.origin;
  return (
    <ul className="divide-y-2 divide-ink border-b-2 border-ink">
      {rows.map((i) => {
        const owed = Number(i.total_kobo) - Number(i.paid_kobo);
        const late = i.due_date && i.due_date < today();
        const first = i.buyer_name.trim().split(/\s+/)[0];
        const msg = `Hello ${first}, this is ${current?.name ?? 'the store'}. A reminder: ${nairaExact(owed)} for ${i.number}${i.due_date ? `, due ${shortDate(i.due_date)}` : ''}.${current?.pay_note ? `\nPay to: ${current.pay_note}` : ''}\nSee it here: ${origin}/i/${i.token}`;
        return (
          <li key={i.id} className="px-5 lg:px-8 py-4 grid grid-cols-[1fr_auto] lg:grid-cols-[1.2fr_1fr_auto] gap-x-4 gap-y-2 items-center">
            <Link to={`/app/invoices/${i.id}`} className="min-w-0">
              <span className="flex items-center gap-2 min-w-0"><span className="font-semibold truncate">{i.buyer_name}</span>
                <span className="font-tech text-[9px] uppercase border-2 border-signal text-signal px-1.5 shrink-0">On credit</span>
                {i.buyer_says_paid_at && <span className="font-tech text-[9px] uppercase bg-signal text-white px-1.5 shrink-0">Says paid</span>}</span>
              <span className="block font-tech text-[10px] uppercase opacity-60 truncate">{i.number} · {i.goods_sent_at ? 'goods sent' : 'goods not sent yet'}{i.due_date ? ` · pay by ${shortDate(i.due_date)}` : ''}</span>
            </Link>
            <div className="text-right lg:text-left">
              <p className={`font-extrabold text-lg tracking-tight tabular-nums ${late ? 'text-signal' : ''}`}>{nairaExact(owed)}</p>
              <p className="font-tech text-[10px] uppercase opacity-60">{late ? 'Late' : 'Owed'}</p>
            </div>
            <div className="col-span-2 lg:col-span-1 flex flex-wrap gap-2 lg:justify-end">
              {i.buyer_phone && <a href={wa(i.buyer_phone, msg)} target="_blank" rel="noreferrer" className="btn py-1.5 px-3 whitespace-nowrap"><MessageCircle className="w-3.5 h-3.5" /> Remind</a>}
              {!i.goods_sent_at && <Link to="/app/send" className="btn py-1.5 px-3 whitespace-nowrap"><Camera className="w-3.5 h-3.5" /> Snap waybill</Link>}
              <Link to={`/app/invoices/${i.id}`} className="btn btn-dark py-1.5 px-3 whitespace-nowrap"><Check className="w-3.5 h-3.5" /> Money received</Link>
            </div>
          </li>
        );
      })}
    </ul>
  );
}

/** Never just "Nothing here": what each tab is for, and where to go instead. */
function Empty({ tab, credit, onCredit }: { tab: string; credit: number; onCredit: () => void }) {
  const text: Record<string, [string, string]> = {
    todo: ['Nothing to pack or send', 'Paid orders and WhatsApp orders waiting for you show here. Sold at the stall? Speak the sale on Stock.'],
    waiting: ['No unpaid orders', 'Orders a buyer started on your store but has not paid yet show here.'],
    done: ['Nothing delivered yet', 'Orders show here once they reach the buyer.'],
    problems: ['No refunds or cancelled orders', 'Good news.'],
  };
  const [h, b] = text[tab] ?? ['Nothing here yet', ''];
  return (
    <div className="px-5 lg:px-8 py-8 grid gap-3">
      <p className="text-2xl font-extrabold uppercase tracking-tight">{h}</p>
      <p className="opacity-80">{b}</p>
      <div className="flex flex-wrap gap-2">
        {credit > 0 && <button type="button" onClick={onCredit} className="btn btn-accent">Credit · {credit} unpaid</button>}
        <Link to="/app/send" className="btn"><Camera className="w-4 h-4" /> Snap waybill</Link>
        <Link to="/app/stock?voice=1" className="btn">Speak a sale</Link>
      </div>
    </div>
  );
}
