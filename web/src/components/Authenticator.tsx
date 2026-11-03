import FraudWarning from './FraudWarning';
import { useEffect, useState, type FormEvent } from 'react';
import { LogOut, ShieldCheck } from 'lucide-react';
import { supabase } from '../lib/supabase';
import { useStrength, verifyCode, type Strength } from '../lib/security';
import { turnOffAlertsElsewhere } from '../lib/push';
import { signOut } from '../lib/auth';

// The authenticator app (Google Authenticator, Microsoft Authenticator, 1Password…):
// a 6-digit code that changes every 30 seconds, on the seller's own phone. Someone
// who only has their email cannot open the dashboard or move money.

function CodeInput({ value, onChange, autoFocus }: { value: string; onChange: (v: string) => void; autoFocus?: boolean }) {
  return <input value={value} onChange={(e) => onChange(e.target.value.replace(/\D/g, '').slice(0, 6))} inputMode="numeric" autoComplete="one-time-code"
    placeholder="000000" aria-label="6-digit code" className="field text-center text-2xl tracking-[0.5em]" autoFocus={autoFocus} />;
}
const WRONG = 'That code did not work. Codes change every 30 seconds: type the one showing now.';

/** Full screen at sign-in, for sellers who set up an authenticator. */
export function AuthenticatorGate({ factorId, onDone }: { factorId: string; onDone: () => void }) {
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  async function go(e: FormEvent) {
    e.preventDefault(); setBusy(true); setErr(null);
    try { await verifyCode(factorId, code); onDone(); } catch { setErr(WRONG); setCode(''); setBusy(false); }
  }
  return (
    <div className="min-h-screen grid place-items-center bg-concrete text-rebar p-5">
      <form onSubmit={go} className="w-full max-w-md border-beam bg-paper shadow-[6px_6px_0_#FF3300] p-5 grid gap-4">
        <p className="label text-signal flex items-center gap-1.5"><ShieldCheck className="w-4 h-4" /> Second step</p>
        <h1 className="text-2xl font-extrabold uppercase tracking-tight leading-tight">Type your authenticator code</h1>
        <p className="text-sm opacity-80">Open the authenticator app on your phone and type the 6 digits shown for Woriki.</p>
        <CodeInput value={code} onChange={setCode} autoFocus />
        {err && <p role="alert" className="text-sm text-signal font-bold">{err}</p>}
        <button disabled={busy || code.length !== 6} className="btn btn-accent justify-center">{busy ? 'Checking…' : 'Open my dashboard'}</button>
        <p className="text-xs opacity-70">Lost the phone with your authenticator? Email support@woriki.app from this address. After we check it is really you, we switch it off so you can set it up again.</p>
        <FraudWarning compact />
        <button type="button" onClick={() => signOut()} className="label text-[10px] opacity-60 hover:opacity-100 justify-self-center">Sign out</button>
      </form>
    </div>
  );
}

/** Setting up the authenticator: scan a code (or type a key), then type the 6 digits. */
export function AuthenticatorSetup({ onDone, label = 'Set up my authenticator' }: { onDone: () => void; label?: string }) {
  const [setup, setSetup] = useState<{ id: string; qr: string; secret: string } | null>(null);
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  async function start() {
    if (!supabase) return;
    setBusy(true); setErr(null);
    const { data } = await supabase.auth.mfa.listFactors();
    for (const f of data?.all ?? []) if (f.factor_type === 'totp' && f.status !== 'verified') await supabase.auth.mfa.unenroll({ factorId: f.id });
    const { data: e, error } = await supabase.auth.mfa.enroll({ factorType: 'totp', friendlyName: `Woriki ${new Date().toISOString().slice(0, 10)}` });
    if (error || !e) setErr('Could not start the set-up. Try again in a moment.');
    else setSetup({ id: e.id, qr: e.totp.qr_code, secret: e.totp.secret });
    setBusy(false);
  }
  async function finish(ev: FormEvent) {
    ev.preventDefault(); if (!setup) return;
    setBusy(true); setErr(null);
    try { await verifyCode(setup.id, code); setSetup(null); setCode(''); onDone(); }
    catch { setErr(WRONG); setCode(''); }
    setBusy(false);
  }
  if (!setup) return (
    <div className="grid gap-2">
      <button type="button" onClick={start} disabled={busy} className="justify-self-start bg-signal text-white px-6 py-3 font-bold uppercase hover:bg-ink disabled:opacity-60">{busy ? 'One moment…' : label}</button>
      {err && <p role="alert" className="text-sm text-signal font-bold">{err}</p>}
    </div>
  );
  return (
    <form onSubmit={finish} className="grid gap-3">
      <ol className="grid gap-1 text-sm list-decimal pl-5">
        <li>Install Google Authenticator or Microsoft Authenticator on your phone (free).</li>
        <li>Tap <b>+</b> and scan this code. On the same phone? Copy the key below instead.</li>
        <li>Type the 6 digits it shows for Woriki.</li>
      </ol>
      <div className="bg-white p-3 justify-self-start border-2 border-ink"><img src={setup.qr} alt="Code to scan with your authenticator app" className="w-44 h-44" /></div>
      <details className="text-xs opacity-80"><summary className="cursor-pointer">Cannot scan? Type this key instead</summary><code className="block mt-2 break-all font-tech select-all">{setup.secret}</code></details>
      <CodeInput value={code} onChange={setCode} />
      {err && <p role="alert" className="text-sm text-signal font-bold">{err}</p>}
      <button disabled={busy || code.length !== 6} className="justify-self-start btn btn-accent">{busy ? 'Checking…' : 'Turn it on'}</button>
    </form>
  );
}

