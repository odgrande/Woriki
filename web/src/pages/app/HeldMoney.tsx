import { useCallback, useEffect, useState } from 'react';
import { Landmark, Wallet } from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { friendlyError } from '../../lib/auth';
import { koboToInput, naira, parseNaira } from '../../lib/money';

export type Overview = {
  on_the_way_kobo: number; clearing_kobo: number; cleared_kobo: number; paid_out_kobo: number; requested_kobo: number;
  available_kobo: number; held_kobo: number; min_kobo: number; clear_days: number; bank_wait_hours: number;
  bank: { bank: string; last4: string; account_name: string; changed_at: string } | null;
  bank_ready_at: string | null; on_hold: boolean;
  payouts: { id: number; reference: string; amount_kobo: number; status: 'requested' | 'paid' | 'declined' | 'cancelled'; requested_at: string;
    decided_at: string | null; transfer_ref: string | null; note: string | null; bank: string }[];
};

// Banks and money apps Nigerian sellers use most; anything else goes in "Other".
export const BANKS = ['Access Bank', 'Carbon', 'Ecobank', 'FairMoney', 'FCMB', 'Fidelity Bank', 'First Bank', 'Globus Bank', 'GTBank', 'Jaiz Bank',
  'Keystone Bank', 'Kuda', 'Lotus Bank', 'Moniepoint', 'Opay', 'Paga', 'Palmpay', 'Parallex Bank', 'Polaris Bank', 'Providus Bank',
  'Stanbic IBTC', 'Standard Chartered', 'Sterling Bank', 'SunTrust Bank', 'Taj Bank', 'Titan Trust Bank', 'UBA', 'Union Bank', 'Unity Bank',
  'VFD Microfinance Bank', 'Wema Bank (ALAT)', 'Zenith Bank'];

