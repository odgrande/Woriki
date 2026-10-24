import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Check, ExternalLink, Search, X } from 'lucide-react';
import { api, when } from '../../lib/admin';
import { Chips, Confirm, Empty, Err, Head, Pager, Pill, Scroll, useDebounced, useFlash, useLoad } from './ui';

/**
 * New stores waiting for Woriki. Finished stores (3 products, WhatsApp,
 * town) come first, oldest first, so the ones ready to look at are always
 * on top. Tick many and approve them in one go; decline needs a reason the
 * seller sees. Every decision is in the audit log and can be undone.
 */
export default function Approvals() {
  const [q, setQ] = useState('');
  const query = useDebounced(q.trim());
  const [state, setState] = useState<'pending' | 'declined'>('pending');
  const [finished, setFinished] = useState<'yes' | 'no' | null>('yes');
  const [offset, setOffset] = useState(0);
  const [size, setSize] = useState(50);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [ask, setAsk] = useState<{ ids: string[]; decision: 'approved' | 'declined' | 'pending' } | null>(null);
  const [flash, say] = useFlash();
  useEffect(() => { setOffset(0); setPicked(new Set()); }, [query, state, finished, size]);
  const list = useLoad(() => api.approvals(state, finished === null ? null : finished === 'yes', query, size, offset), [state, finished, query, size, offset]);
  const rows = list.data?.rows ?? [];
  const c = list.data?.counts;
  const total = state === 'declined' ? Number(c?.declined ?? 0)
    : finished === 'yes' ? Number(c?.pending_finished ?? 0)
    : finished === 'no' ? Number(c?.pending ?? 0) - Number(c?.pending_finished ?? 0) : Number(c?.pending ?? 0);
  const toggle = (id: string) => setPicked((p) => { const n = new Set(p); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const allOn = rows.length > 0 && rows.every((r) => picked.has(r.id));

  return (
    <>
      <Head title="Approvals" sub="New stores wait here until a Woriki admin approves them. Their owners can set up meanwhile; buyers see “coming soon”. Finished stores come first." />
      <div className="p-5 lg:px-8 border-beam-b grid gap-3">
        <label className="relative max-w-md">
          <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 opacity-50" aria-hidden />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search store name or link" className="field pl-9" aria-label="Search stores" />
        </label>
        <Chips value={state} onChange={(v) => setState((v ?? 'pending') as 'pending' | 'declined')} options={[
          { v: 'pending', label: 'Waiting', n: c ? Number(c.pending) : undefined }, { v: 'declined', label: 'Declined', n: c ? Number(c.declined) : undefined }]} />
        {state === 'pending' && <Chips value={finished} onChange={setFinished} options={[
          { v: 'yes', label: 'Finished · ready to look at', n: c ? Number(c.pending_finished) : undefined },
          { v: 'no', label: 'Still setting up', n: c ? Number(c.pending) - Number(c.pending_finished) : undefined },
          { v: null, label: 'All waiting' }]} />}
      </div>

      {picked.size > 0 && (
        <div className="sticky top-0 z-10 bg-ink text-concrete px-5 lg:px-8 py-3 flex flex-wrap items-center gap-3">
          <span className="label text-[11px]">{picked.size} selected</span>
          {state === 'pending' && <button onClick={() => setAsk({ ids: [...picked], decision: 'approved' })} className="btn btn-accent py-2"><Check className="w-4 h-4" /> Approve {picked.size}</button>}
          {state === 'pending' && <button onClick={() => setAsk({ ids: [...picked], decision: 'declined' })} className="btn py-2 bg-concrete text-rebar"><X className="w-4 h-4" /> Decline {picked.size}</button>}
          {state === 'declined' && <button onClick={() => setAsk({ ids: [...picked], decision: 'pending' })} className="btn py-2 bg-concrete text-rebar">Look again ({picked.size})</button>}
          <button onClick={() => setPicked(new Set())} className="label text-[10px] underline ml-auto">Clear</button>
        </div>
      )}

      {list.error && <Err>{list.error}</Err>}
      <Scroll>
        <table className="w-full text-sm min-w-[820px]">
          <thead className="label text-[10px] text-left">
            <tr>
              <th className="px-4 py-3 border-b-2 border-ink w-10"><input type="checkbox" aria-label="Select all on this page" checked={allOn}
                onChange={() => setPicked(allOn ? new Set() : new Set(rows.map((r) => r.id)))} className="w-4 h-4 accent-[#FF3300]" /></th>
              {['Store', 'Owner', 'Ready?', 'Where', 'Waiting', ''].map((h) => <th key={h} className="px-4 py-3 font-normal border-b-2 border-ink">{h}</th>)}
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.id} className={`border-b border-ink/15 ${picked.has(r.id) ? 'bg-paper' : ''}`}>
                <td className="px-4 py-3"><input type="checkbox" aria-label={`Select ${r.name}`} checked={picked.has(r.id)} onChange={() => toggle(r.id)} className="w-4 h-4 accent-[#FF3300]" /></td>
                <td className="px-4 py-3">
                  <b className="block">{r.name}</b>
                  <span className="muted">/s/{r.slug} · {r.kind === 'wholesale' ? 'wholesale only' : r.kind === 'retail' ? 'retail only' : 'wholesale + retail'}</span>
                  {r.approval_note && <span className="block text-xs text-signal mt-1">Declined: {r.approval_note}</span>}
                </td>
                <td className="px-4 py-3 font-tech text-xs truncate max-w-[200px]">{r.owner_email ?? '—'}</td>
                <td className="px-4 py-3">{r.finished ? <Pill v="active">finished</Pill> : <span className="muted">{r.products} products{r.whatsapp_phone ? '' : ' · no WhatsApp'}{r.city ? '' : ' · no town'}</span>}</td>
                <td className="px-4 py-3 muted">{[r.market, r.city].filter(Boolean).join(', ') || '—'}</td>
                <td className="px-4 py-3 muted">{when(r.created_at)}</td>
                <td className="px-4 py-3">
                  <div className="flex gap-1.5 justify-end">
                    <Link to={`/admin/stores?id=${r.id}`} className="btn py-1.5 px-2.5 text-[10px]" title="Details, and work inside its dashboard"><ExternalLink className="w-3.5 h-3.5" /> Look</Link>
                    {state === 'pending' && <button onClick={() => setAsk({ ids: [r.id], decision: 'approved' })} className="btn btn-accent py-1.5 px-2.5 text-[10px]">Approve</button>}
                    {state === 'pending' && <button onClick={() => setAsk({ ids: [r.id], decision: 'declined' })} className="btn py-1.5 px-2.5 text-[10px]">Decline</button>}
                    {state === 'declined' && <button onClick={() => setAsk({ ids: [r.id], decision: 'pending' })} className="btn py-1.5 px-2.5 text-[10px]">Look again</button>}
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {list.data && rows.length === 0 && <Empty>{state === 'pending' ? (finished === 'yes' ? 'No finished stores waiting. All caught up.' : 'Nobody waiting here.') : 'No declined stores.'}</Empty>}
      </Scroll>
      <Pager offset={offset} total={total} size={size} onPage={setOffset} onSize={setSize} />

      {ask && (
        <Confirm
          title={ask.decision === 'approved' ? `Approve ${ask.ids.length === 1 ? 'this store' : `${ask.ids.length} stores`}` : ask.decision === 'declined' ? `Decline ${ask.ids.length === 1 ? 'this store' : `${ask.ids.length} stores`}` : 'Put back in the queue'}
          body={ask.decision === 'approved'
            ? 'They get an email and a notice. Once finished and switched to Live, buyers can shop them and they can list on Market.'
            : ask.decision === 'declined' ? 'They keep their store and dashboard, and get an email with your reason so they can fix it.'
            : 'They go back to “waiting” for another look.'}
          danger={ask.decision === 'declined'} reason={ask.decision === 'declined'}
          confirm={ask.decision === 'approved' ? 'Approve' : ask.decision === 'declined' ? 'Decline' : 'Put back'}
          onCancel={() => setAsk(null)}
          onConfirm={async (reason) => {
            const n = await api.setApproval(ask.ids, ask.decision, reason);
            setAsk(null); setPicked(new Set()); list.reload();
            say(`${n} store${n === 1 ? '' : 's'} ${ask.decision === 'approved' ? 'approved' : ask.decision === 'declined' ? 'declined' : 'back in the queue'}. Undo from the audit log.`);
          }} />
      )}
      {flash}
    </>
  );
}