/** Store owners must have one: the real seller sets it up first, so nobody who takes over their email can. */
export function AuthenticatorRequired({ onDone }: { onDone: () => void }) {
  return (
    <div className="min-h-screen grid place-items-center bg-concrete text-rebar p-5">
      <div className="w-full max-w-md border-beam bg-paper shadow-[6px_6px_0_#FF3300] p-5 grid gap-4">
        <p className="label text-signal flex items-center gap-1.5"><ShieldCheck className="w-4 h-4" /> One last step</p>
        <h1 className="text-2xl font-extrabold uppercase tracking-tight leading-tight">Protect your store</h1>
        <p className="text-sm opacity-80">Every Woriki store owner uses a free authenticator app on their phone. Then nobody who gets into your email can sign in, change where buyers pay you, or move your money. It takes two minutes, once.</p>
        <AuthenticatorSetup onDone={onDone} label="Set it up now" />
        <p className="text-xs opacity-70">No smartphone you can install an app on? Email support@woriki.app from your account’s email and we will help.</p>
        <FraudWarning compact />
        <button type="button" onClick={() => signOut()} className="label text-[10px] opacity-60 hover:opacity-100 justify-self-center">Sign out</button>
      </div>
    </div>
  );
}

/** Shown on money and team actions when this session has not typed the code yet. */
export function NeedsAuthenticator({ s, refresh, what }: { s: Strength | null; refresh: () => void; what: string }) {
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  if (!s || s.level === 'aal2') return null;
  async function go(e: FormEvent) {
    e.preventDefault();
    if (!s?.factorId) { setErr('Your authenticator could not be read just now. Reload the page and try again.'); return; }
    setBusy(true); setErr(null);
    try { await verifyCode(s.factorId, code); refresh(); } catch { setErr(WRONG); setCode(''); }
    setBusy(false);
  }
  return (
    <div className="border-2 border-ink bg-paper p-4 grid gap-3">
      <p className="font-bold flex items-center gap-2"><ShieldCheck className="w-4 h-4 text-signal" /> {what} need{what.endsWith('s') ? '' : 's'} your authenticator code</p>
      {s.hasAuthenticator ? (
        <form onSubmit={go} className="grid sm:grid-cols-[1fr_auto] gap-2 items-start">
          <CodeInput value={code} onChange={setCode} />
          <button disabled={busy || code.length !== 6} className="btn btn-accent justify-center h-full">{busy ? 'Checking…' : 'Confirm'}</button>
          {err && <p role="alert" className="text-sm text-signal font-bold sm:col-span-2">{err}</p>}
        </form>
      ) : (
        <>
          <p className="text-sm opacity-80">So that nobody who gets into your email can move money or confirm payments, Woriki asks for a code from an authenticator app on your phone. It takes two minutes, once.</p>
          <AuthenticatorSetup onDone={refresh} />
        </>
      )}
    </div>
  );
}

/** One row per device: its last sign-in and how many in the last 30 days. */
type SignIn = { device: string; ip: string | null; created_at: string; this_device: boolean; times?: number };
const FEW = 5;

