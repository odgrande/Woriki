import { Link } from 'react-router-dom';
import { ArrowRight, BadgeCheck, Check, Lock, Store } from 'lucide-react';
import PageShell from '../components/PageShell';
import HowItWorksFilm from '../components/HowItWorksFilm';
import WorikiFilm from '../components/WorikiFilm';
import { START_URL } from '../components/SiteHeader';
import { useSiteLang } from '../lib/siteLang';

const beliefs: { icon: typeof Check; title: string; body: string }[] = [
  { icon: Store, title: 'Built for people who sell by the dozen', body: 'Most store builders are made for one-piece-at-a-time shops. Woriki starts from the wholesaler: resellers, walk-in buyers and stall staff, on the same day, from the same stock.' },
  { icon: Check, title: 'The number on the screen is the truth', body: 'If the store says 12 are left, 12 are left. Two buyers can never pay for the same last piece, and every sale, restock and recount is written down.' },
  { icon: BadgeCheck, title: 'Simple enough for anyone at the stall', body: 'No training classes. If you can send a WhatsApp message, you can add a product, record a sale and send a waybill number.' },
  { icon: Lock, title: 'Your customers stay yours', body: 'We do not sell data or show ads. Buyers see only their own orders, and your stock and prices are visible only to your team.' },
];

// What broke the day before, and what Woriki does instead.
const fixes: [string, string, string][] = [
  ['Wholesale prices on a second website', 'One link, two prices', 'Approved resellers see their price; everyone else sees retail, or wholesale from your minimum.'],
  ['WhatsApp orders the stock never heard about', 'One count for every channel', 'Website, WhatsApp and stall sales all come off the same number, the moment they happen.'],
  ['Colour choices nobody could see', 'Big swatches that change the photo', 'Buyers tap a colour and see that colour, so 50 pieces arrive in the right one.'],
  ['Fifty calls asking “has it left?”', 'A tracking link for every order', 'Paid, packed, waybill sent, at the park, delivered. Buyers check the link instead of calling.'],
  ['Credit sales kept in a notebook', 'Who owes you, counted for you', 'Every credit sale comes off stock and stays on your list until it is paid, with reminders that go out by themselves.'],
  ['Guessing what you really made', 'Profit, every day', 'Add what you paid once and Today shows your real profit, with a warning before anything runs out.'],
];

const facts: [string, string][] = [
  ['1', 'stock count per item, shared by every channel'],
  ['15 min', 'hold while a buyer pays, so nobody oversells'],
  ['₦0', 'to open a store. No card needed'],
  ['2', 'prices on one link: retail and wholesale'],
];

