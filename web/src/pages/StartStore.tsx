import { useExitIntent } from '../lib/exitIntent';
import Photo from '../components/Photo';
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, Check, ChevronDown, MessageCircle, X } from 'lucide-react';
import { LogoA } from '../components/Logo';
import StoreSignup from '../components/StoreSignup';
import { START_URL } from '../components/SiteHeader';
import OfferBar, { Clock, useOffer } from '../components/OfferBar';
import LivePulse from '../components/LivePulse';
import Reviews from '../components/Reviews';
import ThemeToggle from '../components/ThemeToggle';
import WorikiReceipt from '../components/WorikiReceipt';
import CompareTable from '../components/CompareTable';
import Ticker from '../components/MarketTicker';
import People from '../components/People';
import HowItWorksFilm from '../components/HowItWorksFilm';
import WorikiFilm from '../components/WorikiFilm';
import { COMPANY } from '../lib/company';
import { FREE_LIMITS } from '../lib/plan';
import Shape from '../components/Shape';
import type { ShapeName } from '../lib/shapes';
import { useSiteLang } from '../lib/siteLang';
import { SiteLangNote, SiteLangPicker } from '../components/SiteLang';
import AlertsSection from '../components/AlertsSection';
import AutomationSection from '../components/AutomationSection';

// woriki.app/start: the page ads, flyers and WhatsApp messages point to.
// A sales page: the promise, the problems sellers told us about, what runs by
// itself, where the money goes, Free vs Pro, questions, one action. Every
// claim is true today; numbers are live or not shown; no dates about Woriki.

const pains: { was: string; fix: string; shape: ShapeName }[] = [
  { shape: 'checker', was: 'Sold out, still selling', fix: 'One stock count for your website, WhatsApp and the shop floor. A sale anywhere comes off everywhere, even recorded offline at the stall.' },
  { shape: 'chevrons', was: 'Hundreds of WhatsApp chats', fix: 'Every product has a link to paste in a chat. Orders land in one list with a number, the pieces held, and the reply written for you.' },
  { shape: 'arrow', was: 'Uploading takes a week', fix: 'Photos and a price from your phone, every colour and size in one grid, or import your price list from a spreadsheet in one go.' },
  { shape: 'rings', was: 'Buyers pick the wrong colour', fix: 'Tap a colour and the photo changes to that colour, big, so nobody orders gold when they wanted silver.' },
  { shape: 'dot', was: 'Two shops for retail and wholesale', fix: 'One link. Walk-in buyers see retail prices; resellers you approve see wholesale, even below your minimum.' },
  { shape: 'target', was: '“Has it left?” fifty times a day', fix: 'Every order has a tracking page: packed, sent, at the park, delivered. Buyers check it instead of calling you.' },
];

const automatic = [
  'Stock comes off the moment a sale is paid or confirmed, on every channel',
  'Pieces are held while a buyer pays, and go back on sale by themselves if they do not',
  'Couriers booked by themselves when an order is paid, if you switch it on',
  "Courier prices at checkout, or a bus park for buyers in other states",
  'Your phone pops up the moment an order comes in, free; on Pro your buyers get an alert at every step',
  'The buyer’s tracking page and emails move on with every step',
  'WhatsApp messages for each step written for you, in English or Pidgin',
  'A sales email at 7pm every day, and low-stock alerts on Pro',
];

