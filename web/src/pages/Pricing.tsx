import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Check } from 'lucide-react';
import PageShell from '../components/PageShell';
import { COMPANY } from '../lib/company';
import { ENTERPRISE_FEATURES, FREE_FEATURES, FREE_LIMITS, PRO_FEATURES, PRO_LIMITS } from '../lib/plan';
import { Clock, useOffer } from '../components/OfferBar';
import CompareTable from '../components/CompareTable';
import Shape from '../components/Shape';
import { useSiteLang } from '../lib/siteLang';

// Every line here comes from lib/plan.ts, the same list the dashboard locks
// use, so what is sold is exactly what opens.
// "Talk to us" on Enterprise: an email to the Woriki team with the questions that size a quote.
const ENTERPRISE_MAIL = `mailto:${COMPANY.emails.support}?subject=${encodeURIComponent('Enterprise enquiry')}&body=${encodeURIComponent('Business name: \nYour name and phone: \nCity and market: \nShops, warehouses or brands: \nStaff who will use Woriki: \nWhat you need: \n')}`;

export default function Pricing() {
  const [yearly, setYearly] = useState(true);
  const offer = useOffer();
  const { t } = useSiteLang();
  const open = offer?.state === 'open' && offer.left > 0;
  const li = (text: string, k?: string) => <li key={k ?? text} className="flex gap-2"><Check className="w-4 h-4 shrink-0 mt-0.5 text-signal" />{t(text)}</li>;
  return (
    <PageShell title="Free to start. Fair to grow." kicker="Pricing">
      <div className="grid gap-12">
        <p className="text-lg leading-relaxed max-w-[62ch] opacity-90">
          {t('Free is free forever and has everything to start and make sales. You never have to go Pro: Pro is for bigger catalogues and a team. Woriki never holds your money and takes no cut of your sales; the payment provider charges its normal fee per payment.')}
        </p>

        {open && offer && (
          <div className="border-beam bg-signal text-white p-5 grid sm:grid-cols-[1fr_auto] gap-4 items-center">
            <div>
              <p className="font-extrabold uppercase text-xl tracking-tight">{t('Only {places} places · {p}% off Pro for your first {n} months', { places: offer.places, p: offer.percent, n: offer.payments })}</p>
              <p className="text-sm opacity-90">{t('{left}. A place is yours when your store opens to buyers (one per owner); the half price applies to your first {n} monthly Pro payments, if you choose Pro.', { left: offer.left <= 5 ? t('Only {n} left', { n: offer.left }) : t('Limited places'), n: offer.payments })}</p>
            </div>
            <Clock until={offer.ends} />
          </div>
        )}

        <div className="justify-self-start flex border-beam" role="radiogroup" aria-label={t('Billing')}>
          <button role="radio" aria-checked={!yearly} onClick={() => setYearly(false)} className={`px-6 py-3 label ${!yearly ? 'bg-ink text-concrete' : 'hover:bg-paper'}`}>{t('Monthly')}</button>
          <button role="radio" aria-checked={yearly} onClick={() => setYearly(true)} className={`px-6 py-3 label border-l-2 border-ink flex items-center gap-2 ${yearly ? 'bg-ink text-concrete' : 'hover:bg-paper'}`}>{t('Yearly')} <span className="bg-signal text-white px-1.5 py-0.5 text-[9px]">{t('Save 20%')}</span></button>
        </div>

        <div className="grid md:grid-cols-2 xl:grid-cols-3 gap-0.5 bg-ink border-beam">
          <section className="bg-concrete p-6 lg:p-8 grid gap-5 content-start">
            <div>
              <p className="label text-signal mb-2 flex items-center gap-2"><Shape name="asterisk" className="w-5 h-5" /> {t('Free')}</p>
              <p className="text-5xl font-extrabold tracking-tightest">₦0</p>
              <p className="font-tech text-[10px] uppercase opacity-60 mt-1">{t('Free forever · everything to start and sell')}</p>
            </div>
            <ul className="grid gap-2 text-sm">
              {li(t('Up to {n} products on sale, unlimited orders', { n: FREE_LIMITS.products }))}
              {li(t('{b} bundle, {f} featured product, WhatsApp + {s} social account', { b: FREE_LIMITS.bundles, f: FREE_LIMITS.featured, s: FREE_LIMITS.socials }))}
              {li(t('You and {n} shop location', { n: FREE_LIMITS.locations }))}
              {li(t('Message buyers: {n} new conversations a month, replies always free', { n: FREE_LIMITS.conversations }))}
              {li('Delivery tracked by courier name and waybill you type')}
              {li('"Store built with Woriki" line on your store')}
            </ul>
            <Link to="/login?next=/app" className="justify-self-start bg-signal text-white px-6 py-3.5 font-bold uppercase hover:bg-ink">{t('Open your store')}</Link>
          </section>

          <section className="relative bg-ink text-concrete p-6 lg:p-8 grid gap-5 content-start">
            <span className="absolute top-0 right-0 bg-signal text-white font-tech text-[10px] uppercase tracking-widest px-3 py-1.5">{t('Best for wholesalers')}</span>
            <div>
              <p className="label text-signal mb-2">{t('Pro')}</p>
              <p className="flex items-baseline gap-3 flex-wrap">
                {yearly && <s className="text-2xl font-bold opacity-50">₦15,000</s>}
                <span className="text-5xl font-extrabold tracking-tightest">{yearly ? '₦12,000' : '₦15,000'}</span>
                <span className="text-base font-bold opacity-70">{t('/ month')}</span>
              </p>
              <p className="font-tech text-[10px] uppercase opacity-80 mt-1">{t(yearly ? 'Billed ₦144,000 once a year · you save ₦36,000' : 'Paid month by month · no contract')}</p>
            </div>
            <ul className="grid gap-2 text-sm">
              {li('Everything in Free')}
              {li('Unlimited products and orders')}
              {li('No product limit, unlimited bundles, every social account')}
              {li('Message as many buyers as you like')}
              {li(t('Up to {f} featured products, and you plus {s} staff with the permissions you choose', { f: PRO_LIMITS.featured, s: PRO_LIMITS.staff }))}
              {Object.entries(PRO_FEATURES).map(([k, t]) => li(t, k))}
            </ul>
            <Link to={`/login?next=${encodeURIComponent('/app/grow#upgrade')}`} className="justify-self-start bg-signal text-white px-6 py-3.5 font-bold uppercase hover:bg-concrete hover:text-ink">{t('Try Pro free for 30 days')}</Link>
            <p className="font-tech text-[10px] uppercase opacity-70 -mt-2">{t('No card needed. It goes back to Free by itself after 30 days.')}</p>
            <p className="text-xs opacity-70">{t('Pay by card or bank transfer. Pro switches on as soon as the payment lands and never renews by itself.')}</p>
          </section>

          <section className="bg-concrete p-6 lg:p-8 grid gap-5 content-start">
            <div>
              <p className="label text-signal mb-2">{t('Enterprise')}</p>
              <p className="text-3xl font-extrabold tracking-tight">{t("Let's talk")}</p>
              <p className="font-tech text-[10px] uppercase opacity-60 mt-1">{t('Big wholesalers, many shops, many brands')}</p>
            </div>
            <ul className="grid gap-2 text-sm">{ENTERPRISE_FEATURES.map((t) => li(t))}</ul>
            {/* No account needed: a big wholesaler can ask straight away. The email comes filled in. */}
            <div className="grid gap-2 justify-items-start">
              <a href={ENTERPRISE_MAIL} className="border-beam px-6 py-3 label hover:bg-ink hover:text-concrete">{t('Talk to us')}</a>
              <p className="font-tech text-[10px] uppercase opacity-60">{t('Or write to {email}. We reply within one working day.', { email: COMPANY.emails.support })}</p>
            </div>
          </section>
        </div>

        <div className="border-2 border-black bg-concrete -mx-4 sm:mx-0"><CompareTable /></div>

        <section className="grid gap-4">
          <h2 className="text-2xl font-extrabold uppercase tracking-tight">{t('Free includes')}</h2>
          <ul className="grid sm:grid-cols-2 gap-x-8 gap-y-2">{FREE_FEATURES.map((t) => li(t))}</ul>
          <Link to="/features" className="justify-self-start label text-[11px] border-b-2 border-ink pb-1 hover:text-signal hover:border-signal">{t('See every feature, A to Z')}</Link>
          <p className="text-sm opacity-70">{t('Free’s limits are all listed here. When your store reaches one, the dashboard tells you there and then; nothing you built is ever deleted. We tell every merchant at least 30 days before any Free limit changes.')}</p>
        </section>
      </div>
    </PageShell>
  );
}
