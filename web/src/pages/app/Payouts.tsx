import { useCallback, useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Banknote, Check, Circle } from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { useMerchant } from '../../lib/merchant';
import { PageHead } from './AppLayout';
import HeldMoney from './HeldMoney';

type Status = { connected: boolean; ready: boolean; payments: Record<string, string> };

// Get paid straight into the store's own bank account, through the store's own
// Bachs account. Until it is ready, payments reach Woriki and are paid out.
export default function Payouts() {
  const { current } = useMerchant();
  const [params, setParams] = useSearchParams();
  const [status, setStatus] = useState<Status | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!current || !supabase) return;
    const { data } = await supabase.rpc('payout_status', { p_merchant: current.id });
    setStatus((data as Status[] | null)?.[0] ?? { connected: false, ready: false, payments: {} });
  }, [current]);
  useEffect(() => { load(); }, [load]);

  const call = useCallback(async (action: 'start' | 'refresh') => {
    if (!current || !supabase) return;
    setBusy(true); setMsg(null);
    const { data, error } = await supabase.functions.invoke('connect-payouts', { body: { merchant_id: current.id, action } });
    setBusy(false);
    if (error) {
      let message = 'Could not reach the payment provider. Try again.';
      try { const b = await (error as { context?: Response }).context?.json(); if (b?.error) message = b.error; } catch { /* keep default */ }
      setMsg(message); return;
    }
    if (action === 'start' && data?.url) { window.location.href = data.url; return; }
    load();
  }, [current, load]);

  // Back from Bachs: re-read the account; an expired link opens a new one.
  useEffect(() => {
    const step = params.get('step');
    if (!step || !current) return;
    setParams({}, { replace: true });
    call(step === 'refresh' ? 'start' : 'refresh');
  }, [params, current, call, setParams]);

  if (!current) return null;
  const owner = current.role === 'owner';
  const p = status?.payments ?? {};
  const steps = [
    { done: !!status?.connected, label: 'Your own payment account is created' },
    { done: p.ngn_card_collection === 'active' || p.bank_transfer === 'active', label: 'Cards and bank transfers are switched on' },
    { done: p.payouts === 'active', label: 'Your bank account is added for withdrawals' },
  ];

  return (
    <>
      <PageHead title="Verify & get paid" sub="Pass a quick identity check, then buyers pay into your own account and you withdraw to your bank. Verified stores show a badge buyers trust. Woriki takes no cut during early access." />
      <div className="p-5 lg:p-8 max-w-3xl grid gap-6">
        <div className={`border-beam p-5 grid gap-1 ${status?.ready ? 'bg-ink text-concrete' : 'bg-paper'}`}>
          <p className="label text-signal">{status?.ready ? 'Verified' : 'Not verified yet'}</p>
          <p className="text-xl font-extrabold uppercase tracking-tight flex items-center gap-2"><Banknote className="w-5 h-5" />
            {status?.ready ? 'New orders are paid straight to you' : 'Payments currently reach Woriki first'}</p>
          <p className="text-sm opacity-80">{status?.ready
            ? 'Each payment lands in your own balance. The payment provider takes its normal processing fee from each payment.'
            : 'Until you are verified, buyers still pay safely into Woriki’s payment account and Woriki holds the money for you. Withdraw it to your bank below.'}</p>
        </div>

        {owner && <HeldMoney merchantId={current.id} direct={!!status?.ready} />}

        <ol className="border-beam bg-paper divide-y-2 divide-ink/10">
          {steps.map((s) => (
            <li key={s.label} className="flex items-center gap-3 px-4 py-3">
              {s.done ? <Check className="w-5 h-5 text-signal shrink-0" /> : <Circle className="w-5 h-5 opacity-40 shrink-0" />}
              <span className={s.done ? 'font-semibold' : ''}>{s.label}</span>
            </li>
          ))}
        </ol>

        <div className="grid gap-2 text-sm">
          <p className="font-bold uppercase">What you need</p>
          <ul className="list-disc pl-5 grid gap-1">
            <li>Your name and an ID (the details a bank asks for to confirm it is you)</li>
            <li>The bank account you want to withdraw to</li>
          </ul>
          <p className="opacity-70">You type these on the payment provider's own secure page, not on Woriki. Woriki never sees your ID or bank login.</p>
        </div>

        {msg && <p role="alert" className="font-tech text-xs">{msg}</p>}
        {owner ? (
          <div className="flex flex-wrap gap-3">
            {!status?.ready && <button onClick={() => call('start')} disabled={busy} className="bg-signal text-white px-8 py-3.5 font-bold uppercase hover:bg-ink hover:text-concrete disabled:opacity-60">
              {busy ? 'Opening…' : status?.connected ? 'Continue verification' : 'Verify and set up payouts'}</button>}
            {status?.connected && <button onClick={() => call('refresh')} disabled={busy} className="border-beam px-6 py-3.5 label hover:bg-ink hover:text-concrete">Check status</button>}
          </div>
        ) : <p className="text-sm opacity-70">Only the store owner can set up payouts.</p>}
      </div>
    </>
  );
}
