import { useEffect, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { ExternalLink, LayoutDashboard, Search } from 'lucide-react';
import { naira } from '../../lib/money';
import { actAsStore, api, when, type StoreRow } from '../../lib/admin';
import { Chips, Confirm, Drawer, Empty, Err, Head, Pager, Pill, Scroll, useDebounced, useFlash, useLoad } from './ui';
import DeletePanel from './DeletePanel';
import { supabase } from '../../lib/supabase';

type Ask = { title: string; body?: string; danger?: boolean; reason?: boolean; confirm: string; run: (reason: string) => Promise<unknown>; extra?: React.ReactNode };

export default function Stores() {
  const [params, setParams] = useSearchParams();
  const [q, setQ] = useState(params.get('q') ?? '');
  const query = useDebounced(q.trim());
  const status = params.get('status');
  const plan = params.get('plan');
  const sort = params.get('sort') ?? 'new';
  const [offset, setOffset] = useState(0);
  const [size, setSize] = useState(50);
  const [open, setOpen] = useState<string | null>(params.get('id'));
  useEffect(() => { setOffset(0); }, [query, status, plan, sort, size]);
  const list = useLoad(() => api.stores(query, status, plan, offset, size, sort), [query, status, plan, offset, size, sort]);
  const counts = useLoad(() => api.counts(), []);
  const c = counts.data;
  const set = (k: string, v: string | null) => { const p = new URLSearchParams(params); if (v) p.set(k, v); else p.delete(k); setParams(p, { replace: true }); };

  return (
    <>
      <Head title="Stores" sub="Every store on Woriki. Open one to suspend, ban, change its plan, list it, message it or work inside its dashboard." />
      <div className="p-5 lg:px-8 border-beam-b grid gap-3">
        <div className="flex flex-wrap gap-2 items-center">
          <label className="relative flex-1 min-w-[220px] max-w-md">
            <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 opacity-50" aria-hidden />
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search name, link or owner email" className="field pl-9" aria-label="Search stores" />
          </label>
          <select value={sort} onChange={(e) => set('sort', e.target.value === 'new' ? null : e.target.value)} className="field w-auto py-2 text-xs" aria-label="Sort">
            <option value="new">Newest first</option><option value="old">Oldest first</option><option value="sales">Most sales</option><option value="orders">Most orders</option>
          </select>
        </div>
        <Chips value={status} onChange={(v) => set('status', v)} options={[
          { v: null, label: 'All', n: c ? Object.values(c.stores ?? {}).reduce((a: number, b) => a + Number(b), 0) : undefined },
          { v: 'active', label: 'Active', n: c?.stores.active ?? 0 }, { v: 'suspended', label: 'Suspended', n: c?.stores.suspended ?? 0 }, { v: 'banned', label: 'Banned', n: c?.stores.banned ?? 0 }]} />
        <Chips value={plan} onChange={(v) => set('plan', v)} options={[
          { v: null, label: 'Any plan' }, { v: 'free', label: 'Free', n: c?.plans.free ?? 0 }, { v: 'pro', label: 'Pro', n: c?.plans.pro ?? 0 }]} />
      </div>
      {list.error && <Err>{list.error}</Err>}
      <Scroll>
        <table className="w-full text-sm min-w-[760px]">
          <thead className="label text-[10px] text-left border-b-2 border-ink">
            <tr>{['Store', 'Owner', 'Status', 'Plan', 'Products', 'Orders', 'Sales', 'Joined'].map((h) => <th key={h} className="px-4 py-3 font-normal border-b-2 border-ink">{h}</th>)}</tr>
          </thead>
          <tbody>
            {(list.data ?? []).map((s) => (
              <tr key={s.id} onClick={() => setOpen(s.id)} className="border-b border-ink/15 hover:bg-paper cursor-pointer">
                <td className="px-4 py-3"><b className="block">{s.name}</b><span className="muted">/s/{s.slug}{s.open ? ' · open' : ' · not open'}</span></td>
                <td className="px-4 py-3 font-tech text-xs truncate max-w-[200px]">{s.owner_email ?? '—'}</td>
                <td className="px-4 py-3"><Pill v={s.status} /></td>
                <td className="px-4 py-3"><Pill v={s.plan} />{s.listed && <span className="muted ml-2">market</span>}</td>
                <td className="px-4 py-3 tabular-nums">{s.products}</td>
                <td className="px-4 py-3 tabular-nums">{s.orders}</td>
                <td className="px-4 py-3 tabular-nums">{naira(Number(s.sales_kobo))}</td>
                <td className="px-4 py-3 muted">{when(s.created_at)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {list.data && list.data.length === 0 && <Empty>No stores match.</Empty>}
      </Scroll>
      <Pager offset={offset} total={Number(list.data?.[0]?.total ?? 0)} size={size} onPage={setOffset} onSize={setSize} />
      {open && <StoreDetail id={open} onClose={() => { setOpen(null); list.reload(); }} />}
    </>
  );
}

const dateInput = (iso: string | null | undefined) => (iso ? iso.slice(0, 10) : '');

export function StoreDetail({ id, onClose }: { id: string; onClose: () => void }) {
  const nav = useNavigate();
  const d = useLoad(() => api.store(id), [id]);
  const [ask, setAsk] = useState<Ask | null>(null);
  const [flash, say] = useFlash();
  const [proUntil, setProUntil] = useState('');
  const [featured, setFeatured] = useState('');
  const [rename, setRename] = useState('');
  const [msg, setMsg] = useState({ title: '', body: '', level: 'info', ack: false });
  const s = d.data?.store as (StoreRow & { delivery_mode: string; whatsapp_phone: string | null; tagline: string | null; status_changed_at: string | null; verified_at: string | null; payments: Record<string, string> | null; delete_after: string | null; deleted_at: string | null; delete_reason: string | null; delete_note: string | null; custom_domain?: string | null; domain_status?: string }) | undefined;
  const counts = (d.data?.counts ?? {}) as Record<string, number>;
  const members = (d.data?.members ?? []) as { user_id: string; email: string; role: string; blocked: boolean }[];
  const orders = (d.data?.orders ?? []) as { id: string; reference: string; status: string; subtotal_kobo: number; created_at: string; customer: string }[];
  const audit = (d.data?.audit ?? []) as { id: number; action: string; summary: string; reason: string | null; created_at: string; undoable: boolean; undone_at: string | null }[];
  const coupons = (d.data?.coupons ?? []) as { id: string; code: string; kind: string; percent: number | null; reason: string; expires_at: string; used_at: string | null }[];

  const change = (patch: Record<string, unknown>, label: string, opts: Partial<Ask> = {}) => setAsk({
    title: label, confirm: opts.confirm ?? 'Save', reason: opts.reason ?? true, danger: opts.danger, body: opts.body,
    run: async (reason) => { await api.setStore(id, patch, reason); say('Saved. You can undo it from the log.'); d.reload(); },
  });

  if (d.error) return <Drawer title="Store" onClose={onClose}><Err>{d.error}</Err></Drawer>;
  if (!s) return <Drawer title="Store" onClose={onClose}><p className="muted">Loading…</p></Drawer>;

  return (
    <Drawer title={s.name} onClose={onClose}>
      <div className="flex flex-wrap gap-2 items-center">
        <Pill v={s.status} /><Pill v={s.plan} />{s.enterprise && <Pill v="pro">enterprise</Pill>}
        {Boolean(d.data?.open) ? <Pill v="active">open to buyers</Pill> : <Pill v="cancelled">not open</Pill>}
        {s.listed && <Pill v="info">on market</Pill>}
      </div>
      {s.status !== 'active' && s.status_reason && <p className="text-sm border-l-4 border-signal pl-3">Reason given: {s.status_reason}</p>}
      {/* Sellers cannot rename their store: they email, Woriki checks and renames it here. */}
      <form className="flex flex-wrap gap-2" onSubmit={(e) => { e.preventDefault(); const v = rename.trim(); if (v.length >= 2 && v !== s.name) change({ name: v }, `Rename to "${v}"`, { body: 'Only when the owner asked for it by email. Buyers, invoices and bank checks will show the new name.' }); }}>
        <input value={rename} onChange={(e) => setRename(e.target.value)} maxLength={80} placeholder="New store name (owner asked by email)" aria-label="New store name" className="field flex-1 min-w-[200px]" />
        <button className="btn" disabled={rename.trim().length < 2 || rename.trim() === s.name}>Rename</button>
      </form>
      <div className="flex flex-wrap gap-2">
        <a href={`/s/${s.slug}`} target="_blank" rel="noreferrer" className="btn"><ExternalLink className="w-4 h-4" /> View store</a>
        <button className="btn btn-dark" onClick={async () => { await api.enterStore(id); actAsStore(id); nav('/app'); }}>
          <LayoutDashboard className="w-4 h-4" /> Work in its dashboard
        </button>
      </div>

      <dl className="grid grid-cols-3 gap-0.5 bg-ink border-2 border-ink">
        {[['Products', counts.products], ['Orders', counts.orders], ['Sales', naira(Number(counts.sales_kobo ?? 0))], ['Customers', counts.customers],
          ['Wholesaler requests', counts.wholesalers_pending], ['Views · 30 days', counts.views_30d]].map(([k, v]) => (
          <div key={String(k)} className="bg-concrete p-3"><dt className="muted">{k}</dt><dd className="font-extrabold text-lg tabular-nums">{String(v ?? 0)}</dd></div>
        ))}
      </dl>

      <section className="grid gap-2">
        <h3 className="label text-[11px]">Status</h3>
        <div className="flex flex-wrap gap-2">
          {s.status !== 'active' && <button className="btn" onClick={() => change({ status: 'active' }, 'Reactivate this store', { reason: false, confirm: 'Reactivate' })}>Reactivate</button>}
          {s.status === 'active' && <button className="btn" onClick={() => change({ status: 'suspended' }, 'Suspend this store', { danger: true, confirm: 'Suspend', body: 'Buyers cannot see or buy from it. Its team keeps the dashboard and sees your reason.' })}>Suspend</button>}
          {s.status === 'active' && <button className="btn btn-accent" onClick={() => change({ status: 'banned' }, 'Ban this store', { danger: true, confirm: 'Ban', body: 'The store disappears and its team is locked out of it. You can undo this from the log.' })}>Ban</button>}
        </div>
        {s.status !== 'active' && <p className="muted">To {s.status === 'suspended' ? 'ban' : 'suspend'} this store instead, reactivate it first. Each step is logged and can be undone.</p>}
      </section>

      {/* Verified: the payment provider's identity check, or Woriki's own check of the owner's ID or CAC papers. */}
      <section className="grid gap-2">
        <h3 className="label text-[11px]">Verified</h3>
        <p className="text-sm">{s.verified_at ? `Verified by Woriki on ${when(s.verified_at)}.` : 'Not verified by Woriki.'} Identity check by the payment provider: <b>{(s as unknown as { identity_status?: string; identity_mode?: string }).identity_status ?? 'missing'}</b>{(s as unknown as { identity_status?: string; identity_mode?: string }).identity_mode === 'sandbox' ? ' (test mode: not a real check)' : ''}. Payouts: {s.payments?.payouts ?? 'off'}. The badge needs a passed identity check and an approved bank account, or your own check.</p>
        <div className="flex flex-wrap gap-2">
          {!s.verified_at && <button className="btn btn-dark" onClick={() => setAsk({ title: 'Mark this store verified', confirm: 'Verify', reason: true,
            body: 'Only after you have checked the owner: a valid ID (NIN slip, passport, licence) or CAC papers that match the store. Write what you checked.',
            run: async (reason) => { await api.setVerified(id, true, reason); say('Verified. The badge shows and it can list on Market. Undo from the log.'); d.reload(); } })}>Mark verified</button>}
          {s.verified_at && <button className="btn" onClick={() => setAsk({ title: 'Remove Woriki verification', confirm: 'Remove', danger: true, reason: true,
            body: 'The badge goes and the store leaves Woriki Market (unless the payment provider has verified it).',
            run: async (reason) => { await api.setVerified(id, false, reason); say('Verification removed. Undo from the log.'); d.reload(); } })}>Remove verification</button>}
        </div>
      </section>

      <section className="grid gap-2">
        <h3 className="label text-[11px]">Plan</h3>
        <div className="flex flex-wrap gap-2 items-end">
          {s.plan === 'pro'
            ? <button className="btn" onClick={() => change({ plan: 'free', pro_until: null }, 'Move to Free')}>Move to Free</button>
            : null}
          <label className="grid gap-1"><span className="muted">Pro until (empty: no end)</span>
            <input type="date" value={proUntil || dateInput(s.pro_until)} onChange={(e) => setProUntil(e.target.value)} className="field py-2 w-auto" /></label>
          <button className="btn btn-dark" onClick={() => change({ plan: 'pro', pro_until: proUntil ? new Date(`${proUntil}T23:59:00+01:00`).toISOString() : null }, s.plan === 'pro' ? 'Change Pro end date' : 'Give Pro')}>
            {s.plan === 'pro' ? 'Update Pro' : 'Give Pro'}
          </button>
          <button className="btn" onClick={() => change({ enterprise: !s.enterprise }, s.enterprise ? 'Remove Enterprise' : 'Make Enterprise')}>{s.enterprise ? 'Remove Enterprise' : 'Make Enterprise'}</button>
        </div>
        {s.pro_until && <p className="muted">Pro ends {new Date(s.pro_until).toLocaleDateString('en-NG')}</p>}
      </section>

      <section className="grid gap-2">
        <h3 className="label text-[11px]">Woriki Market</h3>
        <div className="flex flex-wrap gap-2 items-end">
          <button className="btn" onClick={() => change({ listed: !s.listed }, s.listed ? 'Take off Market' : 'List on Market', { reason: false })}>{s.listed ? 'Take off Market' : 'List on Market'}</button>
          <label className="grid gap-1"><span className="muted">Featured until</span>
            <input type="date" value={featured || dateInput(s.featured_until)} onChange={(e) => setFeatured(e.target.value)} className="field py-2 w-auto" /></label>
          <button className="btn" onClick={() => change({ featured_until: featured ? new Date(`${featured}T23:59:00+01:00`).toISOString() : null }, featured ? 'Feature on Market' : 'Stop featuring', { reason: false })}>
            {featured ? 'Feature' : 'Clear feature'}
          </button>
        </div>
      </section>

      <section className="grid gap-2">
        <h3 className="label text-[11px]">Delivery</h3>
        <p className="text-sm opacity-80">
          {s.delivery_mode === 'woriki' ? 'Woriki Delivery: Woriki books couriers from its own account.' : 'The store uses its own courier account (or confirms delivery itself).'}
          {Boolean(d.data?.courier_connected) && ' Its own Shipbubble account is connected.'}
        </p>
        <button className="btn justify-self-start" onClick={() => change({ delivery_mode: s.delivery_mode === 'woriki' ? 'own' : 'woriki' }, s.delivery_mode === 'woriki' ? 'Back to the store’s own delivery' : 'Use Woriki Delivery', { reason: false })}>
          {s.delivery_mode === 'woriki' ? 'Use its own delivery' : 'Use Woriki Delivery'}
        </button>
      </section>

      <section className="grid gap-2">
        <h3 className="label text-[11px]">Gifts</h3>
        <div className="flex flex-wrap gap-2">
          <button className="btn" onClick={() => setAsk({ title: 'Give a free Pro month', confirm: 'Give', run: async (r) => { const c = await api.giveCoupon(id, 'free_month', null, 60, r); say(`Coupon ${c} added to the store.`); d.reload(); } })}>Free Pro month</button>
          {[20, 50].map((p) => (
            <button key={p} className="btn" onClick={() => setAsk({ title: `Give ${p}% off Pro`, confirm: 'Give', run: async (r) => { const c = await api.giveCoupon(id, 'percent_off', p, 30, r); say(`Coupon ${c} added.`); d.reload(); } })}>{p}% off Pro</button>
          ))}
        </div>
        {coupons.length > 0 && <ul className="grid gap-1 text-xs font-tech">{coupons.map((c) => <li key={c.id}>{c.code} · {c.kind === 'free_month' ? 'free month' : `${c.percent}% off`} · {c.reason} · {c.used_at ? 'used' : `until ${new Date(c.expires_at).toLocaleDateString('en-NG')}`}</li>)}</ul>}
      </section>

      <section className="grid gap-2">
        <h3 className="label text-[11px]">Message this store</h3>
        <p className="muted -mt-1">Pops up in the dashboard of everyone on this store’s team.</p>
        <input value={msg.title} onChange={(e) => setMsg({ ...msg, title: e.target.value })} maxLength={120} placeholder="Title" className="field" />
        <textarea value={msg.body} onChange={(e) => setMsg({ ...msg, body: e.target.value })} maxLength={2000} rows={3} placeholder="Message" className="field" />
        <div className="flex flex-wrap gap-2 items-center">
          <select value={msg.level} onChange={(e) => setMsg({ ...msg, level: e.target.value })} className="field w-auto py-2 text-xs">
            <option value="info">Information</option><option value="success">Good news</option><option value="warning">Warning</option><option value="rule">Rule · must agree</option>
          </select>
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={msg.ack || msg.level === 'rule'} onChange={(e) => setMsg({ ...msg, ack: e.target.checked })} /> Must tap “I understand”</label>
          <button className="btn btn-dark ml-auto" disabled={!msg.title.trim() || !msg.body.trim()} onClick={async () => {
            try { await api.announce({ audience: 'store', merchant: id, title: msg.title, body: msg.body, level: msg.level, require_ack: msg.ack || msg.level === 'rule' }); setMsg({ title: '', body: '', level: 'info', ack: false }); say('Sent.'); }
            catch (e) { say((e as Error).message); }
          }}>Send</button>
        </div>
      </section>

      <section className="grid gap-2">
        <h3 className="label text-[11px]">Team</h3>
        <ul className="grid gap-1 text-sm">{members.map((m) => (
          <li key={m.user_id} className="flex justify-between gap-2"><button className="font-tech text-xs hover:text-signal truncate" onClick={() => nav(`/admin/users?id=${m.user_id}`)}>{m.email}</button>
            <span className="flex gap-1"><Pill v={m.role === 'owner' ? 'pro' : 'free'}>{m.role}</Pill>{m.blocked && <Pill v="banned">held</Pill>}</span></li>
        ))}</ul>
      </section>

      <section className="grid gap-2">
        <h3 className="label text-[11px]">Latest orders</h3>
        {orders.length === 0 ? <p className="muted">None yet.</p> : <ul className="grid gap-1 text-sm">{orders.map((o) => (
          <li key={o.id} className="flex justify-between gap-2"><button className="font-tech text-xs hover:text-signal" onClick={() => nav(`/admin/orders?id=${o.id}`)}>{o.reference}</button>
            <span className="truncate opacity-70">{o.customer}</span><span className="tabular-nums">{naira(Number(o.subtotal_kobo))}</span><Pill v={o.status} /></li>
        ))}</ul>}
      </section>

      {s.delete_after && !s.deleted_at && s.delete_reason && !['woriki', 'account_closed'].includes(s.delete_reason) && (
        <p className="text-sm border-l-4 border-signal pl-3">The owner is deleting this store: <b>{s.delete_reason.replace('_', ' ')}</b>{s.delete_note ? ` · “${s.delete_note}”` : ''}</p>
      )}
      <DeletePanel what="store" confirmText={s.name} deleteAfter={s.deleted_at ? null : s.delete_after} say={say}
        blockedReason={s.deleted_at ? `Erased on ${new Date(s.deleted_at).toLocaleDateString('en-NG')}.` : null}
        onDelete={async (typed, reason, now) => { await api.deleteStore(id, typed, reason, now); d.reload(); }}
        onCancel={async () => { await api.cancelStoreDeletion(id); d.reload(); }} />

      {s.custom_domain && <OwnAddress merchantId={id} domain={s.custom_domain} status={s.domain_status ?? "pending"} onChanged={() => d.reload()} say={say} />}
      <StoreReviews merchantId={id} say={say} />

      <section className="grid gap-2">
        <h3 className="label text-[11px]">Admin history for this store</h3>
        <RecentAudit rows={audit} target={id} type="store" name={s.name} onChanged={() => d.reload()} say={say} />
      </section>

      <p className="muted">Joined {new Date(s.created_at).toLocaleString('en-NG')} · WhatsApp {s.whatsapp_phone ?? '—'}</p>
      {ask && <Confirm {...ask} onCancel={() => setAsk(null)} onConfirm={async (r) => { await ask.run(r); setAsk(null); }} />}
      {flash}
    </Drawer>
  );
}

/** A Pro store's own web address: the founders' checklist, then one switch. */
function OwnAddress({ merchantId, domain, status, onChanged, say }: { merchantId: string; domain: string; status: string; onChanged: () => void; say: (m: string) => void }) {
  const [busy, setBusy] = useState(false);
  const live = status === 'active';
  async function flip() {
    setBusy(true);
    const { error } = await supabase!.rpc('admin_set_domain', { p_merchant: merchantId, p_live: !live });
    setBusy(false);
    if (error) say(error.message); else { say(live ? 'Back to waiting.' : 'Live. The store has been told.'); onChanged(); }
  }
  return (
    <section className="grid gap-2">
      <h3 className="label text-[11px]">Own web address · {live ? 'live' : 'waiting for you'}</h3>
      <p className="font-tech text-sm break-all"><a href={`https://${domain}`} target="_blank" rel="noreferrer" className="underline">{domain}</a></p>
      {!live && (
        <ol className="text-sm grid gap-1 list-decimal pl-5">
          <li>Cloudflare → Workers &amp; Pages → woriki → Custom domains → Set up a domain: <b className="font-tech">{domain}</b>. Wait until it says Active (the seller’s CNAME points to woriki.pages.dev).</li>
          <li>Cloudflare → Turnstile → the woriki.app widget → Hostnames: add <b className="font-tech">{domain}</b>. Without it, buyers cannot pass the “I am human” check at checkout there.</li>
          <li>Supabase → Authentication → URL Configuration → Redirect URLs: add <b className="font-tech">https://{domain}/**</b>.</li>
          <li>Open the address: the store should show. Then switch it live below.</li>
        </ol>
      )}
      <button type="button" disabled={busy} onClick={flip} className={`btn justify-self-start ${live ? '' : 'btn-accent'}`}>{busy ? 'One moment…' : live ? 'Back to waiting' : 'Switch it live'}</button>
    </section>
  );
}

type Review = { id: string; rating: number; comment: string | null; buyer: string; hidden: boolean; hidden_reason: string | null; created_at: string };

/** Reviews from this store's buyers. Founders hide one that breaks the rules (insults, phone numbers, not about the order); logged. */
function StoreReviews({ merchantId, say }: { merchantId: string; say: (m: string) => void }) {
  const [rows, setRows] = useState<Review[] | null>(null);
  const [hiding, setHiding] = useState<Review | null>(null);
  const load = () => supabase?.from('reviews').select('id, rating, comment, buyer, hidden, hidden_reason, created_at').eq('merchant_id', merchantId)
    .order('created_at', { ascending: false }).limit(20).then(({ data }) => setRows((data ?? []) as Review[]));
  useEffect(() => { load(); }, [merchantId]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!rows || rows.length === 0) return null;
  async function flip(r: Review, reason: string | null) {
    const { error } = await supabase!.rpc('admin_hide_review', { p_id: r.id, p_hidden: !r.hidden, p_reason: reason });
    if (error) say(error.message); else { say(r.hidden ? 'Review shown again.' : 'Review hidden.'); load(); }
  }
  return (
    <section className="grid gap-2">
      <h3 className="label text-[11px]">Reviews from buyers · latest 20</h3>
      <ul className="grid">
        {rows.map((r) => (
          <li key={r.id} className={`grid grid-cols-[1fr_auto] gap-3 py-2.5 border-b border-ink/15 text-sm ${r.hidden ? 'opacity-50' : ''}`}>
            <span className="min-w-0"><b>{'★'.repeat(r.rating)}{'☆'.repeat(5 - r.rating)}</b> {r.comment ? `“${r.comment}”` : <span className="muted">no words</span>}
              <span className="muted block">{r.buyer} · {when(r.created_at)}{r.hidden ? ` · hidden: ${r.hidden_reason ?? ''}` : ''}</span></span>
            <button className="btn py-1 self-start" onClick={() => (r.hidden ? flip(r, null) : setHiding(r))}>{r.hidden ? 'Show' : 'Hide'}</button>
          </li>
        ))}
      </ul>
      {hiding && <Confirm title="Hide this review" body="Buyers stop seeing it on the store and Market. Say why: it goes in the audit log." confirm="Hide"
        onCancel={() => setHiding(null)} onConfirm={async (reason) => { await flip(hiding, reason ?? null); setHiding(null); }} />}
    </section>
  );
}

type AuditRows = Parameters<typeof AuditList>[0]['rows'];

/** A store's or account's latest admin changes: five, the rest of the latest 20 on demand, then the full history (Audit log, downloadable). */
export function RecentAudit({ rows, target, type, name, onChanged, say }: { rows: AuditRows; target: string; type: 'store' | 'user'; name: string; onChanged: () => void; say: (m: string) => void }) {
  const [all, setAll] = useState(false);
  const FEW = 5;
  return (
    <div className="grid gap-2">
      <AuditList rows={all ? rows : rows.slice(0, FEW)} onChanged={onChanged} say={say} />
      <div className="flex flex-wrap gap-x-5 gap-y-2 items-center">
        {rows.length > FEW && <button type="button" className="label text-[10px] underline" onClick={() => setAll((v) => !v)} aria-expanded={all}>{all ? 'Show fewer' : `Show ${rows.length - FEW} more`}</button>}
        {rows.length > 0 && <Link className="label text-[10px] underline" to={`/admin/audit?target=${encodeURIComponent(target)}&kind=${type}&name=${encodeURIComponent(name)}`}>Full history and download →</Link>}
      </div>
    </div>
  );
}

/** Admin changes with their Undo buttons. */
export function AuditList({ rows, onChanged, say }: { rows: { id: number; action: string; summary: string; reason: string | null; created_at: string; undoable: boolean; undone_at: string | null; admin?: string }[]; onChanged: () => void; say: (m: string) => void }) {
  const [busy, setBusy] = useState<number | null>(null);
  if (rows.length === 0) return <p className="muted">No admin changes yet.</p>;
  return (
    <ul className="grid">
      {rows.map((a) => (
        <li key={a.id} className={`grid grid-cols-[1fr_auto] gap-3 py-2.5 border-b border-ink/15 text-sm ${a.undone_at ? 'opacity-50' : ''}`}>
          <span className="min-w-0">
            <span className="block">{a.summary}</span>
            <span className="muted">{a.admin ? `${a.admin} · ` : ''}{when(a.created_at)}{a.reason ? ` · “${a.reason}”` : ''}{a.undone_at ? ' · undone' : ''}</span>
          </span>
          {a.undoable && !a.undone_at && (
            <button className="btn py-1 self-start" disabled={busy === a.id} onClick={async () => {
              setBusy(a.id);
              try { await api.undo(a.id); say('Undone.'); onChanged(); } catch (e) { say((e as Error).message); }
              setBusy(null);
            }}>Undo</button>
          )}
        </li>
      ))}
    </ul>
  );
}
