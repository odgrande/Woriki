import { useEffect, useState } from 'react';
import { Mail } from 'lucide-react';
import { api, when, type PartnerRow } from '../../lib/admin';
import { Chips, Confirm, Empty, Err, Head, Pager, Pill, useFlash, useLoad } from './ui';

const KIND: Record<string, string> = { market: 'Market association', logistics: 'Courier or logistics', finance: 'Bank or fintech', training: 'Trainer or consultant', agency: 'Agency or marketing', supplier: 'Supplier or manufacturer', other: 'Other' };
const STATUS: Record<string, string> = { new: 'New', talking: 'Talking', partner: 'Partner', declined: 'Declined' };
const PILL: Record<string, string> = { new: 'suspended', talking: 'pending', partner: 'active', declined: 'banned' };

/** Applications from /partner. Reply by email, keep a status and a note; every change is logged. */
export default function Partners() {
  const [status, setStatus] = useState<string | null>('new');
  const [offset, setOffset] = useState(0);
  const [size, setSize] = useState(50);
  const [ask, setAsk] = useState<{ r: PartnerRow; to: string } | null>(null);
  const [flash, say] = useFlash();
  useEffect(() => { setOffset(0); }, [status, size]);
  const list = useLoad(() => api.partners(status, size, offset), [status, size, offset]);
  const rows = list.data?.rows ?? [];
  const c = list.data?.counts ?? {};
  const n = (k: string) => Number(c[k] ?? 0);
  const total = status ? n(status) : Object.values(c).reduce((a, b) => a + Number(b), 0);
  return (
    <>
      <Head title="Partners" sub="Organisations that applied from woriki.app/partner. Reply by email, then keep the status here." />
      <div className="p-5 lg:px-8 border-beam-b">
        <Chips value={status} onChange={setStatus} options={[...Object.keys(STATUS).map((k) => ({ v: k, label: STATUS[k], n: list.data ? n(k) : undefined })), { v: null, label: 'All' }]} />
      </div>
      {list.error && <Err>{list.error}</Err>}
      <ul className="divide-y-2 divide-ink border-beam-b">
        {rows.map((r) => (
          <li key={r.id} className="p-5 lg:px-8 grid gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <Pill v={PILL[r.status]}>{STATUS[r.status]}</Pill>
              <b>{r.org}</b><span className="label text-[10px]">{KIND[r.kind] ?? r.kind}</span>
              <span className="muted ml-auto">{when(r.created_at)}</span>
            </div>
            <p className="text-sm whitespace-pre-wrap max-w-[80ch] [overflow-wrap:anywhere]">{r.message}</p>
            <p className="text-sm"><b>{r.contact}</b> · <span className="font-tech text-xs">{r.email}{r.phone ? ` · ${r.phone}` : ''}</span>{r.city ? ` · ${r.city}` : ''}{r.reach ? ` · works with ${r.reach} traders` : ''}</p>
            {r.website && <p className="text-xs font-tech [overflow-wrap:anywhere]">{r.website}</p>}
            {r.admin_note && <p className="text-sm border-l-4 border-ink pl-3"><span className="muted">Note:</span> {r.admin_note}</p>}
            <div className="flex flex-wrap gap-1.5">
              <a href={`mailto:${r.email}?subject=${encodeURIComponent('Woriki partnership: ' + r.org)}`} className="btn py-1.5 px-2.5 text-[10px]"><Mail className="w-3.5 h-3.5" /> Reply</a>
              {Object.keys(STATUS).filter((k) => k !== r.status).map((k) => (
                <button key={k} onClick={() => setAsk({ r, to: k })} className={`btn py-1.5 px-2.5 text-[10px] ${k === 'partner' ? 'btn-dark' : ''}`}>Mark {STATUS[k].toLowerCase()}</button>
              ))}
            </div>
          </li>
        ))}
      </ul>
      {list.data && rows.length === 0 && <Empty>{status === 'new' ? 'No new applications.' : 'Nothing here.'}</Empty>}
      <Pager offset={offset} total={total} size={size} onPage={setOffset} onSize={setSize} />
      {ask && (
        <Confirm title={`${ask.r.org}: ${STATUS[ask.to]}`} body="Add a note for the team (optional). The applicant is not emailed; reply to them yourself." reason confirm="Save"
          onCancel={() => setAsk(null)} onConfirm={async (note) => { await api.setPartner(ask.r.id, ask.to, note); setAsk(null); list.reload(); say('Saved. It is in the audit log.'); }} />
      )}
      {flash}
    </>
  );
}
