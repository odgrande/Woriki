import { useState, type FormEvent } from 'react';
import { Lock } from 'lucide-react';
import { buyer, NEWS_PENDING } from '../lib/supabase';
import { friendlyError } from '../lib/auth';
import { useT } from '../lib/i18n';
import { rememberReturn } from './AuthReturn';
import { NewsTick, saveNews } from './NewsConsent';
import { CHECK_FAILED, isCaptchaError, useHumanCheck, WAIT_FOR_CHECK } from '../lib/humanCheck';

/**
 * A shopper's sign-in: an email, then the code from that email. It signs in
 * the shopper side only (see lib/supabase), never the seller dashboard, and
 * the page stays where it is: a store, its checkout, or /me.
 *
 * `back` is where the email's button returns to. On a store's own domain it
 * must be the store's woriki.app address, the only kind Woriki's sign-in
 * accepts.
 */
export default function BuyerSignIn({ back, email: initial = '', onDone, submitLabel }: {
  back: string; email?: string; onDone?: () => void; submitLabel?: string;
}) {
  const { t } = useT();
  const [email, setEmail] = useState(initial);
  const [sent, setSent] = useState(false);
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [news, setNews] = useState(false);
  const human = useHumanCheck();
  const field = 'w-full h-12 border-2 border-black bg-concrete px-4 font-tech text-sm outline-none focus:border-[var(--accent)]';

  async function send(e?: FormEvent) {
    e?.preventDefault();
    if (!buyer) return;
    const to = email.trim();
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(to)) { setErr(t('Enter your email address.')); return; }
    setBusy(true); setErr(null);
    const captchaToken = await human.wait();
    if (captchaToken === null) { setBusy(false); setErr(t(WAIT_FOR_CHECK)); return; }
    try { rememberReturn(new URL(back, window.location.origin).pathname); } catch { /* the code still works */ }
    try { if (news) localStorage.setItem(NEWS_PENDING, to.toLowerCase()); else localStorage.removeItem(NEWS_PENDING); } catch { /* the code path still saves it */ }
    const { error } = await buyer.auth.signInWithOtp({ email: to, options: { shouldCreateUser: true, emailRedirectTo: back, captchaToken: captchaToken || undefined } });
    setBusy(false);
    human.reset();
    if (error && isCaptchaError(error.message)) setErr(t(CHECK_FAILED));
    else if (error) setErr(/rate|seconds/i.test(error.message) ? t('Wait a minute, then ask for a new code.') : t(friendlyError(error.message)));
    else { setSent(true); setCode(''); }
  }
  async function verify(e: FormEvent) {
    e.preventDefault();
    if (!buyer) return;
    setBusy(true); setErr(null);
    const { error } = await buyer.auth.verifyOtp({ email: email.trim(), token: code.trim(), type: 'email' });
    setBusy(false);
    if (error) { setErr(t('That code did not work. Check the latest email, or send a new code.')); return; }
    try { localStorage.removeItem(NEWS_PENDING); } catch { /* fine */ }
    if (news) await saveNews(buyer, true, 'buyer_signup');
    onDone?.();
  }

  return !sent ? (
    <form onSubmit={send} className="grid gap-3" noValidate>
      <label className="grid gap-1.5"><span className="label text-[10px]">{t('Email address')}</span>
        <input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@example.com" autoComplete="email" className={field} /></label>
      <NewsTick checked={news} onChange={setNews} />
      {human.node}
      <button disabled={busy} className="bg-black text-white h-12 font-bold uppercase hover:bg-[var(--accent)] disabled:opacity-60">{busy ? t('Sending…') : (submitLabel ?? t('Email me a sign-in code'))}</button>
      <p className="font-tech text-[10px] uppercase opacity-60 flex items-center gap-1.5"><Lock className="w-3 h-3 shrink-0" /> {t('No password. A new email gets an account, free.')}</p>
      {err && <p role="alert" className="font-tech text-xs uppercase text-[var(--accent)]">{err}</p>}
    </form>
  ) : (
    <form onSubmit={verify} className="grid gap-3">
      <p className="text-sm opacity-80">{t('We sent a code to {email}. Type it here, or tap the button in the email.', { email: email.trim() })}</p>
      <input required inputMode="numeric" autoComplete="one-time-code" maxLength={10} value={code} autoFocus aria-label={t('Code from the email')}
        onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))} placeholder={t('Code from the email')} className={`${field} tracking-[0.3em] text-center text-lg`} />
      <button disabled={busy || code.length < 6} className="bg-black text-white h-12 font-bold uppercase hover:bg-[var(--accent)] disabled:opacity-60">{busy ? t('Checking…') : t('Sign in')}</button>
      {human.node}
      <div className="flex flex-wrap justify-between gap-2">
        <button type="button" onClick={() => send()} disabled={busy} className="font-tech text-[10px] uppercase underline opacity-70">{t('Send a new code')}</button>
        <button type="button" onClick={() => { setSent(false); setCode(''); setErr(null); }} className="font-tech text-[10px] uppercase underline opacity-70">{t('Use a different email')}</button>
      </div>
      {err && <p role="alert" className="font-tech text-xs uppercase text-[var(--accent)]">{err}</p>}
    </form>
  );
}

/** Where a store's sign-in email returns to: this page, or on a store's own domain, the store on woriki.app. */
export function storeReturn(base: string, slug: string, path = '/account'): string {
  return base ? `${window.location.origin}${base}${path}` : `https://woriki.app/s/${slug}${path}`;
}
