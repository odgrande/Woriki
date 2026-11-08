import FraudWarning from '../components/FraudWarning';
import { useEffect, useState, type FormEvent } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { rememberReturn } from '../components/AuthReturn';
import { ArrowLeft, Mail } from 'lucide-react';
import { LogoA } from '../components/Logo';
import { supabase } from '../lib/supabase';
import { useSession } from '../lib/auth';
import { CHECK_FAILED, isCaptchaError, useHumanCheck, WAIT_FOR_CHECK } from '../lib/humanCheck';

// Google sign-in shows only once the Google provider is configured in Supabase.
const GOOGLE = import.meta.env.VITE_GOOGLE_SIGNIN === 'on';

// Only same-site paths are allowed as the place to land after signing in.
// Only paths on this site: no other hosts, no backslash tricks.
// Only a page on this site: read the way the browser reads it (hidden tabs and line breaks
// removed), so "/<tab>/evil.example" can never become "//evil.example".
const safeNext = (n: string | null) => {
  if (!n) return '/app';
  try {
    const u = new URL(n, window.location.origin);
    const p = u.pathname + u.search + u.hash;
    return u.origin === window.location.origin && p.startsWith('/') && !p.startsWith('//') && !p.includes('\\') ? p : '/app';
  } catch { return '/app'; }
};