const when = (iso: string) => new Date(iso).toLocaleString('en-NG', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
const STATUS: Record<string, string> = { requested: 'With Woriki', paid: 'Sent', declined: 'Not sent', cancelled: 'Cancelled' };

/**
 * Until the store's own payment account is ready, buyers pay into Woriki's
 * and Woriki owes it to the store. This shows what is held, and withdraws it.
 */
export default function HeldMoney({ merchantId, direct }: { merchantId: string; direct: boolean }) {
  const [o, setO] = useState<Overview | null>(null);
  const [amount, setAmount] = useState('');
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);

  const load = useCallback(async () => {
    const { data } = await supabase!.rpc('payout_overview', { p_merchant: merchantId });
    const v = data as Overview | null;
    setO(v);
    if (v) setAmount(v.available_kobo > 0 ? koboToInput(v.available_kobo) : '');
  }, [merchantId]);
  useEffect(() => { load(); }, [load]);

  if (!o) return null;
  // Paid directly and nothing left with Woriki: nothing to show.
  if (direct && o.held_kobo <= 0 && o.on_the_way_kobo <= 0 && o.payouts.length === 0) return null;

  const open = o.payouts.find((p) => p.status === 'requested');
  const kobo = parseNaira(amount);
  const blocked = o.on_hold ? 'Withdrawals are paused while Woriki looks into a report about this store. Email support@woriki.app to sort it out.'
    : !o.bank ? 'Add the bank account to send your money to, below.'
    : o.bank_ready_at ? `For your safety, a new bank account can receive money from ${when(o.bank_ready_at)}.`
    : open ? null
    : o.available_kobo < o.min_kobo ? `You can withdraw once ${naira(o.min_kobo)} or more is ready.` : null;

  async function withdraw() {
    if (kobo === null) { setErr('Type the amount in naira.'); return; }
    setBusy(true); setErr(null); setDone(null);
    const { data, error } = await supabase!.rpc('request_payout', { p_merchant: merchantId, p_amount_kobo: kobo });
    setBusy(false);
    if (error) { setErr(friendlyError(error.message)); return; }
    setDone(`Asked for ${naira(kobo)} (${data}). Woriki sends it to your bank within 2 working days and emails you the transfer reference.`);
    load();
  }
  async function cancel(id: number) {
    setBusy(true); setErr(null);
    const { error } = await supabase!.rpc('cancel_payout', { p_merchant: merchantId, p_id: id });
    setBusy(false);
    if (error) setErr(friendlyError(error.message)); else { setDone(null); load(); }
  }

  const cell = 'p-4 grid gap-0.5 content-start';
  return (
    <section className="grid gap-4" aria-labelledby="held-money">
      <h2 id="held-money" className="text-xl font-extrabold uppercase tracking-tight flex items-center gap-2"><Wallet className="w-5 h-5" /> Money Woriki holds for you</h2>
      <div className="border-beam bg-paper grid sm:grid-cols-3 divide-y-2 sm:divide-y-0 sm:divide-x-2 divide-ink">
        <div className={`${cell} bg-ink text-concrete`}>
          <span className="label text-[10px] text-signal">Ready to withdraw</span>
          <span className="text-2xl font-extrabold tabular-nums">{naira(o.available_kobo)}</span>
          <span className="text-xs opacity-70">{o.clear_days} days after delivery</span>
        </div>
        <div className={cell}>
          <span className="label text-[10px]">Clearing</span>
          <span className="text-2xl font-extrabold tabular-nums">{naira(o.clearing_kobo)}</span>
          <span className="text-xs opacity-70">Delivered in the last {o.clear_days} days</span>
        </div>
        <div className={cell}>
          <span className="label text-[10px]">On the way</span>
          <span className="text-2xl font-extrabold tabular-nums">{naira(o.on_the_way_kobo)}</span>
          <span className="text-xs opacity-70">Paid, not delivered yet</span>
        </div>
      </div>
      <p className="text-xs opacity-70 -mt-2">Paid out so far: {naira(o.paid_out_kobo)}. Refunded orders never count. The {o.clear_days} days give a buyer time to say an order never came.</p>

      {open ? (
        <div className="border-2 border-signal bg-paper p-4 flex flex-wrap items-center gap-3">
          <p className="text-sm flex-1 min-w-[220px]"><b>{naira(open.amount_kobo)}</b> ({open.reference}) to {open.bank} is with Woriki. We send it within 2 working days and email you the transfer reference.</p>
          <button disabled={busy} onClick={() => cancel(open.id)} className="border-beam px-4 py-2 label text-[10px] hover:bg-ink hover:text-concrete disabled:opacity-60">Cancel it</button>
        </div>
      ) : blocked ? <p className="text-sm font-semibold">{blocked}</p> : (
        <form onSubmit={(e) => { e.preventDefault(); withdraw(); }} className="flex flex-wrap items-end gap-3">
          <label className="grid gap-1 w-44"><span className="label text-[10px]">Amount (₦)</span>
            <input value={amount} onChange={(e) => setAmount(e.target.value)} inputMode="numeric" className="field text-lg" aria-describedby="withdraw-hint" /></label>
          <button disabled={busy} className="bg-signal text-white px-6 py-3 font-bold uppercase hover:bg-ink hover:text-concrete disabled:opacity-60">
            {busy ? 'Sending…' : `Withdraw to ${o.bank!.bank} ••••${o.bank!.last4}`}</button>
          <span id="withdraw-hint" className="text-xs opacity-70 w-full">Whole naira, from {naira(o.min_kobo)} up to {naira(o.available_kobo)}.</span>
        </form>
      )}
      {done && <p role="status" className="text-sm font-semibold">{done}</p>}
      {err && <p role="alert" className="text-sm font-bold text-signal">{err}</p>}

      <div className="border-beam bg-paper p-4 grid gap-3">
        <h3 className="label text-[11px] flex items-center gap-2"><Landmark className="w-4 h-4" /> Your bank account</h3>
        {o.bank && !editing ? (
          <div className="flex flex-wrap items-center gap-3">
            <p className="flex-1 min-w-[200px]"><b>{o.bank.bank} ••••{o.bank.last4}</b> · {o.bank.account_name}<span className="block text-xs opacity-70">Added {when(o.bank.changed_at)}</span></p>
            <button disabled={!!open} onClick={() => setEditing(true)} className="border-beam px-4 py-2 label text-[10px] hover:bg-ink hover:text-concrete disabled:opacity-50"
              title={open ? 'Wait until your withdrawal is sent' : undefined}>Change</button>
          </div>
        ) : <BankForm merchantId={merchantId} waitHours={o.bank_wait_hours} first={!o.bank} onDone={() => { setEditing(false); load(); }} onCancel={o.bank ? () => setEditing(false) : undefined} />}
      </div>

      {o.payouts.length > 0 && (
        <div className="border-beam bg-paper overflow-x-auto">
          <table className="w-full text-sm min-w-[520px]">
            <thead><tr className="border-b-2 border-ink text-left label text-[10px]"><th className="p-3">Withdrawal</th><th className="p-3">Asked</th><th className="p-3 text-right">Amount</th><th className="p-3">Status</th></tr></thead>
            <tbody>
              {o.payouts.map((p) => (
                <tr key={p.id} className="border-b border-ink/10 align-top">
                  <td className="p-3 font-tech text-xs">{p.reference}<span className="block opacity-70">{p.bank}</span></td>
                  <td className="p-3 text-xs">{when(p.requested_at)}</td>
                  <td className="p-3 text-right tabular-nums font-semibold">{naira(p.amount_kobo)}</td>
                  <td className="p-3 text-xs"><b className={p.status === 'paid' ? '' : p.status === 'declined' ? 'text-signal' : ''}>{STATUS[p.status]}</b>
                    {p.transfer_ref && <span className="block">Ref {p.transfer_ref}</span>}
                    {p.note && <span className="block">{p.note}</span>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

function BankForm({ merchantId, waitHours, first, onDone, onCancel }: { merchantId: string; waitHours: number; first: boolean; onDone: () => void; onCancel?: () => void }) {
  const [bank, setBank] = useState('');
  const [other, setOther] = useState('');
  const [num, setNum] = useState('');
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const chosen = bank === 'Other' ? other.trim() : bank;
  const digits = num.replace(/\D/g, '');

  async function save() {
    setBusy(true); setErr(null);
    const { error } = await supabase!.rpc('set_payout_bank', { p_merchant: merchantId, p_bank: chosen, p_account_number: digits, p_account_name: name });
    setBusy(false);
    if (error) setErr(friendlyError(error.message)); else onDone();
  }

  return (
    <form onSubmit={(e) => { e.preventDefault(); save(); }} className="grid gap-3">
      <div className="grid sm:grid-cols-2 gap-3">
        <label className="grid gap-1"><span className="label text-[10px]">Bank</span>
          <select value={bank} onChange={(e) => setBank(e.target.value)} className="field" required>
            <option value="">Choose your bank</option>
            {BANKS.map((b) => <option key={b}>{b}</option>)}
            <option value="Other">Other bank</option>
          </select></label>
        {bank === 'Other' && <label className="grid gap-1"><span className="label text-[10px]">Bank name</span>
          <input value={other} onChange={(e) => setOther(e.target.value)} maxLength={60} className="field" required /></label>}
        <label className="grid gap-1"><span className="label text-[10px]">Account number (10 digits)</span>
          <input value={num} onChange={(e) => setNum(e.target.value)} inputMode="numeric" autoComplete="off" maxLength={13} className="field tracking-widest" required /></label>
        <label className="grid gap-1 sm:col-span-2"><span className="label text-[10px]">Account name, as your bank shows it</span>
          <input value={name} onChange={(e) => setName(e.target.value)} maxLength={100} autoComplete="off" className="field" required /></label>
      </div>
      <p className="text-xs opacity-70">It must be your own account or your business’s. Woriki checks the name before sending money. {first ? `Withdrawals to it open after ${waitHours} hours` : `A change pauses withdrawals for ${waitHours} hours`}, and every owner of this store gets an email, so nobody can quietly move your money.</p>
      {err && <p role="alert" className="text-sm font-bold text-signal">{err}</p>}
      <div className="flex flex-wrap gap-2">
        <button disabled={busy || chosen.length < 2 || digits.length !== 10 || name.trim().length < 2} className="bg-ink text-concrete px-6 py-3 font-bold uppercase hover:bg-signal hover:text-white disabled:opacity-50">
          {busy ? 'Saving…' : 'Save bank account'}</button>
        {onCancel && <button type="button" onClick={onCancel} className="border-beam px-5 py-3 label text-[10px] hover:bg-ink hover:text-concrete">Keep the old one</button>}
      </div>
    </form>
  );
}
