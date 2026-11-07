import FraudWarning from '../components/FraudWarning';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, BookOpen, Copy, HelpCircle, Mail, MessageCircle } from 'lucide-react';
import PageShell from '../components/PageShell';
import { COMPANY } from '../lib/company';
import SocialLinks from '../components/SocialLinks';
import { useSiteLang } from '../lib/siteLang';

const DESKS = [
  { key: 'support', title: 'Support', body: 'Questions, accounts, stores, payments, privacy and anything else.' },
  { key: 'shipping', title: 'Deliveries', body: 'A late order, a courier, a tracking link.' },
  { key: 'refunds', title: 'Refunds & returns', body: 'A refund that has not arrived, or a store that will not help with a return.' },
] as const;

const reasons = [
  ['Help setting up your store', 'Your business name, what you sell and which market you are in.'],
  ['A problem with an order', 'The order reference (it starts with WRK-) from your tracking link.'],
  ['A payment that went wrong', 'The order reference and the time you paid. Never send card numbers or PINs.'],
  ['Partnerships and press', 'Who you are and what you have in mind.'],
  ['A store you think is a scam', 'Use the Report page (woriki.app/report): it goes straight to the Woriki team.'],
];

/** "woriki.app/report" inside a sentence (any language) becomes a link to the Report page. */
const withReportLink = (text: string) => text.split('woriki.app/report').flatMap((part, i) =>
  i === 0 ? [part] : [<Link key={i} to="/report" className="underline font-semibold hover:text-signal">woriki.app/report</Link>, part]);

export default function Contact() {
  const { t } = useSiteLang();
  const [copied, setCopied] = useState<string | null>(null);
  const copy = async (address: string) => {
    try { await navigator.clipboard.writeText(address); setCopied(address); setTimeout(() => setCopied(null), 2000); } catch { /* user can select the text */ }
  };

  return (
    <PageShell title="Talk to us." kicker="Contact">
      <FraudWarning className="mb-8" />
      <Link to="/docs" className="group mb-10 border-beam bg-slab hover:bg-black hover:text-white flex flex-col sm:flex-row sm:items-center justify-between gap-4 p-5 lg:p-6">
        <span className="flex items-start gap-4">
          <BookOpen className="w-8 h-8 shrink-0 text-signal" aria-hidden />
          <span>
            <span className="block font-extrabold uppercase text-lg tracking-tight">{t('How do I…?')}</span>
            <span className="block opacity-70 group-hover:opacity-90">{t('Step-by-step guides for every screen, with examples.')}</span>
          </span>
        </span>
        <span className="label text-[11px] flex items-center gap-2 shrink-0">{t('Open the guides')} <ArrowRight className="w-4 h-4" /></span>
      </Link>
      <Link to="/faq" className="group mb-8 border-beam bg-slab hover:bg-black hover:text-white flex flex-col sm:flex-row sm:items-center justify-between gap-4 p-5 lg:p-6">
        <span className="flex items-start gap-4">
          <HelpCircle className="w-8 h-8 shrink-0 text-signal" />
          <span>
            <span className="block font-extrabold uppercase text-lg tracking-tight">{t('Quick answers first?')}</span>
            <span className="block opacity-70 group-hover:opacity-90">{t('How Woriki works, how wholesale prices work, how payment and delivery work, with real examples.')}</span>
          </span>
        </span>
        <span className="label flex items-center gap-2 shrink-0">{t('Read the FAQ')} <ArrowRight className="w-4 h-4" /></span>
      </Link>
      <div className={`grid ${COMPANY.whatsapp ? 'lg:grid-cols-2' : ''} gap-0.5 bg-black border-beam`}>
        <section className="bg-concrete p-6 lg:p-10 flex flex-col gap-6">
          <Mail className="w-8 h-8" />
          <div>
            <h2 className="label mb-2">{t('Email')}</h2>
            <p className="text-2xl lg:text-3xl font-extrabold tracking-tight break-all">{COMPANY.emails.support}</p>
            <p className="opacity-70 mt-2">{t('Tap to open your email app, or copy the address. We answer every email.')}</p>
          </div>
          <ul className="grid gap-0.5 bg-black border-beam">
            {DESKS.map((d) => {
              const address = COMPANY.emails[d.key];
              return (
                <li key={d.key} className="bg-concrete p-4 grid sm:grid-cols-[1fr_auto] gap-3 sm:items-center">
                  <div className="min-w-0">
                    <p className="label text-[10px] text-signal">{t(d.title)}</p>
                    <a href={`mailto:${address}`} className="block font-extrabold text-lg tracking-tight break-all hover:text-signal">{address}</a>
                    <p className="text-sm opacity-70">{t(d.body)}</p>
                  </div>
                  <div className="flex gap-2">
                    <a href={`mailto:${address}`} className="bg-signal text-white px-4 py-2.5 label text-[10px] font-bold hover:bg-black">{t('Write')}</a>
                    <button onClick={() => copy(address)} className="border-beam px-4 py-2.5 label text-[10px] hover:bg-black hover:text-white flex items-center gap-2">
                      <Copy className="w-3.5 h-3.5" /> {copied === address ? t('Copied') : t('Copy')}
                    </button>
                  </div>
                </li>
              );
            })}
          </ul>
        </section>
        {COMPANY.whatsapp && (
        <section className="bg-concrete p-6 lg:p-10 flex flex-col gap-6">
          <MessageCircle className="w-8 h-8" />
          <div>
            <h2 className="label mb-2">WhatsApp</h2>
            <p className="text-2xl lg:text-3xl font-extrabold tracking-tight">{COMPANY.whatsapp}</p>
          </div>
        </section>
        )}
      </div>

      <section className="mt-12 border-beam bg-concrete p-6 lg:p-10 grid gap-3">
        <h2 className="text-2xl font-extrabold uppercase tracking-tight">{t('Follow @woriki')}</h2>
        <p className="opacity-80">{t('News and tips on Facebook, X and Instagram.')}</p>
        <SocialLinks />
      </section>

      <section className="mt-12">
        <h2 className="text-2xl font-extrabold uppercase tracking-tight mb-6">{t('What to include')}</h2>
        <div className="border-beam-t">
          {reasons.map(([title, body]) => (
            <div key={title} className="grid md:grid-cols-[1fr_2fr] gap-2 py-4 border-b-2 border-black px-2">
              <p className="font-bold uppercase">{t(title)}</p>
              <p className="opacity-80">{withReportLink(t(body))}</p>
            </div>
          ))}
        </div>
        <p className="font-tech text-xs uppercase opacity-60 mt-6">
          {t('Bought from a store on Woriki? The store itself handles your goods and delivery. Its details are on your tracking link.')}
        </p>
      </section>
    </PageShell>
  );
}
