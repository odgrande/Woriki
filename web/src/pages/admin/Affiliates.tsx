import { useState } from 'react';
import { Mail } from 'lucide-react';
import { api, when, type AffiliateRow } from '../../lib/admin';
import { nairaExact } from '../../lib/money';
import { Chips, Confirm, Empty, Err, Head, Pill, useFlash, useLoad } from './ui';

const STATUS: Record<string, string> = { pending: 'Waiting', approved: 'Approved', paused: 'Paused', declined: 'Declined' };
const PILL: Record<string, string> = { pending: 'suspended', approved: 'active', paused: 'pending', declined: 'banned' };
const MIN = 1000000;

/** Woriki Affiliate: approve applications, see what each affiliate brought and is owed, record bank transfers. */
export default function Affiliates() {
  const [status, setStatus] = useState<string | null>('pending');
  const list = useLoad(() => api.affiliates(status), [status]);
  const [ask, setAsk] = useState<{ a: AffiliateRow; to: string } | null>(null);
  const [pay, setPay] = useState<AffiliateRow | null>(null);
  const [flash, say] = useFlash();
  const rows = list.data ?? [];
  return (
    <>
      <Head title="Affiliates" sub="People who bring sellers. They earn 20% of each referred store’s Pro payments for its first 12 months, paid by bank transfer once ₦10,000 is owed." />
      <div className="p-5 lg:px-8 border-beam-b"><Chips value={status} onChange={setStatus} options={[...Object.keys(STATUS).map((k) => ({ v: k, label: STATUS[k] })), { v: null, label: 'All' }]} /></div>
      {list.error && <Err>{list.error}</Err>}
      <ul className="divide-y-2 divide-ink border-beam-b">
        {rows.map((a) => (
          <li key={a.id} className="p-5 lg:px-8 grid gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <Pill v={PILL[a.status]}>{STATUS[a.status]}</Pill><b>{a.name}</b><span className="font-tech text-xs">{a.code}</span>
              <span className="muted ml-auto">{when(a.created_at)}</span>
            </div>
            <p className="text-sm whitespace-pre-wrap max-w-[80ch]">{a.how}</p>
            <p className="text-sm font-tech text-xs">{a.email}{a.phone ? ` · ${a.phone}` : ''}{a.website ? ` · ${a.website}` : ''}</p>
            <p className="text-sm">{a.stores} store{Number(a.stores) === 1 ? '' : 's'} · earned {nairaExact(Number(a.earned_kobo))} · <b>owed {nairaExact(Number(a.owed_kobo))}</b>
              {a.bank ? <span className="muted"> · pays to {a.bank} {a.bank_account} ({a.bank_name})</span> : <span className="text-signal"> · no bank details yet</span>}</p>
            {a.admin_note && <p className="text-sm border-l-4 border-ink pl-3"><span className="muted">Note:</span> {a.admin_note}</p>}
            <div className="flex flex-wrap gap-1.5">
              <a href={`mailto:${a.email}?subject=${encodeURIComponent('Woriki Affiliate')}`} className="btn py-1.5 px-2.5 text-[10px]"><Mail className="w-3.5 h-3.5" /> Email</a>
              {Object.keys(STATUS).filter((k) => k !== a.status && k !== 'pending').map((k) => (
                <button key={k} onClick={() => setAsk({ a, to: k })} className={`btn py-1.5 px-2.5 text-[10px] ${k === 'approved' ? 'btn-dark' : ''}`}>{k === 'approved' ? 'Approve' : k === 'paused' ? 'Pause' : 'Decline'}</button>
              ))}
              {a.status === 'approved' && Number(a.owed_kobo) >= MIN && a.bank && <button onClick={() => setPay(a)} className="btn btn-accent py-1.5 px-2.5 text-[10px]">Record payment ({nairaExact(Number(a.owed_kobo))})</button>}
            </div>
          </li>
        ))}
      </ul>
      {list.data && rows.length === 0 && <Empty>{status === 'pending' ? 'No applications waiting.' : 'Nothing here.'}</Empty>}
      {ask && (
        <Confirm title={`${ask.a.name}: ${STATUS[ask.to]}`} body={ask.to === 'approved' ? 'Their link starts working and they are emailed.' : 'They are emailed your reason.'}
          danger={ask.to !== 'approved'} reason confirm="Save" onCancel={() => setAsk(null)}
          onConfirm={async (note) => { await api.setAffiliate(ask.a.id, ask.to, note); setAsk(null); list.reload(); say('Saved. It is in the audit log.'); }} />
      )}
      {pay && (
        <Confirm title={`Pay ${pay.name} ${nairaExact(Number(pay.owed_kobo))}`} body={`First send ${nairaExact(Number(pay.owed_kobo))} from Woriki's bank to ${pay.bank} ${pay.bank_account} (${pay.bank_name}); check the name matches. Then type the transfer reference here. They are emailed.`}
          reason confirm="Record payment" onCancel={() => setPay(null)}
          onConfirm={async (ref) => { await api.payAffiliate(pay.id, ref); setPay(null); list.reload(); say('Payment recorded.'); }} />
      )}
      {flash}
    </>
  );
}
