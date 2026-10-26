import { useCallback, useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { BadgeCheck, Banknote, Check, Circle, ExternalLink } from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { useMerchant } from '../../lib/merchant';
import { PageHead } from './AppLayout';
import HeldMoney from './HeldMoney';

type Status = { connected: boolean; ready: boolean; payments: Record<string, string> };

// Get paid straight into the store's own payment account (Bachs), or, until
// that is ready, through Woriki. Either way the money leaves only to the
// store's approved business bank account (HeldMoney).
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

  const call = useCallback(async (action: 'start' | 'refresh' | 'update') => {
    if (!current || !supabase) return;
    setBusy(true); setMsg(null);
    const { data, error } = await supabase.functions.invoke('connect-payouts', { body: { merchant_id: current.id, action } });
    setBusy(false);
    if (error) {
      let message = 'Could not reach the payment provider. Try again.';
      try { const b = await (error as { context?: Response }).context?.json(); if (b?.error) message = b.error; } catch { /* keep default */ }
      setMsg(message); return;
    }
    if ((action === 'start' || action === 'update') && data?.url) { window.location.href = data.url; return; }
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
  const verified = !!status?.ready;

  return (
    <>
      <PageHead title="Verify & get paid" sub={verified ? 'Your money, your balance, your bank account.' : 'Pass a quick identity check, then buyers pay into your own account and you withdraw to your bank.'} />
      <div className="p-5 lg:p-8 max-w-3xl grid gap-6">
        {verified ? (
          <div className="border-beam bg-paper p-5 flex flex-wrap items-center gap-4">
            <span className="w-14 h-14 bg-emerald-600 text-white grid place-items-center shrink-0"><BadgeCheck className="w-8 h-8" /></span>
            <div className="flex-1 min-w-[200px]">
              <p className="label text-[10px] text-emerald-700 dark:text-emerald-400">Verified store</p>
              <p className="text-xl font-extrabold uppercase tracking-tight">Paid straight to you</p>
              <p className="text-sm opacity-80">Buyers pay into your own payment account. Your store shows the verified badge.</p>
            </div>
            {owner && <button onClick={() => call('update')} disabled={busy} className="border-beam px-4 py-2.5 label text-[10px] flex items-center gap-1.5 hover:bg-ink hover:text-concrete disabled:opacity-60">
              {busy ? 'Opening…' : <>Update my details <ExternalLink className="w-3 h-3" /></>}</button>}
          </div>
        ) : (
          <>
            <div className="border-beam bg-paper p-5 grid gap-1">
              <p className="label text-signal">Not verified yet</p>
              <p className="text-xl font-extrabold uppercase tracking-tight flex items-center gap-2"><Banknote className="w-5 h-5" /> Payments reach Woriki first</p>
              <p className="text-sm opacity-80">Buyers still pay safely. Woriki holds the money for you and you withdraw it below. Verify to be paid straight to you and get the badge buyers trust.</p>
            </div>
            <ol className="border-beam bg-paper divide-y-2 divide-ink/10">
              {[
                { done: !!status?.connected, label: 'Your own payment account is created' },
                { done: p.ngn_card_collection === 'active' || p.bank_transfer === 'active', label: 'Cards and bank transfers are switched on' },
                { done: p.payouts === 'active', label: 'Withdrawals are allowed' },
              ].map((s) => (
                <li key={s.label} className="flex items-center gap-3 px-4 py-3">
                  {s.done ? <Check className="w-5 h-5 text-signal shrink-0" /> : <Circle className="w-5 h-5 opacity-40 shrink-0" />}
                  <span className={s.done ? 'font-semibold' : ''}>{s.label}</span>
                </li>
              ))}
            </ol>
            {owner && (
              <div className="grid gap-2">
                <p className="text-sm opacity-80">You give your name, ID and business details on the payment provider’s own secure page, not on Woriki. It takes about 10 minutes.</p>
                <div className="flex flex-wrap gap-3">
                  <button onClick={() => call('start')} disabled={busy} className="bg-signal text-white px-8 py-3.5 font-bold uppercase hover:bg-ink hover:text-concrete disabled:opacity-60">
                    {busy ? 'Opening…' : status?.connected ? 'Continue verification' : 'Verify my store'}</button>
                  {status?.connected && <button onClick={() => call('refresh')} disabled={busy} className="border-beam px-6 py-3.5 label hover:bg-ink hover:text-concrete">Check status</button>}
                </div>
              </div>
            )}
          </>
        )}

        {msg && <p role="alert" className="font-tech text-xs">{msg}</p>}
        {owner ? (status && <HeldMoney merchantId={current.id} direct={verified} />)
          : <p className="text-sm opacity-70">Only the store owner can see the balance and withdraw.</p>}
      </div>
    </>
  );
}
