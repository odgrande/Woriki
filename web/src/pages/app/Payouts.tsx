import FraudWarning from '../../components/FraudWarning';
import { NeedsAuthenticator } from '../../components/Authenticator';
import { useStrength } from '../../lib/security';
import { useCallback, useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { BadgeCheck, Check, Circle, Clock, ExternalLink, ShieldAlert, XCircle } from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { useMerchant } from '../../lib/merchant';
import { PageHead } from './AppLayout';
import HeldMoney from './HeldMoney';

export type Verification = {
  verified: boolean; by_woriki: boolean; connected: boolean; payments: boolean;
  identity: 'missing' | 'pending' | 'passed' | 'failed'; bvn: 'ok' | 'due' | 'pending' | 'failed' | 'unknown' | null;
  mode: 'live' | 'sandbox' | null; due: string[]; checked_at: string | null; bank: 'pending' | 'approved' | 'rejected' | null;
};

type Step = { state: 'done' | 'wait' | 'todo' | 'bad'; label: string; note: string };
const ICON = { done: Check, wait: Clock, todo: Circle, bad: XCircle };

// The verified badge means three checks passed: the owner's identity (the
// payment provider's ID-and-selfie check), a business bank account in the
// store's name approved by Woriki, and payments switched on. The money
// itself (HeldMoney) works before and after.
export default function Payouts() {
  const { current } = useMerchant();
  const { s: strong, refresh: refreshStrong } = useStrength();
  const [params, setParams] = useSearchParams();
  const [v, setV] = useState<Verification | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!current || !supabase) return;
    const { data } = await supabase.rpc('verification_status', { p_merchant: current.id });
    setV(data as Verification | null);
  }, [current]);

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

  // Read what the payment provider has checked each time the page opens.
  // Only for a store that already has its payment account: refresh never creates one.
  useEffect(() => {
    if (!current || !supabase) return;
    supabase.rpc('verification_status', { p_merchant: current.id }).then(({ data }) => {
      setV(data as Verification | null);
      if (current.role === 'owner' && (data as Verification | null)?.connected) call('refresh');
    });
  }, [current?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  // Back from the payment provider: re-read; an expired link opens a new one.
  useEffect(() => {
    const step = params.get('step');
    if (!step || !current) return;
    setParams({}, { replace: true });
    call(step === 'refresh' ? 'start' : 'refresh');
  }, [params, current, call, setParams]);

  if (!current) return null;
  const owner = current.role === 'owner';
  if (!v) return <PageHead title="Verify & get paid" sub="Loading…" />;

  const steps: Step[] = [
    v.identity === 'passed' ? { state: 'done', label: 'Your identity is checked', note: 'Your ID and a selfie, checked by the payment provider.' }
      : v.identity === 'pending' ? { state: 'wait', label: 'Your identity is being checked', note: 'Usually within a day. We email you when it is done.' }
      : v.identity === 'failed' ? { state: 'bad', label: 'Your identity check did not pass', note: 'Try again with a clear photo of a valid ID (NIN slip, passport or driver’s licence).' }
      : { state: 'todo', label: 'Check your identity', note: 'A government ID and a selfie, on the payment provider’s secure page. About 10 minutes.' },
    ...(v.bvn === 'due' || v.bvn === 'failed' || v.bvn === 'pending' ? [{
      state: v.bvn === 'pending' ? 'wait' : v.bvn === 'failed' ? 'bad' : 'todo',
      label: v.bvn === 'failed' ? 'Your BVN did not match' : v.bvn === 'pending' ? 'Your BVN is being checked' : 'Add your BVN',
      note: 'Checked against the national BVN register: the name must match your ID.',
    } as Step] : []),
    v.bank === 'approved' ? { state: 'done', label: 'Business bank account approved', note: 'In your store’s name, checked with your bank and approved by Woriki.' }
      : v.bank === 'pending' ? { state: 'wait', label: 'Woriki is checking your bank account', note: 'Usually within 1 working day.' }
      : v.bank === 'rejected' ? { state: 'bad', label: 'Bank account not approved', note: 'Add a business account in your store’s name below.' }
      : { state: 'todo', label: 'Add your business bank account', note: 'In your store’s name or your CAC business name. Below.' },
    v.payments ? { state: 'done', label: 'Payments switched on', note: 'Buyers pay into your own payment account.' }
      : { state: v.connected ? 'wait' : 'todo', label: 'Payments switched on', note: 'Comes on by itself once your identity is checked.' },
  ];
  const identityAction = v.identity === 'passed' ? null : v.identity === 'pending' ? null
    : { label: v.connected ? (v.identity === 'failed' ? 'Try the identity check again' : 'Continue the identity check') : 'Check my identity', action: (v.connected ? 'update' : 'start') as 'update' | 'start' };

  return (
    <>
      <PageHead title="Verify & get paid" sub={v.verified ? 'Your money, your balance, your bank account.' : 'Get the verified badge, then get paid straight to your own account.'} />
      {owner && <div className="px-5 lg:px-8 pt-5 max-w-3xl"><NeedsAuthenticator s={strong} refresh={refreshStrong} what="Withdrawals and bank changes" /></div>}
      <div className="px-5 lg:px-8 pt-5 max-w-3xl"><FraudWarning /></div>
      <div className="p-5 lg:p-8 max-w-3xl grid gap-6">
        {v.verified ? (
          <div className="border-beam bg-paper p-5 flex flex-wrap items-center gap-4">
            <span className="w-14 h-14 bg-emerald-600 text-white grid place-items-center shrink-0"><BadgeCheck className="w-8 h-8" /></span>
            <div className="flex-1 min-w-[200px]">
              <p className="label text-[10px] text-emerald-700 dark:text-emerald-400">Verified store</p>
              <p className="text-xl font-extrabold uppercase tracking-tight">{v.payments ? 'Paid straight to you' : 'Checked by Woriki'}</p>
              <p className="text-sm opacity-80">{v.by_woriki && v.identity !== 'passed' ? 'Woriki checked your ID or CAC papers.' : 'Identity checked, business bank account approved.'} Your store shows the verified badge.</p>
            </div>
            {owner && v.connected && <button onClick={() => call('update')} disabled={busy} className="border-beam px-4 py-2.5 label text-[10px] flex items-center gap-1.5 hover:bg-ink hover:text-concrete disabled:opacity-60">
              {busy ? 'Opening…' : <>Update my details <ExternalLink className="w-3 h-3" /></>}</button>}
          </div>
        ) : (
          <section className="border-beam bg-paper grid">
            <div className="p-5 grid gap-1 border-b-2 border-ink">
              <p className="label text-signal flex items-center gap-1.5"><ShieldAlert className="w-3.5 h-3.5" /> Not verified yet</p>
              <p className="text-xl font-extrabold uppercase tracking-tight">{v.payments ? 'Paid straight to you, not verified' : 'Three checks to the badge'}</p>
              <p className="text-sm opacity-80">Verified stores show a badge buyers trust and can list on Woriki Market. Buyers can pay you meanwhile, and you can still withdraw.</p>
            </div>
            <ol className="divide-y-2 divide-ink/10">
              {steps.map((s) => {
                const Icon = ICON[s.state];
                return (
                  <li key={s.label} className="flex items-start gap-3 px-5 py-3">
                    <Icon className={`w-5 h-5 mt-0.5 shrink-0 ${s.state === 'done' ? 'text-emerald-600' : s.state === 'bad' ? 'text-signal' : 'opacity-50'}`} />
                    <span><b className={s.state === 'done' ? '' : 'font-semibold'}>{s.label}</b><span className="block text-sm opacity-75">{s.note}</span></span>
                  </li>
                );
              })}
            </ol>
            {v.due.length > 0 && v.identity !== 'passed' && (
              <p className="px-5 py-3 border-t-2 border-ink/10 text-sm">Still needed by the payment provider: <b>{v.due.join(', ')}</b>.</p>
            )}
            {owner && identityAction && (
              <div className="p-5 border-t-2 border-ink flex flex-wrap items-center gap-3">
                <button onClick={() => call(identityAction.action)} disabled={busy} className="bg-signal text-white px-7 py-3.5 font-bold uppercase hover:bg-ink hover:text-concrete disabled:opacity-60">
                  {busy ? 'Opening…' : identityAction.label}</button>
                <span className="text-xs opacity-70 flex-1 min-w-[200px]">You type your details on the payment provider’s secure page, not on Woriki. Woriki never sees your ID.</span>
              </div>
            )}
          </section>
        )}
        {v.mode === 'sandbox' && (
          <p className="text-xs border-2 border-dashed border-ink/40 p-3">Test mode: the payment provider’s test system switches payments on without checking anyone, so the badge here waits for the identity check itself. Real ID checks happen once Woriki is live.</p>
        )}

        {msg && <p role="alert" className="font-tech text-xs">{msg}</p>}
        {owner ? <HeldMoney merchantId={current.id} direct={v.payments} />
          : <p className="text-sm opacity-70">Only the store owner can see the balance and withdraw.</p>}
      </div>
    </>
  );
}