const questions = [
  { q: 'Do I need Pro?', a: 'No. Free is free forever and runs your store end to end: your website, one stock count, wholesale prices, checkout, couriers and tracking, with unlimited orders. Free has fair limits, listed on the Pricing page (for example {n} products on sale). When your store reaches one, we tell you there and then and Pro is there if you want it. Nothing you built is ever deleted.' },
  { q: 'Does Woriki hold my money?', a: 'Never. Card and transfer payments go into your own account at Bachs, our payment provider working with licensed banks, and you withdraw to your bank. Until your payment account is active, buyers send their order to your WhatsApp and pay you directly. Woriki only records the order, holds the pieces and tracks the delivery.' },
  { q: 'Is it hard to set up?', a: 'If you can post on WhatsApp, you can do it. Add a few products from your phone and share your link. Or leave your number below and we set it up with you.' },
  { q: 'Can my staff use it?', a: 'Yes, on Pro: you plus 2 staff, and you tick what each one may do, like recording stall sales (even without data) or handling orders. Only you see the money and the settings. Enterprise has as many staff as you need.' },
  { q: 'Who books the courier?', a: 'Your choice. Let Woriki book it the moment an order is paid, book it yourself with one tap, or send it your own way and type the waybill. Either way the buyer gets a tracking page.' },
  { q: 'Is a card needed?', a: 'No card to start, ever. If you choose Pro, you pay on the payment provider’s secure page by card or transfer, and it never renews by itself.' },
];


