import { useEffect, useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { ExternalLink, Search } from 'lucide-react';
import { naira } from '../../lib/money';
import { api, when } from '../../lib/admin';
import { Chips, Confirm, Drawer, Empty, Err, Head, Pager, Pill, RANGES, Scroll, since, useDebounced, useFlash, useLoad } from './ui';

const STATUSES = ['pending_payment', 'paid', 'packaged', 'dispatched', 'arrived', 'delivered', 'cancelled', 'expired', 'refund_due', 'refunded'];

const LABEL: Record<string, string> = {
  pending_payment: 'Waiting for payment', paid: 'Paid', packaged: 'Packed', dispatched: 'Sent', arrived: 'Arrived', delivered: 'Delivered',
  cancelled: 'Cancelled', expired: 'Expired', refund_due: 'Refund due', refunded: 'Refunded',
};

export default function Orders() {
  const [params, setParams] = useSearchParams();
  const [q, setQ] = useState(params.get('q') ?? '');
  const query = useDebounced(q.trim());
  const status = params.get('status');
  const range = params.get('range');
  const sort = params.get('sort') ?? 'new';
  const from = useMemo(() => since(range), [range]);
  const [offset, setOffset] = useState(0);
  const [size, setSize] = useState(50);
  const [open, setOpen] = useState<string | null>(params.get('id'));
  useEffect(() => { setOffset(0); }, [query, status, range, sort, size]);
  const list = useLoad(() => api.orders(query, status, offset, size, from, sort), [query, status, offset, size, from, sort], 30_000);
  const counts = useLoad(() => api.counts(from), [from]);
  const c = counts.data?.orders;
  const set = (k: string, v: string | null) => { const p = new URLSearchParams(params); if (v) p.set(k, v); else p.delete(k); setParams(p, { replace: true }); };

  return (
    <>
      <Head title="Orders" sub="Every order on every store. Search by order number, store, buyer name or the last digits of a phone." />
      <div className="p-5 lg:px-8 border-beam-b grid gap-3">
        <div className="flex flex-wrap gap-2 items-center">
          <label className="relative flex-1 min-w-[220px] max-w-md">
            <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 opacity-50" aria-hidden />
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="WRK-…, store, buyer or phone" className="field pl-9" aria-label="Search orders" />
          </label>
          <select value={sort} onChange={(e) => set('sort', e.target.value === 'new' ? null : e.target.value)} className="field w-auto py-2 text-xs" aria-label="Sort">
            <option value="new">Newest first</option><option value="old">Oldest first</option><option value="amount">Biggest amount</option>
          </select>
        </div>
        <Chips value={range} onChange={(v) => set('range', v)} options={RANGES.map((r) => ({ v: r.v, label: r.label }))} />
        <Chips value={status} onChange={(v) => set('status', v)} options={[
          { v: null, label: 'All', n: c ? Object.values(c ?? {}).reduce((a: number, b) => a + Number(b), 0) : undefined },
          ...STATUSES.map((s) => ({ v: s, label: LABEL[s], n: c ? Number(c[s] ?? 0) : undefined }))]} />
      </div>
      {list.error && <Err>{list.error}</Err>}
      <Scroll>
        <table className="w-full text-sm min-w-[760px]">
          <thead className="label text-[10px] text-left">
            <tr>{['Order', 'Store', 'Buyer', 'Status', 'Amount', 'Channel', 'Placed'].map((h) => <th key={h} className="px-4 py-3 font-normal border-b-2 border-ink">{h}</th>)}</tr>
          </thead>
          <tbody>
            {(list.data ?? []).map((o) => (
              <tr key={o.id} onClick={() => setOpen(o.id)} className="border-b border-ink/15 hover:bg-paper cursor-pointer">
                <td className="px-4 py-3 font-tech text-xs">{o.reference}</td>
                <td className="px-4 py-3">{o.store}</td>
                <td className="px-4 py-3">{o.customer}<span className="block muted">{o.phone}</span></td>
                <td className="px-4 py-3"><Pill v={o.status} /></td>
                <td className="px-4 py-3 tabular-nums">{naira(Number(o.paid_amount_kobo ?? o.subtotal_kobo))}</td>
                <td className="px-4 py-3 muted">{o.channel}</td>
                <td className="px-4 py-3 muted">{when(o.created_at)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {list.data && list.data.length === 0 && <Empty>No orders match.</Empty>}
      </Scroll>
      <Pager offset={offset} total={Number(list.data?.[0]?.total ?? 0)} size={size} onPage={setOffset} onSize={setSize} />
      {open && <OrderDetail id={open} onClose={() => { setOpen(null); list.reload(); }} />}
    </>
  );
}

type Ask = { title: string; body?: string; danger?: boolean; reason?: boolean; confirm: string; run: (reason: string) => Promise<unknown> };

function OrderDetail({ id, onClose }: { id: string; onClose: () => void }) {
  const nav = useNavigate();
  const d = useLoad(() => api.order(id), [id]);
  const [ask, setAsk] = useState<Ask | null>(null);
  const [note, setNote] = useState('');
  const [flash, say] = useFlash();
  const o = d.data?.order as Record<string, unknown> | undefined;
  const store = d.data?.store as { id: string; name: string; slug: string } | undefined;
  const customer = d.data?.customer as { name: string; phone: string; email: string | null; user_id: string | null } | undefined;
  const items = (d.data?.items ?? []) as { name: string; label: string; sku: string; quantity: number; unit_kobo: number; tier: string }[];
  const events = (d.data?.events ?? []) as { status: string; note: string | null; courier: string | null; waybill: string | null; at: string }[];
  const delivery = (o?.delivery ?? null) as Record<string, string> | null;

  if (d.error) return <Drawer title="Order" onClose={onClose}><Err>{d.error}</Err></Drawer>;
  if (!o) return <Drawer title="Order" onClose={onClose}><p className="muted">Loading…</p></Drawer>;
  const status = String(o.status);
  return (
    <Drawer title={String(o.reference)} onClose={onClose}>
      <div className="flex flex-wrap gap-2 items-center"><Pill v={status} /><span className="muted">{String(o.channel)} · placed {when(String(o.created_at))}</span></div>
      <div className="flex flex-wrap gap-2">
        <a href={`/t/${String(d.data?.tracking_token)}`} target="_blank" rel="noreferrer" className="btn"><ExternalLink className="w-4 h-4" /> Buyer’s tracking page</a>
        {store && <button className="btn" onClick={() => nav(`/admin/stores?id=${store.id}`)}>Store: {store.name}</button>}
        {customer?.user_id && <button className="btn" onClick={() => nav(`/admin/users?id=${customer.user_id}`)}>Buyer’s account</button>}
      </div>
      <dl className="grid grid-cols-2 gap-3 text-sm">
        <div><dt className="muted">Buyer</dt><dd>{customer?.name}<span className="block font-tech text-xs">{customer?.phone}{customer?.email ? ` · ${customer.email}` : ''}</span></dd></div>
        <div><dt className="muted">Goods</dt><dd className="font-bold">{naira(Number(o.subtotal_kobo))}</dd></div>
        {Number(o.delivery_fee_kobo ?? 0) > 0 && <div><dt className="muted">Woriki Delivery fee</dt><dd>{naira(Number(o.delivery_fee_kobo))} <span className="muted">courier {naira(Number(o.courier_cost_kobo ?? 0))}</span></dd></div>}
        <div><dt className="muted">Paid</dt><dd>{o.paid_amount_kobo ? naira(Number(o.paid_amount_kobo)) : '—'}{o.payment_reference ? <span className="block font-tech text-[10px] opacity-70">{String(o.payment_reference)}</span> : null}</dd></div>
        <div className="col-span-2"><dt className="muted">Delivery</dt><dd>{delivery ? [delivery.method, delivery.address, delivery.city, delivery.state, delivery.pickup, delivery.courier].filter(Boolean).join(' · ') : '—'}</dd></div>
      </dl>
      <section className="grid gap-2">
        <h3 className="label text-[11px]">Items</h3>
        <ul className="grid gap-1 text-sm">{items.map((i) => (
          <li key={i.sku} className="flex justify-between gap-2"><span className="min-w-0 truncate">{i.quantity} × {i.name} {i.label} <span className="muted">{i.tier}</span></span><span className="tabular-nums">{naira(i.quantity * i.unit_kobo)}</span></li>
        ))}</ul>
      </section>
      <section className="grid gap-2">
        <h3 className="label text-[11px]">Timeline</h3>
        <ol className="grid gap-2 text-sm">{events.map((e, i) => (
          <li key={i} className="grid grid-cols-[86px_1fr] gap-3"><span className="muted">{when(e.at)}</span><span><Pill v={e.status} /> {e.note}{e.courier ? ` · ${e.courier}` : ''}{e.waybill ? ` · ${e.waybill}` : ''}</span></li>
        ))}</ol>
      </section>
      <section className="grid gap-2">
        <h3 className="label text-[11px]">Actions</h3>
        <div className="flex gap-2">
          <input value={note} onChange={(e) => setNote(e.target.value)} maxLength={300} placeholder="Add a note to the timeline" className="field" />
          <button className="btn btn-dark" disabled={!note.trim()} onClick={async () => { try { await api.orderAction(id, 'note', note); setNote(''); say('Note added.'); d.reload(); } catch (e) { say((e as Error).message); } }}>Add</button>
        </div>
        <div className="flex flex-wrap gap-2">
          {status === 'pending_payment' && <button className="btn btn-accent" onClick={() => setAsk({ title: 'Cancel this unpaid order', danger: true, confirm: 'Cancel order', body: 'The held pieces go back on sale. This cannot be undone.', run: async (r) => { await api.orderAction(id, 'cancel', r); say('Cancelled.'); d.reload(); } })}>Cancel order</button>}
          <button className="btn btn-accent" onClick={() => setAsk({ title: 'Delete this order', danger: true, confirm: 'Delete order', body: 'For test orders and mistakes. Pieces it sold go back into stock, and the delete is kept in the audit log. It cannot be undone.', run: async (r) => { await api.deleteOrder(id, r); onClose(); } })}>Delete order</button>
          {['paid', 'packaged', 'dispatched', 'arrived', 'delivered'].includes(status) && (
            <span className="flex flex-wrap items-center gap-1.5 w-full"><span className="label text-[10px]">Set step:</span>
              {([['paid', 'Paid'], ['packaged', 'Packed'], ['dispatched', 'Sent'], ['arrived', 'At the park'], ['delivered', 'Delivered']] as const).filter(([k]) => k !== status).map(([k, l]) => (
                <button key={k} className="btn py-1.5 px-2.5 text-[10px]" onClick={() => setAsk({ title: `Set this order to ${l}`, danger: true, confirm: `Set to ${l}`, body: 'Overrides the order step (for example a Sent tapped by mistake). The buyer may be told the new step. The reason goes in the audit log.', run: async (r) => { await api.setOrderStatus(id, k, r); say(`Set to ${l}.`); d.reload(); } })}>{l}</button>
              ))}</span>
          )}
          {status === 'refund_due' && <button className="btn btn-dark" onClick={() => setAsk({ title: 'Mark refunded', confirm: 'Mark refunded', body: 'Only after the money has gone back to the buyer.', run: async (r) => { await api.orderAction(id, 'refunded', r); say('Marked refunded.'); d.reload(); } })}>Mark refunded</button>}
        </div>
      </section>
      {ask && <Confirm {...ask} onCancel={() => setAsk(null)} onConfirm={async (r) => { await ask.run(r); setAsk(null); }} />}
      {flash}
    </Drawer>
  );
}
