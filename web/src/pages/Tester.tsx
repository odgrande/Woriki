import { useEffect, useState, type FormEvent } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ArrowRight, Eye, MessageSquareText, ShoppingBag, Store } from 'lucide-react';
import { LogoA } from '../components/Logo';
import { START_URL } from '../components/SiteHeader';
import { supabase } from '../lib/supabase';
import { forgetTester, greetName, isCode, normCode, readTester, saveTester, showCode } from '../lib/tester';
import { isTestMode, usePublicSettings } from '../lib/settings';

type Info = { ok: boolean; name?: string; focus?: string | null; joined?: boolean };

/**
 * woriki.app/test/CODE: a tester's own invite. They read what testing means
 * and what we record, tap Join, then use the real site. /test alone asks
 * for the code, for anyone who was given it on a call.
 */
export default function Tester() {
  const { code: raw } = useParams();
  const code = normCode(raw ?? '');
  const navigate = useNavigate();
  const [info, setInfo] = useState<Info | null>(null);
  const [mine, setMine] = useState(readTester() === code && isCode(code));
  const [busy, setBusy] = useState(false);
  const [typed, setTyped] = useState('');
  const testing = isTestMode(usePublicSettings());

  useEffect(() => { document.title = 'Test Woriki · invite only'; }, []);
  useEffect(() => {
    if (!isCode(code) || !supabase) { setInfo(raw ? { ok: false } : null); return; }
    supabase.rpc('tester_open', { p_code: code }).then(({ data }) => {
      const r = (data as Info | null) ?? { ok: false };
      setInfo(r);
      if (!r.ok && readTester() === code) { forgetTester(); setMine(false); }
    });
  }, [code, raw]);

  async function join() {
    if (!supabase) return;
    setBusy(true);
    const { data } = await supabase.rpc('tester_join', { p_code: code });
    setBusy(false);
    const r = (data as Info | null) ?? { ok: false };
    if (!r.ok) { setInfo({ ok: false }); return; }
    saveTester(code); setMine(true); setInfo(r);
  }

  function enter(e: FormEvent) {
    e.preventDefault();
    const c = normCode(typed);
    if (isCode(c)) navigate(`/test/${c}`);
  }

  return (
    <div className="min-h-screen bg-concrete text-rebar flex flex-col">
      <header className="px-5 sm:px-10 py-4 flex items-center justify-between gap-4 border-b-2 border-black">
        <Link to="/" aria-label="Woriki home"><LogoA className="w-[92px] text-[11px]" /></Link>
        <span className="label text-[11px]">Testers · invite only</span>
      </header>

      <main className="flex-1 px-5 sm:px-10 py-10 lg:py-14 grid gap-10 content-start max-w-4xl w-full [&>*]:min-w-0">
        {!raw ? (
          <section className="grid gap-5 max-w-xl">
            <p className="label text-signal">Invite only</p>
            <h1 className="text-[12vw] sm:text-6xl lg:text-7xl font-extrabold uppercase tracking-tightest leading-[0.88]">Got a tester code?</h1>
            <p className="text-lg opacity-80">Type the code the Woriki team gave you. It looks like ABCDE-12345.</p>
            <form onSubmit={enter} className="flex max-w-md">
              <input value={typed} onChange={(e) => setTyped(e.target.value)} placeholder="ABCDE-12345" aria-label="Tester code" autoCapitalize="characters"
                className="flex-1 min-w-0 w-0 h-14 border-2 border-black bg-paper px-4 font-tech text-lg uppercase tracking-widest outline-none focus:border-signal" />
              <button disabled={!isCode(normCode(typed))} className="bg-black text-white px-6 font-bold uppercase disabled:opacity-50 hover:bg-signal">Open</button>
            </form>
          </section>
        ) : info === null ? (
          <p className="font-tech text-xs uppercase">Loading…</p>
        ) : !info.ok ? (
          <section className="grid gap-4 max-w-xl">
            <p className="label text-signal">Testers</p>
            <h1 className="text-[11vw] sm:text-5xl lg:text-6xl font-extrabold uppercase tracking-tightest leading-[0.9]">This invite is not active.</h1>
            <p className="text-lg opacity-80">The link may be mistyped, or testing on it has ended. Ask the person from Woriki who sent it to you.</p>
            <Link to="/" className="justify-self-start label text-[11px] border-b-2 border-black pb-1 hover:text-signal hover:border-signal">Go to Woriki</Link>
          </section>
        ) : (
          <>
            <section className="grid gap-5">
              <p className="label text-signal">You are invited · code {showCode(code)}</p>
              {/* The greeting and name on the first line, the rest under it. */}
              <h1 className="grid gap-[0.18em] text-[9vw] sm:text-6xl lg:text-7xl font-extrabold uppercase tracking-tightest leading-[0.9] break-words">
                <span className="block">Hi&nbsp;{greetName(info.name)}.</span>
                <span className="block [text-wrap:balance]">{mine ? 'You’re in.' : 'Help us test Woriki.'}</span>
              </h1>
              <p className="text-lg opacity-80 max-w-2xl">
                {mine ? `Use Woriki the way you normally would. Whenever something is easy, confusing or broken, tap Feedback at the bottom right of the page.${testing ? ' Payments use practice money and no real courier comes, so try everything.' : ''}`
                  : 'You are one of a few people trying Woriki before everyone else. Use it like you normally would and tell us how it went. Every word is read by the founders.'}
              </p>
              {info.focus && (
                <div className="border-beam bg-paper p-4 max-w-2xl">
                  <p className="label text-[10px] mb-1">What to try first</p>
                  <p className="font-bold">{info.focus}</p>
                </div>
              )}
            </section>

            {mine ? (
              <section className="grid sm:grid-cols-2 gap-0.5 bg-black border-2 border-black">
                <Link to={START_URL} className="group bg-concrete p-6 grid gap-2 hover:bg-black hover:text-white">
                  <Store className="w-7 h-7 text-signal" aria-hidden />
                  <span className="text-xl font-extrabold uppercase">Open a store</span>
                  <span className="text-sm opacity-75">Sign up as a seller, add products, share your link.</span>
                  <span className="label text-[11px] flex items-center gap-2 mt-1">Start <ArrowRight className="w-4 h-4" /></span>
                </Link>
                <Link to="/track" className="group bg-concrete p-6 grid gap-2 hover:bg-black hover:text-white">
                  <ShoppingBag className="w-7 h-7 text-signal" aria-hidden />
                  <span className="text-xl font-extrabold uppercase">Shop as a buyer</span>
                  <span className="text-sm opacity-75">Open a store link a seller sent you, add to cart, follow an order.</span>
                  <span className="label text-[11px] flex items-center gap-2 mt-1">Browse <ArrowRight className="w-4 h-4" /></span>
                </Link>
              </section>
            ) : (
              <section className="grid gap-5 max-w-2xl">
                <ol className="grid gap-0.5 bg-black border-2 border-black">
                  {[
                    ['Join below', 'This device remembers you are testing.'],
                    testing
                      ? ['Use Woriki, with practice money', 'Open a store or shop as a buyer. Payments use practice money (on the payment page, use the Test cards panel) and courier bookings are practice runs. No real money moves and no rider comes.']
                      : ['Use the real Woriki', 'Open a store or shop as a buyer. Orders and payments are real, so only pay for what you really want.'],
                    ['Tap Feedback', 'At the bottom right of every page. Say what you were doing and how it felt; add a screenshot if it helps.'],
                  ].map(([h, b], i) => (
                    <li key={h} className="bg-concrete p-4 grid grid-cols-[auto_1fr] gap-4 items-start">
                      <span className="font-extrabold text-3xl text-signal leading-none">{String(i + 1).padStart(2, '0')}</span>
                      <span><b className="uppercase block">{h}</b><span className="text-sm opacity-80">{b}</span></span>
                    </li>
                  ))}
                </ol>
                <div className="flex items-start gap-3 text-sm">
                  <Eye className="w-5 h-5 shrink-0 text-signal mt-0.5" aria-hidden />
                  <p className="opacity-80">While you test, we note which pages you open and how often, never what you type, and keep the feedback and screenshots you send. Only the Woriki founders see them, and we delete them when testing ends, at most 12 months after you join. See the <Link to="/privacy" className="underline">privacy policy</Link>.</p>
                </div>
                <button onClick={join} disabled={busy} className="justify-self-start flex items-center gap-3 bg-signal text-white px-8 py-4 text-lg font-bold uppercase hover:bg-black disabled:opacity-60">
                  {busy ? 'Joining…' : 'Join testing'} <ArrowRight className="w-5 h-5" />
                </button>
              </section>
            )}

            {mine && (
              <section className="flex flex-wrap items-center gap-4 border-t-2 border-black pt-6">
                <MessageSquareText className="w-5 h-5 text-signal" aria-hidden />
                <p className="text-sm opacity-80 flex-1 min-w-[220px]">Done testing on this phone or computer? The Feedback tab goes away; your link still works if you come back.</p>
                <button onClick={() => { forgetTester(); setMine(false); }} className="label text-[11px] border-2 border-black px-4 py-2.5 hover:bg-black hover:text-white">Stop testing here</button>
              </section>
            )}
          </>
        )}
      </main>

      <footer className="px-5 sm:px-10 py-6 flex flex-wrap items-center justify-between gap-4 font-tech text-[10px] uppercase border-t-2 border-black">
        <span className="opacity-70">Woriki testers · invite only</span>
        <nav aria-label="More" className="flex flex-wrap gap-4">
          <Link to="/" className="hover:text-signal">Woriki home</Link>
          <Link to="/contact" className="hover:text-signal">Contact</Link>
          <Link to="/privacy" className="hover:text-signal">Privacy</Link>
        </nav>
      </footer>
    </div>
  );
}