export default function StartStore() {
  const offer = useOffer();
  const { t, preview } = useSiteLang();
  const open = offer?.state === 'open' && offer.left > 0;
  // "Limited places" until only a few remain, then the real number (as placesLeft, translated).
  const left = offer ? (offer.left <= 5 ? t('Only {n} left', { n: offer.left }) : t('Limited places')) : '';
  const [ask, setAsk] = useState(false);
  const [faq, setFaq] = useState<number | null>(0);
  useEffect(() => { document.title = 'Stock, orders and delivery for wholesalers · Woriki'; }, []);

  // "Before you go": when the visitor is about to leave (lib/exitIntent, once per visit, shared with the rest of the site).
  useExitIntent(() => setAsk(true));
  useEffect(() => {
    if (!ask) return;
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') setAsk(false); };
    window.addEventListener('keydown', esc);
    return () => window.removeEventListener('keydown', esc);
  }, [ask]);

  const cta = (label = 'Start free') => (
    <Link to={START_URL} className="inline-flex items-center gap-3 bg-signal text-white px-8 py-4 text-lg font-bold uppercase hover:bg-black">{t(label)} <ArrowRight className="w-5 h-5" /></Link>
  );

  return (
    <div className="min-h-screen bg-concrete text-rebar flex flex-col">
      <div className="sticky top-0 z-40"><SiteLangNote /><OfferBar /></div>
      <header className="px-5 sm:px-10 py-4 flex items-center justify-between gap-4 border-b-2 border-black">
        <Link to="/" aria-label={t('Woriki home')}><LogoA className="w-[92px] text-[11px]" /></Link>
        <span className="flex items-center gap-4"><Link to="/login?next=/app" className="label text-[11px] underline underline-offset-4 hover:text-signal">{t('Already selling? Sign in')}</Link>{preview && <SiteLangPicker />}<ThemeToggle /></span>
      </header>

      <main className="flex-1">
        {/* The promise */}
        <section className="grid lg:grid-cols-[1.15fr_1fr] border-b-2 border-black">
          <div className="px-5 sm:px-10 py-10 lg:py-16 grid content-center gap-7 max-w-3xl min-w-0">
            <p className="label text-signal">{t('Stock · orders · delivery · for wholesalers')}</p>
            <h1 className="text-[13vw] sm:text-7xl lg:text-[5.6vw] font-extrabold uppercase tracking-tightest leading-[0.86] [text-wrap:balance]">
              {t('Stock. Orders. Delivery.')} <span className="text-signal">{t('One place.')}</span>
            </h1>
            <p className="text-lg leading-relaxed max-w-xl">{t('Free forever. Your money goes straight to you.')}</p>
            <div className="grid gap-2 justify-items-start">
              {cta()}
              <span className="font-tech text-[10px] uppercase opacity-60">{t('Free forever · no card · your email and a code')}</span>
            </div>
            <LivePulse />
          </div>
          <div className="group relative min-h-[360px] lg:min-h-[600px] overflow-hidden bg-rebar border-t-2 lg:border-t-0 lg:border-l-2 border-black" aria-hidden>
            <Photo name="hero-trader" full={1100} widths={[480, 800]} sizes="(min-width: 1024px) 43vw, 60vw" alt="" className="mono-img absolute inset-0 w-full h-full object-cover object-[50%_25%]" fetchPriority="high" />
            <div className="absolute left-5 right-5 sm:right-auto bottom-5 sm:w-80 bg-concrete border-beam shadow-[6px_6px_0_#000] grid">
              <p className="label text-[10px] px-4 pt-4">{t('Order {ref} · Balogun', { ref: 'WRK-48213' })}</p>
              <ol className="px-4 py-3 grid gap-1.5 font-tech text-[11px] uppercase">
                {[['10:42', 'Stock held · 24 pcs'], ['10:47', 'Paid · straight to your account'], ['13:05', 'Packed · courier booked by itself'], ['Next day', 'Delivered · buyer tracked it']].map(([at, s]) => (
                  <li key={at} className="flex gap-3"><span className="w-16 shrink-0 opacity-60">{t(at)}</span><span>{t(s)}</span></li>
                ))}
              </ol>
              <p className="bg-black text-white font-tech text-[10px] uppercase px-4 py-2">{t('Example order · nobody called to ask')}</p>
            </div>
          </div>
        </section>

        <Ticker />

        {/* The offer, while it is open */}
        {open && offer && (
          <section className="bg-black text-concrete border-b-2 border-black px-5 sm:px-10 py-10 grid lg:grid-cols-[1.2fr_1fr] gap-8 items-center">
            <div className="grid gap-3">
              <p className="label text-signal flex items-center gap-2"><Shape name="star" className="w-5 h-5" /> {t('Only {places} places · {left}', { places: offer.places, left })}</p>
              <h2 className="text-3xl lg:text-5xl font-extrabold uppercase tracking-tightest leading-[0.9]">{t('{p}% off Pro for your first {n} months.', { p: offer.percent, n: offer.payments })}</h2>
              <p className="opacity-80 max-w-xl">{t('Open your store while places last and, if you ever choose Pro, your first {n} monthly payments are half price. You never have to go Pro: Free runs your store and keeps running it.', { n: offer.payments })}</p>
            </div>
            <div className="grid gap-4 justify-items-start">
              <Clock until={offer.ends} size="lg" />
              {cta('Take a place, start free')}
              <p className="font-tech text-[10px] uppercase opacity-60">{t('A place is yours when your store opens to buyers · one per owner')}</p>
            </div>
          </section>
        )}

        <WorikiFilm className="border-b-2 border-black px-5 sm:px-10 py-12 lg:py-16" />

        <People />

        <section className="border-b-2 border-black px-5 sm:px-10 py-12 grid gap-8" aria-labelledby="start-film">
          <div className="grid gap-2">
            <p className="label text-signal">{t('See it work')}</p>
            <h2 id="start-film" className="text-3xl lg:text-5xl font-extrabold uppercase tracking-tightest leading-[0.9]">{t('One order, start to finish.')}</h2>
          </div>
          <HowItWorksFilm />
        </section>

        {/* The problems sellers told us about */}
        <section className="border-b-2 border-black" aria-labelledby="start-pains">
          <div className="px-5 sm:px-10 pt-12 pb-8 grid lg:grid-cols-[1fr_1.2fr] gap-4 items-end">
            <div>
              <p className="label text-signal mb-2">{t('What sellers told us')}</p>
              <h2 id="start-pains" className="text-3xl lg:text-5xl font-extrabold uppercase tracking-tightest leading-[0.9]">{t('Six headaches. Fixed.')}</h2>
            </div>
            <p className="opacity-80 max-w-xl">{t('Built around what wholesalers in Lagos markets said every other tool gets wrong.')}</p>
          </div>
          <ol className="grid sm:grid-cols-2 lg:grid-cols-3 gap-0.5 bg-black border-t-2 border-black">
            {pains.map((p, i) => (
              <li key={p.was} className="bg-concrete hover:bg-white p-6 lg:p-8 grid gap-3 content-start">
                <span className="flex items-center justify-between"><span className="font-extrabold text-4xl text-signal leading-none">{String(i + 1).padStart(2, '0')}</span><Shape name={p.shape} className="w-10 h-10 text-signal" /></span>
                <h3 className="text-lg font-extrabold uppercase tracking-tight"><s className="decoration-signal decoration-2">{t(p.was)}</s></h3>
                <p className="text-sm leading-relaxed opacity-85">{t(p.fix)}</p>
              </li>
            ))}
          </ol>
        </section>

        <AlertsSection compact />
        <AutomationSection compact />

        {/* What runs by itself */}
        <section className="grid lg:grid-cols-2 border-b-2 border-black" aria-labelledby="start-auto">
          <div className="px-5 sm:px-10 py-12 grid gap-4 content-center">
            <Shape name="spiral" className="w-14 h-14 text-signal" />
            <p className="label text-signal">{t('Automatic')}</p>
            <h2 id="start-auto" className="text-3xl lg:text-5xl font-extrabold uppercase tracking-tightest leading-[0.9]">{t('It runs by itself.')}</h2>
            <p className="opacity-80 max-w-md">{t('You sell. Woriki does the counting, holding, booking and telling.')}</p>
          </div>
          <ul className="bg-white border-t-2 lg:border-t-0 lg:border-l-2 border-black px-5 sm:px-10 py-10 grid gap-4">
            {automatic.map((a) => <li key={a} className="flex gap-3"><Check className="w-5 h-5 text-signal shrink-0 mt-0.5" aria-hidden /><span className="font-medium">{t(a)}</span></li>)}
          </ul>
        </section>

        {/* Where the money goes */}
        <section className="border-b-2 border-black bg-signal text-white" aria-labelledby="start-money">
          <div className="px-5 sm:px-10 pt-12 pb-8">
            <p className="label mb-2 opacity-90">{t('Your money')}</p>
            <h2 id="start-money" className="text-3xl lg:text-5xl font-extrabold uppercase tracking-tightest leading-[0.9]">{t('Never passes through Woriki.')}</h2>
          </div>
          <ol className="grid md:grid-cols-3 gap-0.5 bg-black border-t-2 border-black">
            {[
              ['Card or transfer', 'Buyers pay into your own account at Bachs, our payment provider working with licensed banks. You withdraw to your bank.'],
              ['WhatsApp orders', 'Not set up for online payment yet? Buyers send the order to your WhatsApp and pay you directly. Woriki still records it, holds the pieces and tracks it.'],
              ['How Woriki earns', 'From Pro, which is optional. Woriki takes no cut of your sales and never sits on your money.'],
            ].map(([h, b]) => (
              <li key={h} className="bg-concrete text-rebar p-6 lg:p-8 grid gap-2 content-start">
                <h3 className="font-extrabold uppercase">{t(h)}</h3>
                <p className="text-sm leading-relaxed opacity-85">{t(b)}</p>
              </li>
            ))}
          </ol>
        </section>

        <Reviews />

        {/* Safe: the rules, printed */}
        <section className="border-b-2 border-black grid lg:grid-cols-[1.1fr_1fr] gap-10 px-5 sm:px-10 py-12 items-center" aria-labelledby="start-safe">
          <div className="grid gap-4">
            <p className="label text-signal">{t('Safe by design')}</p>
            <h2 id="start-safe" className="text-3xl lg:text-5xl font-extrabold uppercase tracking-tightest leading-[0.9]">{t('Printed, not promised.')}</h2>
            <p className="opacity-80 max-w-md">{t('Card details never reach Woriki. Payments count only when the payment provider confirms them. No passwords to steal. Every store walled off. And Woriki holds none of your money.')}</p>
            <Link to="/security" className="justify-self-start inline-flex items-center gap-2 label border-b-2 border-black pb-1 hover:text-signal hover:border-signal">{t('How we keep you safe')} <ArrowRight className="w-4 h-4" /></Link>
          </div>
          <WorikiReceipt className="justify-self-center" />
        </section>

        {/* Free vs Pro */}
        <section className="grid md:grid-cols-2 gap-0.5 bg-black border-b-2 border-black" aria-label={t('Free and Pro')}>
          <div className="bg-concrete p-6 sm:p-10 grid gap-3 content-start">
            <p className="label text-signal">{t('Free · forever')}</p>
            <p className="text-5xl font-extrabold tracking-tightest">₦0</p>
            <p className="opacity-80">{t('Everything to start and make sales: your store, one stock count, wholesale prices, checkout, couriers and tracking. Unlimited orders.')}</p>
            <Link to="/pricing" className="justify-self-start label text-[11px] border-b-2 border-black pb-1 hover:text-signal hover:border-signal">{t('See exactly what Free includes')}</Link>
          </div>
          <div className="bg-black text-white p-6 sm:p-10 grid gap-3 content-start">
            <p className="label text-signal">{t('Pro · when you grow')}</p>
            <p className="text-5xl font-extrabold tracking-tightest">₦15,000<span className="text-base opacity-70">{t(' / month')}</span></p>
            <p className="opacity-80">{t('For bigger catalogues and a team: no product limit, staff accounts, your own web address, an Instagram and Facebook shop, bulk tools. Try it free for 30 days.')}</p>
          </div>
        </section>

        <CompareTable />

        {/* Questions */}
        <section className="border-b-2 border-black px-5 sm:px-10 py-12 grid lg:grid-cols-[1fr_1.4fr] gap-8" aria-labelledby="start-faq">
          <div className="grid gap-3 content-start">
            <p className="label text-signal">{t('Questions')}</p>
            <h2 id="start-faq" className="text-3xl lg:text-5xl font-extrabold uppercase tracking-tightest leading-[0.9]">{t('Straight answers.')}</h2>
            <Link to="/faq" className="justify-self-start label text-[11px] inline-flex items-center gap-2 border-b-2 border-black pb-1 hover:text-signal hover:border-signal">{t('Every question')} <ArrowRight className="w-4 h-4" /></Link>
          </div>
          <ul className="border-2 border-black divide-y-2 divide-black bg-white">
            {questions.map((x, i) => (
              <li key={x.q}>
                <button onClick={() => setFaq(faq === i ? null : i)} aria-expanded={faq === i} className="w-full flex items-center justify-between gap-4 text-left px-5 py-4 font-bold uppercase text-sm">
                  {t(x.q)} <ChevronDown className={`w-4 h-4 shrink-0 transition-transform ${faq === i ? 'rotate-180' : ''}`} />
                </button>
                {faq === i && <p className="px-5 pb-5 text-sm leading-relaxed opacity-85">{t(x.a, { n: FREE_LIMITS.products })}</p>}
              </li>
            ))}
          </ul>
        </section>

        {/* Last call */}
        <section className="grid lg:grid-cols-[1.1fr_1fr] border-b-2 border-black" aria-labelledby="start-last">
          <div className="px-5 sm:px-10 py-12 grid gap-5 content-center">
            <h2 id="start-last" className="text-4xl lg:text-6xl font-extrabold uppercase tracking-tightest leading-[0.88]">{t('Open before the next market day.')}</h2>
            <p className="opacity-80 max-w-lg">{t('Free forever, no card, live in minutes. Your money goes straight to you.')}</p>
            <div className="flex flex-wrap items-center gap-4">{cta()}{open && offer && <span className="font-tech text-[11px] uppercase">{t('Offer: {left}', { left })}</span>}</div>
          </div>
          <div className="bg-black text-concrete px-5 sm:px-10 py-10 grid gap-4 content-start" id="signup">
            <p className="label text-signal">{t('We set it up with you')}</p>
            <h2 className="text-2xl lg:text-3xl font-extrabold uppercase tracking-tight leading-[0.95]">{t('Rather we help you set it up?')}</h2>
            <p className="opacity-80 max-w-lg">{t('Leave your WhatsApp number and what you sell. We call you, set up your store together, then you confirm your email and it is open.')}</p>
            <StoreSignup />
            <p className="font-tech text-[10px] uppercase opacity-60">{t('By continuing you agree to these:')} <Link to="/terms" className="underline">{t('Terms')}</Link> · <Link to="/privacy" className="underline">{t('Privacy policy')}</Link></p>
          </div>
        </section>
      </main>

      {/* Phones: the links as a tidy grid (home on its own row, then two by two), the company line under them. */}
      <footer className="grid font-tech text-[10px] uppercase sm:flex sm:flex-wrap sm:items-center sm:justify-between sm:gap-4 sm:px-10 sm:py-6">
        <nav aria-label={t('More')} className="grid grid-cols-2 gap-0.5 bg-ink border-y-2 border-ink sm:order-2 sm:flex sm:flex-wrap sm:gap-4 sm:bg-transparent sm:border-0">
          <Link to="/" className="col-span-2 bg-concrete py-3.5 text-center hover:text-signal sm:bg-transparent sm:p-0">{t('Woriki home')}</Link>
          {([['/docs', 'Guides'], ['/faq', 'FAQ'], ['/contact', 'Contact'], ['/terms', 'Terms'], ['/privacy', 'Privacy']] as const).map(([to, label], i, all) => (
            <Link key={to} to={to} className={`bg-concrete py-3.5 text-center hover:text-signal sm:bg-transparent sm:p-0 ${i === all.length - 1 && all.length % 2 ? 'col-span-2' : ''}`}>{t(label)}</Link>
          ))}
        </nav>
        <p className="px-5 py-5 text-center leading-relaxed opacity-70 sm:order-1 sm:p-0 sm:text-left">
          <span className="block sm:inline">Woriki · {COMPANY.operator}</span><span className="hidden sm:inline"> · </span>
          <span className="block sm:inline">{COMPANY.rc} · {t('Lagos, Nigeria')}</span>
        </p>
      </footer>

      {/* Before you go */}
      {ask && (
        <div className="fixed inset-0 z-[70] bg-black/70 grid place-items-center p-4" onClick={() => setAsk(false)}>
          <div role="dialog" aria-modal="true" aria-labelledby="pop-title" onClick={(e) => e.stopPropagation()}
            className="w-full max-w-2xl max-h-[92vh] overflow-y-auto grid md:grid-cols-[1fr_1.2fr] border-2 border-black shadow-[8px_8px_0_#000]">
            <div className="bg-signal text-white p-6 grid gap-3 content-start">
              <p className="label text-[10px]">{t('Before you go')}</p>
              <p className="text-3xl font-extrabold uppercase tracking-tightest leading-[0.9]">{t('We set up your store for you.')}</p>
              <ul className="grid gap-2 text-sm">
                {['Free forever, no card', 'We add your first products with you', 'Your money goes straight to you'].map((x) => <li key={x} className="flex gap-2"><Check className="w-4 h-4 shrink-0 mt-0.5" />{t(x)}</li>)}
              </ul>
              {open && offer && <p className="font-tech text-[10px] uppercase border-t-2 border-white/40 pt-3">{t('{p}% off Pro · {left}', { p: offer.percent, left })}</p>}
            </div>
            <div className="bg-black text-concrete p-6 grid gap-4 content-start relative">
              <button onClick={() => setAsk(false)} aria-label={t('Close')} className="absolute top-3 right-3 p-1 opacity-70 hover:opacity-100"><X className="w-5 h-5" /></button>
              <h2 id="pop-title" className="text-xl font-extrabold uppercase tracking-tight pr-8">{t('Where should we call you?')}</h2>
              <StoreSignup />
              <button onClick={() => setAsk(false)} className="justify-self-start font-tech text-[10px] uppercase underline opacity-70">{t('No thanks, keep reading')}</button>
              <Link to="/contact" onClick={() => setAsk(false)} className="justify-self-start font-tech text-[10px] uppercase flex items-center gap-2 opacity-70 hover:opacity-100"><MessageCircle className="w-3.5 h-3.5" /> {t('Or ask us a question')}</Link>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