/** Settings: set up or remove the authenticator, recent sign-ins, sign out everywhere else. */
export function SignInSecurity() {
  const { s, refresh } = useStrength();
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [list, setList] = useState<SignIn[] | null>(null);
  const [all, setAll] = useState(false);
  const loadList = () => supabase?.rpc('my_sign_ins').then(({ data }) => setList((data ?? []) as SignIn[]));
  useEffect(() => { loadList(); }, []);

  async function remove() {
    if (!supabase || !s?.factorId) return;
    if (!window.confirm('Remove your authenticator? Store owners need one, so you will be asked to set up a new one straight away, and payment details stay locked for 72 hours after.')) return;
    setBusy(true); setMsg(null);
    const { error } = await supabase.auth.mfa.unenroll({ factorId: s.factorId });
    setBusy(false);
    if (error) { setMsg('To remove it, sign out and sign in again with your authenticator code, then try again.'); return; }
    await supabase.auth.refreshSession(); refresh(); setMsg('Removed.');
  }
  async function signOutOthers() {
    if (!supabase) return;
    setBusy(true);
    const { error } = await supabase.auth.signOut({ scope: 'others' });
    // Their order alerts stop too: a phone that is signed out should not keep showing your orders.
    const alerts = error ? null : await turnOffAlertsElsewhere(supabase).then(() => true, () => false);
    setBusy(false);
    setMsg(error ? 'Could not sign out the other devices. Try again.'
      : alerts ? 'Every other phone and computer is signed out, and their order alerts are off. Only this one stays in.'
      : 'Every other phone and computer is signed out. Their order alerts could not be switched off: tap again to retry.');
  }

  return (
    <section id="security" className="p-5 lg:p-8 max-w-2xl grid gap-5 border-beam-t scroll-mt-24">
      <div>
        <h2 className="text-xl font-extrabold uppercase tracking-tight flex items-center gap-2"><ShieldCheck className="w-5 h-5" /> Sign-in security</h2>
        <p className="text-sm opacity-70">Just for you, not your whole team. Keeps your money and your store safe even if someone gets into your email.</p>
      </div>

      <div className="grid gap-3">
        <p className="label text-[10px]">Authenticator app</p>
        {s?.hasAuthenticator ? (
          <>
            <p className="text-sm"><b className="text-signal">● On.</b> Every sign-in asks for the 6-digit code from your phone, and so do withdrawals, bank changes, deleting the store and adding staff.</p>
            <button type="button" onClick={remove} disabled={busy} className="justify-self-start label text-[10px] underline opacity-70 hover:opacity-100">Remove my authenticator</button>
          </>
        ) : (
          <>
            <p className="text-sm opacity-80">Off. Anyone who gets into your email could sign in with a code. Turn it on and they also need your phone.</p>
            <AuthenticatorSetup onDone={() => { refresh(); setMsg('Done. Every sign-in now asks for this code, and so do payments, withdrawals and bank changes.'); }} />
          </>
        )}
      </div>

      <div className="grid gap-3">
        <p className="label text-[10px]">Recent sign-ins · by device</p>
        {list && list.length > 0 ? (
          <>
            <ul className="border-2 border-ink divide-y-2 divide-ink/15 text-sm">
              {(all ? list : list.slice(0, FEW)).map((x, i) => (
                <li key={i} className="px-3 py-2 grid gap-0.5 sm:flex sm:flex-wrap sm:items-baseline sm:justify-between sm:gap-x-4">
                  <span className="font-bold min-w-0 break-words">{x.device}{x.this_device && <span className="ml-2 font-tech text-[10px] uppercase text-signal whitespace-nowrap">this device</span>}</span>
                  <span className="font-tech text-xs opacity-70">
                    {/* Each piece stays whole on a phone ("96 sign-ins in 30 days" never splits at the hyphen). */}
                    {[`Last ${new Date(x.created_at).toLocaleString('en-NG', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}`,
                      x.ip, (x.times ?? 0) > 1 ? `${x.times} sign-ins in 30 days` : null]
                      .filter(Boolean).map((p, j) => <span key={j}>{j > 0 && ' · '}<span className="whitespace-nowrap">{p}</span></span>)}
                  </span>
                </li>
              ))}
            </ul>
            {list.length > FEW && (
              <button type="button" onClick={() => setAll((v) => !v)} aria-expanded={all} className="justify-self-start label text-[10px] underline">
                {all ? 'Show fewer' : `Show ${list.length - FEW} more device${list.length - FEW === 1 ? '' : 's'}`}
              </button>
            )}
          </>
        ) : <p className="text-sm opacity-70">{list ? 'Nothing yet.' : 'Loading…'}</p>}
        <p className="text-xs opacity-70">You get an email each time someone opens your dashboard on a new device or browser. One you do not recognise? Sign out everywhere else, then set up your authenticator so it cannot happen again.</p>
        <button type="button" onClick={signOutOthers} disabled={busy} className="justify-self-start btn flex items-center gap-2"><LogOut className="w-4 h-4" /> Sign out everywhere else</button>
      </div>
      {msg && <p role="status" className="font-tech text-xs">{msg}</p>}
      <FraudWarning />
    </section>
  );
}
