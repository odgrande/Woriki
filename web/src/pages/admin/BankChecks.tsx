import { useState } from 'react';
import { ExternalLink } from 'lucide-react';
import { api, when, type PayChangeRow } from '../../lib/admin';
import { Confirm, Empty, Err, Head, useFlash, useLoad } from './ui';

/**
 * Bank details waiting for Woriki: a store's first bank account after its first day, or any
 * change. Buyers keep seeing the earlier details (or none) until approved. Check that the
 * account name matches the store or its owner, and that the owner asked for it (call or email).
 */
export default function BankChecks() {
  const list = useLoad(() => api.payChanges(), []);
  const [ask, setAsk] = useState<{ r: PayChangeRow; approve: boolean } | null>(null);
  const [flash, say] = useFlash();
  const rows = list.data ?? [];
  return (
    <>
      <Head title="Bank details" sub="New or changed bank details wait here before buyers see them. Approve only when the account name fits the store and the owner confirms the change." />
      {list.error && <Err>{list.error}</Err>}
      <ul className="divide-y-2 divide-ink border-beam-b">
        {rows.map((r) => (
          <li key={r.id} className="p-5 lg:px-8 grid gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <b>{r.name}</b>
              <a href={`/s/${r.slug}`} target="_blank" rel="noreferrer" className="font-tech text-xs underline flex items-center gap-1">/s/{r.slug} <ExternalLink className="w-3 h-3" /></a>
              <span className="muted ml-auto">{when(r.pay_note_pending_at)}</span>
            </div>
            <p className="text-sm"><span className="muted">Now:</span> {r.pay_note ?? <i>none yet</i>}</p>
            <p className="text-sm font-bold"><span className="muted font-normal">Asked for:</span> {r.pay_note_pending}</p>
            {r.pending_check?.checked
              ? <p className={`text-sm font-bold ${r.pending_check.matched ? '' : 'text-signal'}`}>Bank says: {r.pending_check.account_name} · {r.pending_check.matched ? 'matches the store' : 'does NOT match the store name: ask the owner why'}</p>
              : <p className="text-sm text-signal font-bold">Not checked with the bank (typed by the seller): confirm with the owner before approving.</p>}
            <p className="text-xs muted">Owner {r.owner_email ?? '—'} · {r.orders_90d} orders in 90 days{r.first_day ? ' · new store (first day)' : ''}</p>
            <div className="flex flex-wrap gap-1.5">
              <button onClick={() => setAsk({ r, approve: true })} className="btn btn-dark py-1.5 px-2.5 text-[10px]">Approve</button>
              <button onClick={() => setAsk({ r, approve: false })} className="btn py-1.5 px-2.5 text-[10px]">Decline</button>
            </div>
          </li>
        ))}
      </ul>
      {list.data && rows.length === 0 && <Empty>No bank details waiting.</Empty>}
      {ask && (
        <Confirm title={`${ask.r.name}: ${ask.approve ? 'approve' : 'decline'} bank details`}
          body={ask.approve ? `Buyers will pay to: ${ask.r.pay_note_pending}. The store is told.` : 'Buyers keep seeing the earlier details. The store is told your reason.'}
          danger={!ask.approve} reason={!ask.approve} confirm={ask.approve ? 'Approve' : 'Decline'} onCancel={() => setAsk(null)}
          onConfirm={async (note) => { await api.reviewPayChange(ask.r.id, ask.approve, note); setAsk(null); list.reload(); say('Saved. It is in the audit log.'); }} />
      )}
      {flash}
    </>
  );
}
