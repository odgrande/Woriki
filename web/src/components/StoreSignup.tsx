import { useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { Phone } from 'lucide-react';
import { rememberReturn } from './AuthReturn';
import { CHECK_FAILED, isCaptchaError, useHumanCheck, WAIT_FOR_CHECK } from '../lib/humanCheck';
import { useSiteLang } from '../lib/siteLang';

type FormState = { kind: 'idle' } | { kind: 'sending' } | { kind: 'email' } | { kind: 'code'; email: string } | { kind: 'error'; message: string; back?: 'details' | 'email' };

/**
 * The home page's sign-up, end to end: business details (we also get an
 * email so someone can call to help), then the merchant's email and a code,
 * then straight into store set-up with the details filled in.
 */
export default function StoreSignup() {
  const human = useHumanCheck();
  const { t } = useSiteLang();
  const [checking, setChecking] = useState(false);
  const navigate = useNavigate();
  const [state, setState] = useState<FormState>({ kind: 'idle' });
  const [code, setCode] = useState('');

  async function details(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const data = new FormData(e.currentTarget);
    const phone = String(data.get('phone') ?? '').replace(/[\s().-]/g, '');
    const business = String(data.get('business') ?? '').trim();
    const market = String(data.get('market') ?? '').trim();
    if (business.length < 2) { setState({ kind: 'error', message: 'Enter your business name.' }); return; }
    // A real mobile number: Nigerian (with 0, +234 or neither), or another country with + and its code.
    const nigerian = /^(?:0|\+?234)?[789][01][0-9]{8}$/.test(phone);
    const abroad = /^\+[1-9][0-9]{7,14}$/.test(phone) && !phone.startsWith('+234');
    if (!nigerian && !abroad) { setState({ kind: 'error', message: 'Enter a phone number like 0803 123 4567.' }); return; }
    setState({ kind: 'sending' });
    // The database client loads only when someone actually signs up.
    const { supabase } = await import('../lib/supabase');
    if (!supabase) { setState({ kind: 'error', message: 'Sign-up is not connected yet. Please try again later.' }); return; }
    const { error } = await supabase.from('early_access').insert({ business_name: business, phone, sells: String(data.get('sells') ?? '').trim() || null, market: market || null });
    if (error) {
      setState({ kind: 'error', message: error.message.includes('too_many_requests')
        ? 'We already have your request. We will call you soon; you can also start free now.'
        : error.message.includes('bad_phone') ? 'Enter a phone number like 0803 123 4567.'
        : 'That did not go through. Check your connection and try again.' });
      return;
    }
    try { sessionStorage.setItem('woriki-signup', JSON.stringify({ business, market, phone })); } catch { /* fine */ }
    // Already signed in? Go straight to set-up.
    const { data: s } = await supabase.auth.getSession();
    if (s.session) { navigate('/app/start'); return; }
    setState({ kind: 'email' });
  }

  async function email(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const addr = String(new FormData(e.currentTarget).get('email') ?? '').trim();
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(addr)) { setState({ kind: 'error', message: 'Enter your email address.', back: 'email' }); return; }
    setChecking(true);
    const token = await human.wait();   // before the step changes: the widget goes with it
    setChecking(false);
    if (token === null) { setState({ kind: 'error', message: WAIT_FOR_CHECK, back: 'email' }); return; }
    const captchaToken = token || undefined;
    setState({ kind: 'sending' });
    const { supabase } = await import('../lib/supabase');
    rememberReturn('/app/start'); // wherever the link lands, it brings them to their new store
    const { error } = await supabase!.auth.signInWithOtp({ email: addr, options: { shouldCreateUser: true, emailRedirectTo: `${window.location.origin}/app/start`, captchaToken } });
    setState(error ? { kind: 'error', message: isCaptchaError(error.message) ? CHECK_FAILED : 'We could not send the code. Try again in a minute.', back: 'email' } : { kind: 'code', email: addr });
  }

  async function verify(e: FormEvent) {
    e.preventDefault();
    if (state.kind !== 'code') return;
    const { supabase } = await import('../lib/supabase');
    const { error } = await supabase!.auth.verifyOtp({ email: state.email, token: code.trim(), type: 'email' });
    if (error) { setState({ kind: 'error', message: 'That code did not work. Check the latest email.', back: 'email' }); return; }
    navigate('/app/start');
  }

  const field = 'w-full bg-transparent border-2 border-concrete/35 px-4 py-3 font-tech text-sm text-white placeholder:text-concrete/40 placeholder:uppercase focus:border-signal focus:outline-none';
  const btn = 'bg-signal text-white px-8 py-3 font-bold uppercase text-sm hover:bg-white hover:text-black disabled:opacity-60 flex items-center justify-center gap-2 shrink-0';
  const err = state.kind === 'error' && <p role="alert" className="font-tech text-xs text-signal">{t(state.message)}</p>;

  if (state.kind === 'email' || (state.kind === 'error' && state.back === 'email')) {
    return (
      <form onSubmit={email} className="grid gap-3 max-w-xl" noValidate>
        <p className="font-tech text-xs uppercase text-signal">{t('Step 2 of 2 · your email')}</p>
        <p className="opacity-80">{t('We email you a sign-in link. Tap it and your store opens. No password to remember.')}</p>
        <div className="flex flex-col sm:flex-row gap-3">
          <input name="email" type="email" required autoComplete="email" aria-label={t('Email address')} placeholder={t('Email address')} className={field} />
          <button disabled={checking} className={btn}>{t(checking ? 'Checking…' : 'Email me a link')}</button>
        </div>
        {human.node}
        {err}
      </form>
    );
  }
  if (state.kind === 'code') {
    return (
      <form onSubmit={verify} className="grid gap-3 max-w-xl">
        <p className="font-tech text-xs uppercase text-signal">{t('Check {email}', { email: state.email })}</p>
        <p className="opacity-80">{t('Tap the link in the email on this phone and your store opens. Check spam if it is not there in a minute.')}</p>
        <p className="font-tech text-[10px] uppercase opacity-60">{t('Type the code from the email:')}</p>
        <div className="flex flex-col sm:flex-row gap-3">
          <input value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))} inputMode="numeric" autoComplete="one-time-code" maxLength={10} aria-label={t('Code from the email')} placeholder={t('Code from the email')} className={`${field} tracking-[0.4em]`} />
          <button className={btn}>{t('Open my store')}</button>
        </div>
      </form>
    );
  }
  return (
    <form onSubmit={details} className="grid gap-3 max-w-xl" noValidate>
      <input id="ea-business" name="business" aria-label={t('Business name')} maxLength={120} placeholder={t('Business name')} className={field} />
      <div className="grid sm:grid-cols-2 gap-3">
        <input id="ea-phone" name="phone" aria-label={t('WhatsApp number')} inputMode="tel" autoComplete="tel" placeholder={t('WhatsApp number')} className={field} />
        <input id="ea-market" name="market" aria-label={t('Market (e.g. Balogun)')} maxLength={80} placeholder={t('Market (e.g. Balogun)')} className={field} />
      </div>
      <div className="flex flex-col sm:flex-row gap-3">
        <input id="ea-sells" name="sells" aria-label={t('What you sell')} maxLength={120} placeholder={t('What you sell')} className={field} />
        <button type="submit" disabled={state.kind === 'sending'} className={btn}>
          <Phone className="w-4 h-4" /> {t(state.kind === 'sending' ? 'Saving…' : 'Open my store')}
        </button>
      </div>
      {err}
    </form>
  );
}
