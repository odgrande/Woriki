import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ArrowRight, Check } from 'lucide-react';
import PageShell from '../components/PageShell';
import HowItWorksFilm from '../components/HowItWorksFilm';
import { START_URL } from '../components/SiteHeader';
import { cleanCode, saveInvite } from '../lib/invite';

type Info = { name: string; slug: string; percent: number };

/** /join/CODE — a seller's invite: who sent it and what the new store gets. */
export default function Join() {
  const { code = '' } = useParams();
  const [info, setInfo] = useState<Info | null | undefined>(undefined);
  useEffect(() => {
    let stop = false;
    import('../lib/supabase').then(({ supabase }) => {
      if (!supabase) { setInfo(null); return; }
      supabase.rpc('referral_info', { p_code: cleanCode(code) }).then(({ data }) => {
        if (stop) return;
        const row = (data as Info[] | null)?.[0] ?? null;
        if (row) saveInvite(code);
        setInfo(row);
      });
    });
    return () => { stop = true; };
  }, [code]);

  const title = info ? `${info.name} invited you.` : 'Open your free store.';
  return (
    <PageShell title={title} kicker={info ? 'An invitation to Woriki' : 'Woriki'}>
      <div className="grid lg:grid-cols-[1.2fr_1fr] gap-10 lg:gap-16">
        <div className="grid gap-6 content-start">
          {info === undefined && <p className="font-tech text-xs uppercase">Checking the invite…</p>}
          {info === null && <p className="text-lg opacity-80">This invite link is not valid any more, but you can still open a free store in minutes.</p>}
          {info && (
            <p className="text-lg lg:text-xl leading-relaxed max-w-[52ch]">
              {info.name} runs their shop on Woriki. Open your own store free, and get <b className="text-signal">{info.percent}% off</b> your first Pro payment, monthly or yearly.
            </p>
          )}
          <ul className="grid gap-3">
            {['One stock count for WhatsApp, your website and your stall', 'Wholesale prices for resellers, retail for everyone else', 'Your money goes straight to you, with a tracking link for every order', 'Free forever. No card needed.'].map((t) => (
              <li key={t} className="flex gap-3"><Check className="w-5 h-5 shrink-0 text-signal" />{t}</li>
            ))}
          </ul>
          <div className="flex flex-wrap gap-3">
            <Link to={START_URL} className="flex items-center gap-3 bg-signal text-white px-7 py-4 font-bold uppercase hover:bg-black">Open my free store <ArrowRight className="w-4 h-4" /></Link>
            {info && <Link to={`/s/${info.slug}`} className="border-beam px-6 py-[14px] label hover:bg-black hover:text-white">See {info.name}’s store</Link>}
          </div>
        </div>
        {info && (
          <div className="border-beam bg-black text-concrete p-6 lg:p-8 grid gap-4 content-start">
            <p className="label text-signal">Your welcome gift</p>
            <p className="text-6xl lg:text-7xl font-extrabold tracking-tightest">{info.percent}% off</p>
            <p className="opacity-80">your first Woriki Pro payment. It is saved for you when you open your store from this link, and shows on your Pro page for 90 days.</p>
            <dl className="grid grid-cols-2 gap-0.5 bg-concrete/20 border-2 border-concrete/20 font-tech text-[11px] uppercase">
              <div className="bg-black p-3"><dt className="opacity-60">Pro monthly</dt><dd className="mt-1"><s className="opacity-50 mr-1">₦25,000</s> <b>₦{(25000 * (100 - info.percent) / 100).toLocaleString('en-NG')}</b></dd></div>
              <div className="bg-black p-3"><dt className="opacity-60">Pro yearly</dt><dd className="mt-1"><s className="opacity-50 mr-1">₦240,000</s> <b>₦{(240000 * (100 - info.percent) / 100).toLocaleString('en-NG')}</b></dd></div>
            </dl>
            <p className="font-tech text-[10px] uppercase opacity-60">Woriki Free stays free. Pro is optional.</p>
          </div>
        )}
      </div>
      <section className="mt-12 border-t-2 border-black pt-10 grid gap-6" aria-label="How Woriki works"><p className="label text-signal">How Woriki works</p><HowItWorksFilm /></section>
    </PageShell>
  );
}
