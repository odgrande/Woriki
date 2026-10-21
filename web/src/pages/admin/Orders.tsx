import { useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { ExternalLink, Search } from 'lucide-react';
import { naira } from '../../lib/money';
import { api, when } from '../../lib/admin';
import { Confirm, Drawer, Empty, Err, Head, Pager, Pill, useFlash, useLoad } from './ui';

const STATUSES = ['pending_payment', 'paid', 'packaged', 'dispatched', 'arrived', 'delivered', 'cancelled', 'expired', 'refund_due', 'refunded'];

export default function Orders() {
  const [params, setParams] = useSearchParams();
  const [q, setQ] = useState(params.get('q') ?? '');
  const status = params.get('status');
  const [offset, setOffset] = useState(0);
  const [open, setOpen] = useState<string | null>(params.get('id'));
  const list = useLoad(() => api.orders(params.get('q') ?? '', status, offset), [params.toString(), offset], 30_000);
  const set = (k: string, v: string | null) => { const p = new URLSearchParams(params); if (v) p.set(k, v); else p.delete(k); setParams(p); setOffset(0); };

  return (
    <>
      <Head title="Orders" sub="Every order on every store. Search by order number, store, buyer name or the last digits of a phone." />
      <div className="p-5 lg:px-8 border-beam-b flex flex-wrap gap-2 items-center">
        <form onSubmit={(e) => { e.preventDefault(); set('q', q.trim() || null); }} className="flex flex-1 min-w-[220px] max-w-md">
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="WRK-…, store, buyer or phone" className="field" />
          <button className="icon-btn h-auto w-11 border-l-0" aria-label="Search"><Search className="w-4 h-4" /></button>
        </form>
        <select value={status ?? ''} onChange={(e) => set('status', e.target.value || null)} className="field w-auto py-2 text-xs">
          <option value="">Any status</option>{STATUSES.map((s) => <option key={s} value={s}>{s.replace('_', ' ')}</option>)}
        </select>
      </div>
      {list.error && <Err>{list.error}</Err>}
      <div className="overflow-x-auto">
        <table className="w-full text-sm min-w-[760px]">
          <thead className="label text-[10px] text-left border-b-2 border-ink">
            <tr>{['Order', 'Store', 'Buyer', 'Status', 'Amount', 'Channel', 'Placed'].map((h) => <th key={h} className="px-4 py-3 font-normal">{h}</th>)}</tr>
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
      </div>
      <Pager offset={offset} total={Number(list.data?.[0]?.total ?? 0)} onPage={setOffset} />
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
          {status === 'refund_due' && <button className="btn btn-dark" onClick={() => setAsk({ title: 'Mark refunded', confirm: 'Mark refunded', body: 'Only after the money has gone back to the buyer.', run: async (r) => { await api.orderAction(id, 'refunded', r); say('Marked refunded.'); d.reload(); } })}>Mark refunded</button>}
        </div>
      </section>
      {ask && <Confirm {...ask} onCancel={() => setAsk(null)} onConfirm={async (r) => { await ask.run(r); setAsk(null); }} />}
      {flash}
    </Drawer>
  );
}