export default function Login() {
  const [params] = useSearchParams();
  const next = safeNext(params.get('next'));
  const navigate = useNavigate();
  const session = useSession();
  const [email, setEmail] = useState('');
  const [step, setStep] = useState<'email' | 'code'>('email');
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const human = useHumanCheck();

  useEffect(() => { if (session) navigate(next, { replace: true }); }, [session, next, navigate]);
  const starting = next.startsWith('/app/start');
  useEffect(() => { document.title = `${starting ? 'Start free' : 'Sign in'} · Woriki`; }, [starting]);

  async function sendCode(e: FormEvent) {
    e.preventDefault();
    if (!supabase) return;
    setBusy(true); setError(null);
    const captchaToken = await human.wait();
    if (captchaToken === null) { setBusy(false); setError(WAIT_FOR_CHECK); return; }
    rememberReturn(`/login?next=${encodeURIComponent(next)}`);
    const { error } = await supabase.auth.signInWithOtp({
      email: email.trim(),
      options: { shouldCreateUser: true, emailRedirectTo: `${window.location.origin}/login?next=${encodeURIComponent(next)}`, captchaToken: captchaToken || undefined },
    });
    setBusy(false);
    human.reset();
    if (error && isCaptchaError(error.message)) setError(CHECK_FAILED);
    else if (error) setError(error.status === 429 ? 'Too many codes requested. Wait a minute and try again.' : 'We could not send the code. Check the email address.');
    else setStep('code');
  }

  async function verify(e: FormEvent) {
    e.preventDefault();
    if (!supabase) return;
    setBusy(true); setError(null);
    const { error } = await supabase.auth.verifyOtp({ email: email.trim(), token: code.trim(), type: 'email' });
    setBusy(false);
    if (error) setError('That code is wrong or has expired. Check the latest email, or send a new code.');
  }

  async function google() {
    if (!supabase) return;
    setError(null);
    const { error } = await supabase.auth.signInWithOAuth({
      provider: 'google',
      options: { redirectTo: `${window.location.origin}/login?next=${encodeURIComponent(next)}` },
    });
    if (error) setError('Google sign-in is not available right now. Use your email instead.');
  }

  return (
    <div className="min-h-screen grid lg:grid-cols-2">
      <div className="hidden lg:flex flex-col justify-between bg-ink text-concrete p-12 relative overflow-hidden">
        <img src="/img/login-warehouse.webp" alt="" className="mono-img absolute inset-0 w-full h-full object-cover opacity-45" />
        <div className="absolute inset-0 bg-gradient-to-t from-black via-black/60 to-black/30" aria-hidden />
        <Link to="/" aria-label="Woriki home" className="text-concrete relative"><LogoA className="w-40 text-[14px]" /></Link>
        <div className="relative">
          <p className="label text-signal mb-4">For merchants and resellers</p>
          <p className="text-5xl font-extrabold uppercase tracking-tightest leading-[0.9]">Wholesale.<br />Retail.<br /><span className="text-signal">One store.</span></p>
        </div>
        <p className="relative font-tech text-[10px] uppercase opacity-60">No password to remember. We email you a sign-in code.</p>
      </div>

      <main className="flex flex-col p-5 sm:p-10">
        <div className="flex items-center justify-between mb-12">
          <Link to="/" className="lg:hidden" aria-label="Woriki home"><LogoA className="w-24 text-[11px]" /></Link>
          <Link to="/" className="label flex items-center gap-2 hover:text-signal ml-auto"><ArrowLeft className="w-4 h-4" /> Home</Link>
        </div>
        <div className="w-full max-w-sm mx-auto my-auto grid gap-6">
          <div>
            <p className="label text-signal mb-2">Sellers</p>
            <h1 className="text-4xl font-extrabold uppercase tracking-tightest leading-[0.9] mb-3">{starting ? 'Start free' : 'Sign in'}</h1>
            <p className="opacity-70">{starting ? 'Enter your email and we send you a code. No password, no card. Then you set up your store in a few minutes.' : 'For your store dashboard. New here? The same steps create your account.'}</p>
          </div>

          {GOOGLE && (<>
          <button onClick={google} className="border-beam bg-paper py-3.5 font-bold flex items-center justify-center gap-3 hover:bg-ink hover:text-concrete">
            <svg viewBox="0 0 24 24" className="w-5 h-5" aria-hidden><path fill="#EA4335" d="M12 10.2v3.9h5.5c-.2 1.3-1.7 3.8-5.5 3.8-3.3 0-6-2.7-6-6.1s2.7-6.1 6-6.1c1.9 0 3.1.8 3.8 1.5l2.6-2.5C16.8 3.2 14.6 2.2 12 2.2 6.6 2.2 2.2 6.6 2.2 12s4.4 9.8 9.8 9.8c5.7 0 9.4-4 9.4-9.6 0-.6-.1-1.1-.2-1.6H12z" /></svg>
            Continue with Google
          </button>

          <div className="flex items-center gap-3 font-tech text-[10px] uppercase opacity-60"><span className="h-px flex-1 bg-ink/30" />or<span className="h-px flex-1 bg-ink/30" /></div>
          </>)}

          {step === 'email' ? (
            <form onSubmit={sendCode} className="grid gap-3">
              <label htmlFor="login-email" className="label text-[10px]">Email address</label>
              <input id="login-email" type="email" required autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)}
                placeholder="you@example.com" className="border-beam bg-paper px-4 py-3 font-tech text-sm" />
              {human.node}
              <button disabled={busy} className="bg-signal text-white py-3.5 font-bold uppercase flex items-center justify-center gap-2 hover:bg-ink hover:text-concrete disabled:opacity-60">
                <Mail className="w-4 h-4" /> {busy ? 'Sending…' : 'Email me a sign-in code'}
              </button>
            </form>
          ) : (
            <form onSubmit={verify} className="grid gap-3">
              <div className="border-beam bg-paper p-4 grid gap-1">
                <p className="font-bold">Check your email</p>
                <p className="text-sm">We sent a code to <b className="break-all">{email}</b>. Type it below, or tap the button in the email. Check spam if it is not there in a minute.</p>
              </div>
              <label htmlFor="login-code" className="label text-[10px]">Type the code from the email</label>
              <input id="login-code" inputMode="numeric" autoComplete="one-time-code" required maxLength={10} value={code}
                onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))}
                placeholder="Code" className="border-beam bg-paper px-4 py-3 font-tech text-2xl tracking-[0.3em] text-center" />
              <button disabled={busy || code.length < 6} className="bg-signal text-white py-3.5 font-bold uppercase hover:bg-ink hover:text-concrete disabled:opacity-60">
                {busy ? 'Checking…' : 'Sign in'}
              </button>
              <button type="button" onClick={() => { setStep('email'); setCode(''); }} className="label text-[10px] underline justify-self-start">Use a different email</button>
            </form>
          )}

          <FraudWarning compact className="mt-2" />
          {!error && params.get('link') === 'expired' && <p role="alert" className="font-tech text-xs text-signal">That sign-in link has expired or was already used. Ask for a new code.</p>}
          {error && <p role="alert" className="font-tech text-xs text-signal">{error}</p>}
          <p className="text-xs opacity-70 border-l-4 border-ink/30 pl-3">Shopping, not selling? Sign in on the store you bought from, or see all your orders in <Link to="/me" className="underline">My orders</Link>.</p>
          <p className="text-xs opacity-60">By continuing you agree to the <Link to="/terms" className="underline">Terms</Link> and <Link to="/privacy" className="underline">Privacy policy</Link>.</p>
        </div>
      </main>
    </div>
  );
}