export default function About() {
  const { t } = useSiteLang();
  return (
    <PageShell title="Why Woriki exists." kicker="About">
      <div className="grid gap-16 lg:gap-24">
        {/* The story, next to the place it comes from. */}
        <section className="grid lg:grid-cols-[1.15fr_1fr] border-beam">
          <div className="p-6 lg:p-12 grid gap-6 content-center lg:border-beam-r border-beam-b lg:border-b-0">
            <p className="label text-signal">{t('The story')}</p>
            <p className="text-2xl lg:text-[2.1rem] font-bold leading-snug tracking-tight [text-wrap:pretty]">
              {t('Ask a Lagos wholesaler about online store builders and you hear the same story: each one is missing a piece that breaks the day.')}
            </p>
            <p className="text-lg leading-relaxed opacity-80 max-w-[54ch]">
              {t('Woriki is one place for all of it: one stock count shared by your website, WhatsApp and stall, one link where retail buyers and approved wholesalers each see their own price, and a tracking link for every order.')}
            </p>
          </div>
          <figure className="group relative min-h-[300px] lg:min-h-[460px] overflow-hidden bg-rebar">
            <img src="/img/market-street.webp" alt={t('A busy Lagos market street')} loading="lazy" className="mono-img absolute inset-0 w-full h-full object-cover" />
            <figcaption className="absolute left-0 bottom-0 bg-concrete border-t-2 border-r-2 border-black px-4 py-2 font-tech text-[10px] uppercase">{t('Lagos · market day')}</figcaption>
          </figure>
        </section>

        <WorikiFilm />

        {/* Before and after, one row per problem. */}
        <section className="grid gap-6">
          <h2 className="text-3xl lg:text-5xl font-extrabold uppercase tracking-tightest leading-[0.9]">{t('What broke the day. What Woriki does.')}</h2>
          <ol className="border-beam">
            {fixes.map(([before, after, how], i) => (
              <li key={after} className="grid md:grid-cols-[64px_1fr_1.2fr] border-b-2 border-black last:border-b-0">
                <span className="hidden md:grid place-items-center border-r-2 border-black font-tech text-xs">{String(i + 1).padStart(2, '0')}</span>
                <p className="p-5 lg:p-6 md:border-r-2 border-black font-tech text-[13px] uppercase opacity-70 line-through decoration-signal decoration-[1.5px] self-center">{t(before)}</p>
                <div className="px-5 pb-5 md:p-6 grid gap-1">
                  <p className="font-extrabold uppercase text-lg leading-tight">{t(after)}</p>
                  <p className="text-sm opacity-75 leading-relaxed">{t(how)}</p>
                </div>
              </li>
            ))}
          </ol>
        </section>

        <section aria-label={t('Woriki in numbers')} className="grid grid-cols-2 lg:grid-cols-4 gap-0.5 bg-ink border-beam">
          {facts.map(([n, d]) => (
            <div key={d} className="bg-concrete p-6 lg:p-8 grid gap-2 content-start">
              <p className="text-5xl lg:text-6xl font-extrabold tracking-tightest">{t(n)}</p>
              <p className="font-tech text-[11px] uppercase opacity-70 leading-relaxed">{t(d)}</p>
            </div>
          ))}
        </section>

        <section className="grid gap-6">
          <h2 className="text-3xl lg:text-5xl font-extrabold uppercase tracking-tightest leading-[0.9]">{t('One order, start to finish.')}</h2>
          <div className="border-beam p-6 lg:p-12"><HowItWorksFilm /></div>
        </section>

        <section className="grid gap-6">
          <h2 className="text-3xl lg:text-5xl font-extrabold uppercase tracking-tightest leading-[0.9]">{t('What we believe')}</h2>
          <ul className="grid sm:grid-cols-2 gap-0.5 bg-ink border-beam">
            {beliefs.map(({ icon: Icon, title, body }) => (
              <li key={title} className="bg-concrete p-6 lg:p-10 grid gap-3 content-start">
                <Icon className="w-7 h-7 text-signal" />
                <h3 className="font-extrabold uppercase text-xl leading-tight">{t(title)}</h3>
                <p className="leading-relaxed opacity-80">{t(body)}</p>
              </li>
            ))}
          </ul>
        </section>

        <Link to="/founders" className="group border-beam bg-white grid sm:grid-cols-[1fr_auto] gap-4 items-center p-6 lg:p-10 hover:bg-ink hover:text-concrete">
          <span className="grid gap-2"><span className="label text-signal">{t('Who built Woriki')}</span>
            <span className="text-3xl lg:text-4xl font-extrabold uppercase tracking-tightest leading-[0.9]">{t('Meet the founders')}</span>
            <span className="opacity-80 max-w-[56ch]">{t('Odunayo Bolarinwa, CTO and COO, and Adeniyi Abiodun Adekunle, CEO and an auditor of more than twenty years: why we built Woriki and what we saw first.')}</span></span>
          <span className="label text-[11px] inline-flex items-center gap-2">{t('Read their story')} <ArrowRight className="w-4 h-4 group-hover:translate-x-1 transition-transform" /></span>
        </Link>

        <section className="border-beam bg-ink text-concrete grid lg:grid-cols-[1.4fr_1fr]">
          <div className="p-6 lg:p-12 grid gap-3 lg:border-r-2 border-concrete/20 border-b-2 lg:border-b-0">
            <p className="label text-signal">{t('Built in Lagos, for markets like Balogun, Idumota and Trade Fair')}</p>
            <p className="text-4xl lg:text-6xl font-extrabold uppercase tracking-tightest leading-[0.88]">{t('Open before the next market day.')}</p>
          </div>
          <div className="p-6 lg:p-12 grid gap-3 content-center">
            <Link to={START_URL} className="bg-signal text-white px-6 py-4 font-bold uppercase flex items-center justify-center gap-2 hover:bg-white hover:text-black">{t('Start free')} <ArrowRight className="w-4 h-4" /></Link>
            <Link to="/switch" className="border-2 border-concrete px-6 py-4 font-bold uppercase text-center hover:bg-concrete hover:text-black">{t('Switch to Woriki')}</Link>
            <Link to="/faq" className="font-tech text-[10px] uppercase underline text-center opacity-70 hover:opacity-100">{t('How Woriki works')}</Link>
          </div>
        </section>
      </div>
    </PageShell>
  );
}
