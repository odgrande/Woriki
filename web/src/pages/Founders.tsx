import '@fontsource/mrs-saint-delafield/400.css';   // the handwriting font, served with this page
import { Link } from 'react-router-dom';
import { ArrowRight, ExternalLink } from 'lucide-react';
import PageShell from '../components/PageShell';
import { START_URL } from '../components/SiteHeader';
import { AppIcon } from '../components/Logo';
import { useSiteLang } from '../lib/siteLang';

// /founders: who built Woriki, and why. Each note is signed with the founder's
// name in a handwriting font, made from the typed name: never a real
// signature, so nothing here can be lifted onto a document.
// A founder with shown: false is kept here but left off the page (Adeniyi,
// paused 12 Nov 2026); set it back to true to show them again.

const founders = [
  {
    name: 'Odunayo Bolarinwa', sign: 'Odunayo Bolarinwa', photo: '/img/founder-odunayo.webp', shown: true,
    role: 'Co-founder · CTO & COO',
    note: [
      'I am an IBM-certified full-stack developer who designs, with more than ten years in design and development, including over six years in front-end engineering. I have built websites, online stores and web applications for many clients in Nigeria and abroad, especially in the USA, the UK and Canada: custom web apps, Shopify and WooCommerce stores, payment integrations and automation.',
      'I have also built my own applications that did not last. They were made well, but they solved problems I imagined, not problems people had every day. Woriki is what I learned from that. I build what sellers tell us slows them down, test it with them, and keep the screens simple enough to use at the stall.',
    ],
    creds: ['IBM-certified developer', 'Apprenticeship certificates through Acadium'] as string[],
    links: [{ label: 'odunayobolarinwa.com', url: 'https://odunayobolarinwa.com' }, { label: 'Credentials', url: 'https://odunayobolarinwa.com/credentials/' }],
  },
  {
    name: 'Adeniyi Abiodun Adekunle', sign: 'Adeniyi Adekunle', photo: '/img/founder-adeniyi.webp', shown: false,
    role: 'Co-founder · CEO (Strategy)',
    note: [
      'For more than twenty years I have worked as a licensed auditor and a Lagos State contractor, and I have audited for major companies in Lagos, including telecom giants.',
      'An audit shows you where a business leaks: stock that is not where the books say, sales nobody wrote down, money nobody can trace. Big companies have systems to stop that. The trader at Balogun or Onitsha has a notebook and a phone full of chats. Woriki puts those systems in that phone: every sale recorded, one true stock count, and money that goes straight to the seller.',
    ],
    creds: ['Licensed auditor, 20+ years', 'Lagos State contractor', 'Audits for major companies in Lagos, including telecom giants', 'Leads Woriki’s strategy'],
    links: [] as { label: string; url: string }[],
  },
];
const shownFounders = founders.filter((f) => f.shown);
const adeniyiShown = shownFounders.some((f) => f.sign === 'Adeniyi Adekunle');

export default function Founders() {
  const { t } = useSiteLang();
  return (
    <PageShell title="Built by people who saw the problem." kicker="The founders">
      <div className="grid gap-16 lg:gap-24">
        <section className="grid lg:grid-cols-[1fr_1.4fr] gap-8" aria-labelledby="story">
          <div className="grid gap-6 lg:gap-10 content-start">
            <h2 id="story" className="text-3xl lg:text-5xl font-extrabold uppercase tracking-tightest leading-[0.9]">{t('How Woriki started')}</h2>
            <AppIcon className="w-20 lg:w-36 border-beam" />
          </div>
          <div className="grid gap-4 text-lg leading-relaxed max-w-[62ch]">
            <p>{t('Over the years, Odunayo built app after app. Many were good products, and most of them failed for the same reason: they did not solve a problem anyone had every morning.')}</p>
            <p>{t('Woriki started the other way round: with the bottlenecks wholesalers kept naming. A stock count that never matches. Hundreds of WhatsApp orders and no record. Resellers asking for a different price. Buyers calling fifty times to ask where their goods are. Money that is hard to see.')}</p>
            {adeniyiShown && <p>{t('Adeniyi had seen those same problems from the inside for twenty years, in the books of the businesses he audited. Together we turned them into one tool for the traders who keep Nigeria’s markets moving.')}</p>}
          </div>
        </section>

        {shownFounders.map((f, i) => (
          <section key={f.name} className={`grid lg:grid-cols-[280px_1fr] gap-8 lg:gap-14 border-beam p-6 lg:p-10 ${i % 2 ? 'bg-white' : 'bg-concrete'}`} aria-labelledby={`f${i}`}>
            <div className="grid gap-4 content-start">
              <img src={f.photo} alt={f.name} width={720} height={720} loading="lazy" decoding="async" className="w-full aspect-square object-cover grayscale border-beam bg-ink" />
              <div>
                <h2 id={`f${i}`} className="text-2xl font-extrabold uppercase tracking-tight leading-tight">{f.name}</h2>
                <p className="font-tech text-[11px] uppercase text-signal mt-1">{t(f.role)}</p>
              </div>
            </div>
            <div className="grid gap-5 content-start">
              {f.note.map((p) => <p key={p.slice(0, 24)} className="text-lg leading-relaxed max-w-[62ch]">{t(p)}</p>)}
              <p className="text-5xl sm:text-6xl leading-none text-ink -rotate-2 origin-left mt-2" style={{ fontFamily: '"Mrs Saint Delafield", cursive' }} aria-label={t('Signed, {name}', { name: f.name })}>{f.sign}</p>
              {f.creds.length > 0 && <ul className="grid gap-1.5 text-sm border-t-2 border-ink pt-4">
                {f.creds.map((c) => <li key={c} className="flex gap-2"><span className="w-1.5 h-1.5 bg-signal mt-2 shrink-0" aria-hidden />{t(c)}</li>)}
              </ul>}
              {f.links.length > 0 && (
                <div className="flex flex-wrap gap-3">
                  {f.links.map((l) => <a key={l.url} href={l.url} target="_blank" rel="noreferrer" className="label text-[11px] inline-flex items-center gap-1.5 border-b-2 border-ink pb-0.5 hover:text-signal hover:border-signal">{t(l.label)} <ExternalLink className="w-3.5 h-3.5" /></a>)}
                </div>
              )}
            </div>
          </section>
        ))}

        <section className="bg-ink text-concrete border-beam p-8 lg:p-14 grid lg:grid-cols-[1.4fr_1fr] gap-8 items-end">
          <h2 className="text-4xl lg:text-6xl font-extrabold uppercase tracking-tightest leading-[0.88]">{t('Tell us what slows you down.')}</h2>
          <div className="grid gap-3 lg:justify-items-end">
            <Link to={START_URL} className="flex items-center gap-3 bg-signal text-white px-8 py-4 font-bold uppercase hover:bg-white hover:text-black">{t('Start free')} <ArrowRight className="w-4 h-4" /></Link>
            <Link to="/contact" className="label text-[11px] underline">{t('Or talk to us')}</Link>
          </div>
        </section>
      </div>
    </PageShell>
  );
}
