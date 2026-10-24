import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ExternalLink, Mail } from 'lucide-react';
import { api, when, type ReportRow } from '../../lib/admin';
import { Chips, Confirm, Empty, Err, Head, Pager, Pill, useFlash, useLoad } from './ui';

export const REASONS: Record<string, string> = {
  fake_payment: 'Fake payment proof', no_show: 'Did not collect / no-show', chargeback: 'Chargeback or reversed payment',
  abusive: 'Abusive', fake_order: 'Fake order', fraud: 'Scam / fraud', not_delivered: 'Paid, never delivered',
  counterfeit: 'Fake goods', wrong_item: 'Wrong or damaged item', bug: 'Bug', idea: 'Idea', other: 'Other',
};
const KIND: Record<string, string> = { buyer: 'Store flags a buyer', store: 'About a store', feedback: 'Feedback' };
const NEXT: Record<string, { to: string; label: string; body: string; danger?: boolean }[]> = {
  open: [
    { to: 'reviewing', label: 'Start review', body: 'Marks it as being looked at. A store that flagged a buyer is told you are looking into it. A store under a fraud review cannot bid for or win the Throne.' },
    { to: 'actioned', label: 'Action taken', body: 'You acted on it (warned, suspended, refunded…). Write what you did.' },
    { to: 'dismissed', label: 'Dismiss', body: 'No action needed. Write why.', danger: true },
  ],
  reviewing: [
    { to: 'actioned', label: 'Action taken', body: 'You acted on it (warned, suspended, refunded…). Write what you did.' },
    { to: 'dismissed', label: 'Dismiss', body: 'No action needed. Write why. Any Throne hold ends.', danger: true },
  ],
  actioned: [{ to: 'open', label: 'Reopen', body: 'Puts it back in the open list.' }],
  dismissed: [{ to: 'open', label: 'Reopen', body: 'Puts it back in the open list.' }],
};

/**
 * Reports from stores (a buyer they think is a fraud) and from anyone (a store,
 * or feedback about Woriki). Answer each one; a store that flagged a buyer gets
 * your note. Every answer is in the audit log.
 */
