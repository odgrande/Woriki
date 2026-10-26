import { useState } from 'react';
import { Link } from 'react-router-dom';
import { AlertTriangle, Copy } from 'lucide-react';
import { api, when, type PayoutRequest } from '../../lib/admin';
import { naira } from '../../lib/money';
import { Chips, Confirm, Empty, Err, Head, Panel, Pill, Scroll, Tile, useFlash, useLoad } from './ui';

const STATUS: Record<string, string> = { requested: 'To send', paid: 'Sent', declined: 'Declined', cancelled: 'Cancelled by the store' };

/**
 * Until a store's own payment account is ready, buyers pay into Woriki's
 * Bachs account and Woriki owes the store. Each withdrawal is sent from
 * Woriki's bank by hand, then its transfer reference is recorded here; the
 * store is emailed either way, and it is in the audit log.
 */
export default function Payouts() {
  const [status, setStatus] = useState<string | null>('requested');
  const [ask, setAsk] = useState<{ p: PayoutRequest; to: 'paid' | 'declined' } | null>(null);
  const [ref, setRef] = useState('');
  const [flash, say] = useFlash();
  const list = useLoad(() => api.payouts(), [], 60_000);
  const all = list.data?.requests ?? [];
  const rows = status ? all.filter((r) => r.status === status) : all;
  const stores = list.data?.stores ?? [];
  const waiting = all.filter((r) => r.status === 'requested');
  const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);
  const copy = (text: string) => { navigator.clipboard?.writeText(text).then(() => say('Copied'), () => {}); };

  return (
    <>
      <Head title="Payouts" sub="Money buyers paid into Woriki’s payment account for stores not yet paid directly. Send each withdrawal from Woriki’s bank, check the name your bank app shows, then record the transfer reference. We promise sellers 2 working days." />
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-[2px] bg-ink border-beam-b">
        <Tile label="To send now" value={naira(sum(waiting.map((r) => r.amount_kobo)))} note={`${waiting.length} withdrawal${waiting.length === 1 ? '' : 's'}`} hot={waiting.length > 0} onClick={() => setStatus('requested')} />
        <Tile label="Held for stores" value={naira(sum(stores.map((s) => Math.max(s.held_kobo, 0))))} note="Delivered, not paid out yet" />
        <Tile label="On the way" value={naira(sum(stores.map((s) => s.on_the_way_kobo)))} note="Paid, not delivered yet" />
      </div>
      <div className="p-5 lg:px-8 border-beam-b">
        <Chips value={status} onChange={setStatus} options={[
          { v: 'requested', label: 'To send', n: waiting.length }, { v: 'paid', label: 'Sent' }, { v: 'declined', label: 'Declined' },
          { v: 'cancelled', label: 'Cancelled' }, { v: null, label: 'All' }]} />
      </div>
      {list.error && <Err>{list.error}</Err>}
      <ul className="divide-y-2 divide-ink border-beam-b">
        {rows.map((p) => {
          const short = p.status === 'requested' && p.spare_kobo !== null && p.spare_kobo < 0;
          return (
            <li key={p.id} className="p-5 lg:px-8 grid gap-3">
              <div className="flex flex-wrap items-center gap-2">
                <Pill v={p.status === 'requested' ? 'warning' : p.status === 'paid' ? 'success' : 'cancelled'}>{STATUS[p.status]}</Pill>
                <span className="font-tech text-xs">{p.reference}</span>
                <span className="muted">asked {when(p.requested_at)}{p.decided_at ? ` · done ${when(p.decided_at)}` : ''}</span>
              </div>
              <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1">
                <span className="text-2xl font-extrabold tabular-nums">{naira(p.amount_kobo)}</span>
                <Link to={`/admin/stores?id=${encodeURIComponent(p.store.id)}`} className="font-bold underline">{p.store.name}</Link>
              </div>
              <div className="border-2 border-ink bg-paper p-3 grid sm:grid-cols-3 gap-2 text-sm">
                <span><span className="label text-[10px] block">Bank</span>{p.bank.bank}</span>
                <span><span className="label text-[10px] block">Account number</span>
                  <span className="font-tech tracking-widest">{p.bank.account_number}</span>
                  <button onClick={() => copy(p.bank.account_number)} className="ml-2 align-middle opacity-60 hover:opacity-100" aria-label="Copy account number"><Copy className="w-3.5 h-3.5 inline" /></button></span>
                <span><span className="label text-[10px] block">Account name</span><b>{p.bank.account_name}</b></span>
              </div>
              {p.status === 'requested' && p.on_hold && <p className="text-sm font-bold text-signal flex items-center gap-2"><AlertTriangle className="w-4 h-4" /> A fraud report about this store is under review. Hold this until it is settled.</p>}
              {short && <p className="text-sm font-bold text-signal flex items-center gap-2"><AlertTriangle className="w-4 h-4" /> An order was refunded since: the store now has less ready than this. Decline it and ask them to request again.</p>}
              {p.transfer_ref && <p className="text-sm">Transfer reference <b className="font-tech">{p.transfer_ref}</b></p>}
              {p.note && <p className="text-sm">“{p.note}”</p>}
              {p.status === 'requested' && (
                <div className="flex flex-wrap gap-2">
                  <button className="btn btn-dark" onClick={() => { setRef(''); setAsk({ p, to: 'paid' }); }}>I sent it…</button>
                  <button className="btn" onClick={() => setAsk({ p, to: 'declined' })}>Decline…</button>
                </div>
              )}
            </li>
          );
        })}
      </ul>
      {list.data && rows.length === 0 && <Empty>{status === 'requested' ? 'Nothing to send. Stores ask for their money from Verify & get paid.' : 'Nothing here.'}</Empty>}

      <Panel title="What Woriki holds, store by store" note="Biggest first" className="border-beam-b">
        {stores.length === 0 ? <p className="muted">No store has money with Woriki.</p> : (
          <Scroll>
            <table className="w-full text-sm min-w-[640px]">
              <thead><tr className="text-left label text-[10px] border-b-2 border-ink">
                <th className="py-2 pr-3">Store</th><th className="py-2 pr-3 text-right">Ready</th><th className="py-2 pr-3 text-right">Clearing</th>
                <th className="py-2 pr-3 text-right">On the way</th><th className="py-2 pr-3 text-right">Paid out</th><th className="py-2">Bank</th></tr></thead>
              <tbody>
                {stores.map((s) => (
                  <tr key={s.id} className="border-b border-ink/15">
                    <td className="py-2 pr-3"><Link to={`/admin/stores?id=${encodeURIComponent(s.id)}`} className="underline">{s.name}</Link></td>
                    <td className="py-2 pr-3 text-right tabular-nums font-bold">{naira(s.available_kobo)}</td>
                    <td className="py-2 pr-3 text-right tabular-nums">{naira(s.clearing_kobo)}</td>
                    <td className="py-2 pr-3 text-right tabular-nums">{naira(s.on_the_way_kobo)}</td>
                    <td className="py-2 pr-3 text-right tabular-nums">{naira(s.paid_out_kobo)}</td>
                    <td className="py-2">{s.has_bank ? 'Added' : <span className="text-signal font-bold">None yet</span>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Scroll>
        )}
      </Panel>

      {ask && (ask.to === 'paid' ? (
        <Confirm title={`Sent ${naira(ask.p.amount_kobo)} to ${ask.p.store.name}`} reason={false} confirm="Record it"
          body={`Only after the transfer has left Woriki’s bank, to ${ask.p.bank.bank} ${ask.p.bank.account_number} (${ask.p.bank.account_name}). The store is emailed the reference.`}
          onCancel={() => setAsk(null)}
          onConfirm={async () => { await api.setPayout(ask.p.id, 'paid', ref, null); setAsk(null); say('Recorded. The store has been emailed.'); list.reload(); }}>
          <label className="grid gap-1"><span className="label text-[10px]">Bank transfer reference</span>
            <input value={ref} onChange={(e) => setRef(e.target.value)} required minLength={3} maxLength={80} autoComplete="off" className="field" /></label>
        </Confirm>
      ) : (
        <Confirm title={`Decline ${ask.p.reference}`} danger confirm="Decline it"
          body="Nothing is sent and the money stays in the store’s balance. Say why, so they can fix it and ask again."
          onCancel={() => setAsk(null)}
          onConfirm={async (note) => { await api.setPayout(ask.p.id, 'declined', null, note); setAsk(null); say('Declined. The store has been emailed why.'); list.reload(); }} />
      ))}
      {flash}
    </>
  );
}
