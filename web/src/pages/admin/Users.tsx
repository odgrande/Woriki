import { useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Search } from 'lucide-react';
import { naira } from '../../lib/money';
import { api, when } from '../../lib/admin';
import { RecentAudit } from './Stores';
import { Chips, Confirm, Drawer, Empty, Err, Head, Pager, Pill, Scroll, useDebounced, useFlash, useLoad } from './ui';
import DeletePanel from './DeletePanel';

export default function Users() {
  const [params, setParams] = useSearchParams();
  const [q, setQ] = useState(params.get('q') ?? '');
  const query = useDebounced(q.trim());
  const status = params.get('status');
  const sort = params.get('sort') ?? 'new';
  const [offset, setOffset] = useState(0);
  const [size, setSize] = useState(50);
  const [open, setOpen] = useState<string | null>(params.get('id'));
  useEffect(() => { setOffset(0); }, [query, status, sort, size]);
  const list = useLoad(() => api.users(query, status, offset, size, sort), [query, status, offset, size, sort]);
  const counts = useLoad(() => api.counts(), []);
  const u = counts.data?.users;
  const set = (k: string, v: string | null) => { const p = new URLSearchParams(params); if (v) p.set(k, v); else p.delete(k); setParams(p, { replace: true }); };

  return (
    <>
      <Head title="Accounts" sub="Everyone who has signed in: sellers, their staff and buyers. Suspend, ban, reactivate or message one person." />
      <div className="p-5 lg:px-8 border-beam-b grid gap-3">
        <div className="flex flex-wrap gap-2 items-center">
          <label className="relative flex-1 min-w-[220px] max-w-md">
            <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 opacity-50" aria-hidden />
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search by email" className="field pl-9" aria-label="Search accounts" />
          </label>
          <select value={sort} onChange={(e) => set('sort', e.target.value === 'new' ? null : e.target.value)} className="field w-auto py-2 text-xs" aria-label="Sort">
            <option value="new">Newest first</option><option value="old">Oldest first</option><option value="seen">Signed in most recently</option>
          </select>
        </div>
        <Chips value={status} onChange={(v) => set('status', v)} options={[
          { v: null, label: 'All', n: u ? Number(u.all) : undefined }, { v: 'active', label: 'Active', n: u ? Number(u.all) - Number(u.suspended) - Number(u.banned) : undefined },
          { v: 'suspended', label: 'Suspended', n: u ? Number(u.suspended) : undefined }, { v: 'banned', label: 'Banned', n: u ? Number(u.banned) : undefined }]} />
      </div>
      {list.error && <Err>{list.error}</Err>}
      <Scroll>
        <table className="w-full text-sm min-w-[720px]">
          <thead className="label text-[10px] text-left">
            <tr>{['Email', 'Status', 'Stores', 'Orders as buyer', 'Joined', 'Last sign-in'].map((h) => <th key={h} className="px-4 py-3 font-normal border-b-2 border-ink">{h}</th>)}</tr>
          </thead>
          <tbody>
            {(list.data ?? []).map((r) => (
              <tr key={r.id} onClick={() => setOpen(r.id)} className="border-b border-ink/15 hover:bg-paper cursor-pointer">
                <td className="px-4 py-3 font-tech text-xs">{r.email}{r.is_admin && <span className="ml-2"><Pill v="rule">admin</Pill></span>}</td>
                <td className="px-4 py-3"><Pill v={r.status} /></td>
                <td className="px-4 py-3 truncate max-w-[220px]">{r.stores ?? '—'}</td>
                <td className="px-4 py-3 tabular-nums">{r.buyer_orders}</td>
                <td className="px-4 py-3 muted">{when(r.created_at)}</td>
                <td className="px-4 py-3 muted">{when(r.last_sign_in_at)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {list.data && list.data.length === 0 && <Empty>No accounts match.</Empty>}
      </Scroll>
      <Pager offset={offset} total={Number(list.data?.[0]?.total ?? 0)} size={size} onPage={setOffset} onSize={setSize} />
      {open && <UserDetail id={open} onClose={() => { setOpen(null); list.reload(); }} />}
    </>
  );
}

type Ask = { title: string; body?: string; danger?: boolean; reason?: boolean; confirm: string; run: (reason: string) => Promise<unknown>; extra?: React.ReactNode };

function UserDetail({ id, onClose }: { id: string; onClose: () => void }) {
  const nav = useNavigate();
  const d = useLoad(() => api.user(id), [id]);
  const [ask, setAsk] = useState<Ask | null>(null);
  const [until, setUntil] = useState('');
  const [flash, say] = useFlash();
  const [msg, setMsg] = useState({ title: '', body: '', level: 'info', ack: false });
  const u = d.data?.user as { email: string; created_at: string; last_sign_in_at: string | null } | undefined;
  const flag = d.data?.flag as { status: string; reason: string | null; until: string | null } | null | undefined;
  const isAdmin = Boolean(d.data?.is_admin);
  const stores = (d.data?.stores ?? []) as { id: string; name: string; slug: string; role: string; status: string }[];
  const buyer = (d.data?.buyer ?? []) as { id: string; store: string; name: string; phone: string; wholesale: string }[];
  const orders = (d.data?.orders ?? []) as { id: string; reference: string; status: string; subtotal_kobo: number; created_at: string; store: string }[];
  const audit = (d.data?.audit ?? []) as { id: number; action: string; summary: string; reason: string | null; created_at: string; undoable: boolean; undone_at: string | null }[];
  const status = flag && (!flag.until || Date.parse(flag.until) > Date.now()) ? flag.status : 'active';
  const closing = useLoad(() => api.accountDeletion(id), [id]);

  const setStatus = (s: string, title: string, body: string) => setAsk({
    title, body, danger: s !== 'active', reason: s !== 'active', confirm: title.split(' ')[0],
    run: async (reason) => {
      const r = await api.setUser(id, s, s === 'suspended' && until ? new Date(`${until}T23:59:00+01:00`).toISOString() : null, reason);
      say(r.sign_in === 'updated' ? 'Saved. Sign-in updated.' : r.sign_in); d.reload();
    },
  });

  if (d.error) return <Drawer title="Account" onClose={onClose}><Err>{d.error}</Err></Drawer>;
  if (!u) return <Drawer title="Account" onClose={onClose}><p className="muted">Loading…</p></Drawer>;
  return (
    <Drawer title={u.email} onClose={onClose}>
      <div className="flex flex-wrap gap-2 items-center"><Pill v={status} />{isAdmin && <Pill v="rule">admin</Pill>}
        <span className="muted">joined {when(u.created_at)} · last sign-in {when(u.last_sign_in_at)}</span></div>
      {status !== 'active' && flag?.reason && <p className="text-sm border-l-4 border-signal pl-3">Reason given: {flag.reason}{flag.until ? ` · until ${new Date(flag.until).toLocaleDateString('en-NG')}` : ''}</p>}

      {isAdmin ? <p className="text-sm opacity-80">Admins are added and removed only in the Supabase SQL editor, so nobody can lock out an owner from here.</p> : (
        <section className="grid gap-2">
          <h3 className="label text-[11px]">Status</h3>
          <div className="flex flex-wrap gap-2 items-end">
            {status !== 'active' && <button className="btn" onClick={() => setStatus('active', 'Reactivate account', 'They can sign in again and get their stores back.')}>Reactivate</button>}
            {status === 'active' && <label className="grid gap-1"><span className="muted">Suspend until (empty: until you lift it)</span>
              <input type="date" value={until} onChange={(e) => setUntil(e.target.value)} className="field py-2 w-auto" /></label>}
            {status === 'active' && <button className="btn" onClick={() => setStatus('suspended', 'Suspend account', 'They cannot sign in and lose access to their stores until the date, or until you reactivate them.')}>Suspend</button>}
            {status === 'active' && <button className="btn btn-accent" onClick={() => setStatus('banned', 'Ban account', 'They cannot sign in again. You can undo this from the log.')}>Ban</button>}
          </div>
          {status !== 'active' && <p className="muted">To {status === 'suspended' ? 'ban' : 'suspend'} this account instead, reactivate it first. Each step is logged and can be undone.</p>}
        </section>
      )}

      <section className="grid gap-2">
        <h3 className="label text-[11px]">Message this person</h3>
        <p className="muted -mt-1">Pops up when they next open their dashboard or account page.</p>
        <input value={msg.title} onChange={(e) => setMsg({ ...msg, title: e.target.value })} maxLength={120} placeholder="Title" className="field" />
        <textarea value={msg.body} onChange={(e) => setMsg({ ...msg, body: e.target.value })} maxLength={2000} rows={3} placeholder="Message" className="field" />
        <div className="flex flex-wrap gap-2 items-center">
          <select value={msg.level} onChange={(e) => setMsg({ ...msg, level: e.target.value })} className="field w-auto py-2 text-xs">
            <option value="info">Information</option><option value="success">Good news</option><option value="warning">Warning</option><option value="rule">Rule · must agree</option>
          </select>
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={msg.ack || msg.level === 'rule'} onChange={(e) => setMsg({ ...msg, ack: e.target.checked })} /> Must tap “I understand”</label>
          <button className="btn btn-dark ml-auto" disabled={!msg.title.trim() || !msg.body.trim()} onClick={async () => {
            try { await api.announce({ audience: 'user', user: id, title: msg.title, body: msg.body, level: msg.level, require_ack: msg.ack || msg.level === 'rule' }); setMsg({ title: '', body: '', level: 'info', ack: false }); say('Sent.'); }
            catch (e) { say((e as Error).message); }
          }}>Send</button>
        </div>
      </section>

      <section className="grid gap-2">
        <h3 className="label text-[11px]">Stores</h3>
        {stores.length === 0 ? <p className="muted">Not on any store team.</p> : <ul className="grid gap-1 text-sm">{stores.map((s) => (
          <li key={s.id} className="flex justify-between gap-2"><button className="font-bold hover:text-signal" onClick={() => nav(`/admin/stores?id=${s.id}`)}>{s.name}</button>
            <span className="flex gap-1"><Pill v={s.role === 'owner' ? 'pro' : 'free'}>{s.role}</Pill><Pill v={s.status} /></span></li>
        ))}</ul>}
      </section>

      <section className="grid gap-2">
        <h3 className="label text-[11px]">As a buyer</h3>
        {buyer.length === 0 ? <p className="muted">No buyer records.</p> : <ul className="grid gap-2 text-sm">{buyer.map((b) => (
          <li key={b.id} className="grid grid-cols-[1fr_auto] gap-2 items-center">
            <span className="min-w-0"><b>{b.store}</b> · {b.name} · <span className="font-tech text-xs">{b.phone}</span></span>
            <select value={b.wholesale} onChange={async (e) => { try { await api.wholesaler(b.id, e.target.value); say('Wholesale status changed.'); d.reload(); } catch (x) { say((x as Error).message); } }}
              className="field w-auto py-1.5 text-xs" aria-label="Wholesale status">
              <option value="none">Retail</option><option value="pending">Wholesale · waiting</option><option value="approved">Wholesale · approved</option><option value="rejected">Wholesale · declined</option>
            </select>
          </li>
        ))}</ul>}
        {orders.length > 0 && <ul className="grid gap-1 text-sm mt-2">{orders.map((o) => (
          <li key={o.id} className="flex justify-between gap-2"><button className="font-tech text-xs hover:text-signal" onClick={() => nav(`/admin/orders?id=${o.id}`)}>{o.reference}</button>
            <span className="truncate opacity-70">{o.store}</span><span className="tabular-nums">{naira(Number(o.subtotal_kobo))}</span><Pill v={o.status} /></li>
        ))}</ul>}
      </section>

      {!isAdmin && (
        <section className="grid gap-2">
          <h3 className="label text-[11px]">Lost phone: authenticator</h3>
          <p className="text-sm opacity-80">Only after checking it is really them (a reply from this email address plus a call on the store’s WhatsApp number, or a video call with ID). This lets them sign in with an email code and set up a new authenticator. It is logged.</p>
          <button className="btn justify-self-start" onClick={() => setAsk({
            title: 'Switch off their authenticator', body: `${u.email} can then sign in with an email code alone until they set up a new one. Write how you checked it is them.`,
            danger: true, reason: true, confirm: 'Switch off',
            run: async (reason) => { const r = await api.resetAuthenticator(u.email, reason ?? ''); say(r.removed ? 'Done. They can set up a new authenticator in Settings.' : 'They had no authenticator set up.'); d.reload(); },
          })}>Switch off authenticator</button>
        </section>
      )}

      <DeletePanel what="account" confirmText={u.email} deleteAfter={closing.data?.delete_after ?? null} say={say}
        blockedReason={isAdmin ? 'A founder’s account cannot be deleted from here.' : null}
        onDelete={async (typed, reason, now) => { await api.deleteAccount(id, typed, reason, now); if (now) onClose(); else { d.reload(); closing.reload(); } }}
        onCancel={async () => { await api.cancelAccountDeletion(id); d.reload(); closing.reload(); }} />

      <section className="grid gap-2">
        <h3 className="label text-[11px]">Admin history for this account</h3>
        <RecentAudit rows={audit} target={id} type="user" name="this account" onChanged={() => d.reload()} say={say} />
      </section>
      {ask && <Confirm {...ask} onCancel={() => setAsk(null)} onConfirm={async (r) => { await ask.run(r); setAsk(null); }} />}
      {flash}
    </Drawer>
  );
}