export default function Reports() {
  const [status, setStatus] = useState<string | null>('open');
  const [kind, setKind] = useState<string | null>(null);
  const [offset, setOffset] = useState(0);
  const [size, setSize] = useState(50);
  const [ask, setAsk] = useState<{ r: ReportRow; to: string; label: string; body: string; danger?: boolean } | null>(null);
  const [flash, say] = useFlash();
  useEffect(() => { setOffset(0); }, [status, kind, size]);
  const list = useLoad(() => api.reports(status, kind, size, offset), [status, kind, size, offset]);
  const rows = list.data?.rows ?? [];
  const c = list.data?.counts ?? {};
  const n = (k: string) => Number(c[k] ?? 0);
  const total = status ? n(status) : Object.values(c).reduce((a, b) => a + Number(b), 0);

  return (
    <>
      <Head title="Reports" sub="Buyers that stores flagged, reports about stores, and feedback about Woriki. Answer each one: a store that flagged a buyer sees your note." />
      <div className="p-5 lg:px-8 border-beam-b grid gap-3">
        <Chips value={status} onChange={setStatus} options={[
          { v: 'open', label: 'Open', n: list.data ? n('open') : undefined }, { v: 'reviewing', label: 'Reviewing', n: list.data ? n('reviewing') : undefined },
          { v: 'actioned', label: 'Action taken', n: list.data ? n('actioned') : undefined }, { v: 'dismissed', label: 'Dismissed', n: list.data ? n('dismissed') : undefined },
          { v: null, label: 'All' }]} />
        <Chips value={kind} onChange={setKind} options={[{ v: null, label: 'Every kind' }, { v: 'buyer', label: 'Buyers flagged' }, { v: 'store', label: 'About stores' }, { v: 'feedback', label: 'Feedback' }]} />
      </div>
      {list.error && <Err>{list.error}</Err>}
      <ul className="divide-y-2 divide-ink border-beam-b">
        {rows.map((r) => (
          <li key={r.id} className="p-5 lg:px-8 grid gap-3">
            <div className="flex flex-wrap items-center gap-2">
              <Pill v={r.status === 'open' ? 'suspended' : r.status === 'actioned' ? 'active' : 'pending'}>{r.status}</Pill>
              <span className="label text-[10px]">{KIND[r.kind]}</span>
              <span className="font-bold">{REASONS[r.reason] ?? r.reason}</span>
              <span className="muted ml-auto">{when(r.created_at)}</span>
            </div>
            <p className="text-sm whitespace-pre-wrap max-w-[80ch] [overflow-wrap:anywhere]">{r.details}</p>
            <div className="grid sm:grid-cols-2 gap-x-6 gap-y-1 text-sm">
              {r.kind === 'buyer' && <>
                <p><span className="muted">Buyer:</span> <b>{r.buyer_name ?? '—'}</b> · <span className="font-tech text-xs">{r.buyer_phone ?? ''}{r.buyer_email ? ` · ${r.buyer_email}` : ''}</span>
                  {Number(r.same_buyer) > 0 && <span className="text-signal font-bold"> · flagged {r.same_buyer} other time{Number(r.same_buyer) === 1 ? '' : 's'}</span>}</p>
                <p><span className="muted">Flagged by:</span> {r.store ?? '—'}{r.order_reference ? ` · order ${r.order_reference}` : ''}</p>
              </>}
              {r.kind === 'store' && <>
                <p><span className="muted">Store:</span> <b>{r.store ?? r.store_text ?? '—'}</b>{!r.store && r.store_text ? <span className="muted"> (no store matched)</span> : null}
                  {r.store_status && r.store_status !== 'active' ? <span className="text-signal"> · {r.store_status}</span> : null}
                  {Number(r.same_store) > 0 && <span className="text-signal font-bold"> · {r.same_store} other report{Number(r.same_store) === 1 ? '' : 's'}</span>}</p>
                {r.order_reference && <p><span className="muted">Order:</span> {r.order_reference}</p>}
              </>}
              {r.reporter_email && <p><span className="muted">From:</span> <a href={`mailto:${r.reporter_email}`} className="underline font-tech text-xs">{r.reporter_email}</a></p>}
            </div>
            {r.admin_note && <p className="text-sm border-l-4 border-ink pl-3"><span className="muted">Woriki’s note:</span> {r.admin_note}</p>}
            <div className="flex flex-wrap gap-1.5">
              {(NEXT[r.status] ?? []).map((a) => (
                <button key={a.to} onClick={() => setAsk({ r, ...a })} className={`btn py-1.5 px-2.5 text-[10px] ${a.to === 'actioned' ? 'btn-dark' : ''}`}>{a.label}</button>
              ))}
              {r.merchant_id && <Link to={`/admin/stores?id=${r.merchant_id}`} className="btn py-1.5 px-2.5 text-[10px]"><ExternalLink className="w-3.5 h-3.5" /> The store</Link>}
              {r.reporter_email && <a href={`mailto:${r.reporter_email}?subject=${encodeURIComponent('Your report to Woriki')}`} className="btn py-1.5 px-2.5 text-[10px]"><Mail className="w-3.5 h-3.5" /> Reply</a>}
            </div>
          </li>
        ))}
      </ul>
      {list.data && rows.length === 0 && <Empty>{status === 'open' ? 'No open reports. All caught up.' : 'Nothing here.'}</Empty>}
      <Pager offset={offset} total={total} size={size} onPage={setOffset} onSize={setSize} />
      {ask && (
        <Confirm title={`${ask.label}: ${REASONS[ask.r.reason] ?? ask.r.reason}`} body={ask.body + (ask.r.kind === 'buyer' && ask.to !== 'open' ? ' The store that flagged this buyer sees your note (or a standard message if you leave it empty).' : '')}
          danger={ask.danger} reason={ask.to !== 'open'} confirm={ask.label} onCancel={() => setAsk(null)}
          onConfirm={async (note) => {
            await api.setReport(ask.r.id, ask.to, note);
            setAsk(null); list.reload(); say('Saved. It is in the audit log.');
          }} />
      )}
      {flash}
    </>
  );
}
