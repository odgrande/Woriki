import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ArrowRight, Check } from 'lucide-react';
import { LogoA } from '../components/Logo';
import { rememberReturn } from '../components/AuthReturn';
import { START_URL } from '../components/SiteHeader';
import { supabase } from '../lib/supabase';
import HowItWorksFilm from '../components/HowItWorksFilm';
import { useSiteLang } from '../lib/siteLang';

type Info = { state: 'open' | 'joined' | 'expired' | 'not_found'; business?: string; market?: string | null; city?: string | null; whatsapp?: string | null; email_hint?: string };
export const INVITE_KEY = 'woriki-seller-invite';

/**
 * woriki.app/join/CODE: a seller Woriki invited. Their details ride along to
 * the store set-up; they sign in with their own email, so the store is theirs.
 */
export default function JoinInvite() {
  const { t } = useSiteLang();
  const { code = '' } = useParams();
  const navigate = useNavigate();
  const [info, setInfo] = useState<Info | null>(null);
  useEffect(() => { document.title = 'Your Woriki store is ready · Woriki'; }, []);
  useEffect(() => {
    if (!supabase) { setInfo({ state: 'not_found' }); return; }
    supabase.rpc('seller_invite_info', { p_code: code }).then(({ data }) => setInfo((data as Info) ?? { state: 'not_found' }));
  }, [code]);

  async function open() {
    if (!info || info.state !== 'open') return;
    try {
      sessionStorage.setItem('woriki-signup', JSON.stringify({ business: info.business, market: info.market ?? '', phone: info.whatsapp ?? '', city: info.city ?? '' }));
      sessionStorage.setItem(INVITE_KEY, code);
    } catch { /* the set-up form can still be filled by hand */ }
    const { data } = await supabase!.auth.getSession();
    if (data.session) { navigate('/app/start?new=1'); return; }
    rememberReturn('/app/start?new=1');
    navigate(START_URL);
  }

  const where = [info?.market, info?.city].filter(Boolean).join(', ');
  return (
    <div className="min-h-screen bg-concrete text-rebar flex flex-col">
      <header className="px-5 sm:px-10 py-4 border-b-2 border-black"><Link to="/" aria-label={t('Woriki home')}><LogoA className="w-[92px] text-[11px]" /></Link></header>
      <main className="flex-1 px-5 sm:px-10 py-12 grid content-start max-w-5xl gap-6">
        {!info && <p className="label">{t('Opening your invite…')}</p>}
        {info?.state === 'open' && (
          <>
            <p className="label text-signal">{t('Your invite from Woriki')}</p>
            <h1 className="text-5xl sm:text-6xl font-extrabold uppercase tracking-tightest leading-[0.88]">{t('Your store is ready to open.')}</h1>
            <div className="border-beam bg-white p-5 grid gap-1">
              <p className="text-2xl font-extrabold uppercase tracking-tight">{info.business}</p>
              {where && <p className="font-tech text-xs uppercase opacity-70">{where}</p>}
            </div>
            <ul className="grid gap-2">
              {[t('Sign in with your email ({email}) and the code we send', { email: String(info.email_hint) }), t('Your store opens with these details; change anything later'), t('Free forever, no card. Your money goes straight to you')].map((line) => (
                <li key={line} className="flex gap-3"><Check className="w-5 h-5 text-signal shrink-0 mt-0.5" /><span>{line}</span></li>
              ))}
            </ul>
            <button onClick={open} className="justify-self-start inline-flex items-center gap-3 bg-signal text-white px-8 py-4 text-lg font-bold uppercase hover:bg-black">{t('Open my store')} <ArrowRight className="w-5 h-5" /></button>
            <section className="border-t-2 border-black pt-8 mt-4 grid gap-6" aria-label={t('How Woriki works')}><p className="label text-signal">{t('How Woriki works')}</p><HowItWorksFilm /></section>
          </>
        )}
        {info && info.state !== 'open' && (
          <>
            <h1 className="text-4xl sm:text-5xl font-extrabold uppercase tracking-tightest leading-[0.9]">
              {info.state === 'joined' ? t('This invite has been used.') : info.state === 'expired' ? t('This invite has ended.') : t('We could not find this invite.')}
            </h1>
            <p className="opacity-80">{info.state === 'joined' ? t('Your store is open: sign in to manage it.') : t('Ask the person who invited you for a new link, or open your store yourself in a minute.')}</p>
            <Link to={info.state === 'joined' ? '/login?next=/app' : '/start'} className="justify-self-start bg-signal text-white px-8 py-4 font-bold uppercase hover:bg-black">{info.state === 'joined' ? t('Sign in') : t('Open a store free')}</Link>
          </>
        )}
      </main>
    </div>
  );
}
