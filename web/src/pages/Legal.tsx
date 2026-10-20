import { Link } from 'react-router-dom';
import PageShell from '../components/PageShell';
import { COMPANY } from '../lib/company';
import { EmailLink } from '../components/SiteFooter';

// Plain-language legal pages. They describe what Woriki does today; update
// them whenever a feature changes what is collected or who processes it.
// Have them reviewed by a Nigerian lawyer before the paid launch.

type Section = { h: string; p: (string | JSX.Element)[] };

const operatorLine = `${COMPANY.operator} (${COMPANY.rc}), a company registered in ${COMPANY.country}`;

const terms: Section[] = [
  { h: 'Who we are', p: [`Woriki is a service operated by ${operatorLine} ("we", "us"). These terms apply to anyone who uses woriki.pages.dev or any Woriki store page.`] },
  { h: 'What Woriki does', p: ['Woriki gives merchants an online store, stock management and order tracking. When you buy from a store on Woriki, you are buying from that merchant. The merchant is responsible for the goods, their description, delivery and after-sales service. We provide the technology that takes the order and the payment.'] },
  { h: 'Prices and stock', p: ['Prices are set by each merchant and shown in naira. Retail and wholesale prices can differ; the price you pay is calculated when you check out and shown before you pay. When you check out, the pieces in your cart are held for you for a limited time (15 minutes unless the merchant sets another time). If you do not pay within that time the hold ends and the pieces may be sold to someone else.'] },
  { h: 'Payments', p: ['Payments are processed by our payment provider, Bachs. You pay on their secure page and we do not see or store your card details. An order is confirmed only when the payment provider confirms the payment to us. If a payment arrives after the hold has ended and the stock is no longer available, or the amount paid is not the amount due, the order is marked for refund and the money is returned through the payment provider.'] },
  { h: 'Refunds and returns', p: ['Refunds for payments that could not be matched to an order are handled by us through the payment provider. Returns and refunds for goods you received are handled by the merchant under their own policy and Nigerian consumer law, including the Federal Competition and Consumer Protection Act 2018.'] },
  { h: 'Merchants', p: ['Merchants must describe goods honestly, keep their stock counts accurate, and only sell goods they are allowed to sell. We may suspend a store that sells prohibited, counterfeit or dangerous goods, or that does not deliver what it was paid for. Separate merchant terms will apply when stores are opened to the public.'] },
  { h: 'Acceptable use', p: ['Do not use Woriki to break the law, to place orders you do not intend to pay for, to hold stock repeatedly to stop others buying, to impersonate anyone, or to interfere with the service. We may limit or block accounts or devices that do.'] },
  { h: 'Liability', p: ['We work to keep Woriki available and accurate but cannot promise it will always be uninterrupted or error-free. To the extent the law allows, we are not liable for indirect or consequential loss, and our total liability to you is limited to the fees you paid us in the three months before the claim. Nothing in these terms limits liability that cannot be limited under Nigerian law.'] },
  { h: 'Changes', p: ['We may update these terms. The date at the top shows the latest version. If a change materially affects you, we will tell you on the site before it applies.'] },
  { h: 'Law and disputes', p: ['These terms are governed by the laws of the Federal Republic of Nigeria. We will try to settle any dispute with you informally first: email us. If that fails, the courts of Lagos State have jurisdiction.'] },
];

const privacy: Section[] = [
  { h: 'Who is responsible', p: [`${operatorLine} is the data controller for personal data collected on Woriki, under the Nigeria Data Protection Act 2023 (NDPA). Contact us about your data by email (the link is at the bottom of this page).`] },
  { h: 'What we collect', p: [
    'When you ask for early access: your business name, phone number, the market you trade in and what you sell.',
    'When you check out: your name and phone number, the items and quantities you order, and the order\'s status and delivery steps. The payment provider collects your payment details and may collect your email address; they share with us the outcome of the payment, the amount, and limited payment details such as the payment method.',
    'Automatically: your device stores your cart for the store you are viewing (see Cookies). Our hosting and database providers keep short-lived technical logs, such as IP addresses, to run and protect the service.',
  ] },
  { h: 'Why we use it', p: [
    'To take and fill orders, hold stock for you and show you your tracking page (performance of a contract).',
    'To contact merchants who asked for early access (your request, and our legitimate interest in setting up their store).',
    'To prevent fraud and abuse, such as repeated holds, and to keep records the law requires (legal obligation and legitimate interest).',
    'We do not sell personal data, and we do not use it for advertising.',
  ] },
  { h: 'Who we share it with', p: [
    'The merchant you buy from, who needs your name, phone and order to deliver it.',
    'Service providers who process data for us: Supabase (database, hosted in the European Union), Cloudflare (website hosting and delivery), Bachs (payments) and Google Fonts (typefaces; your browser requests them from Google).',
    'Authorities, when the law requires it.',
  ] },
  { h: 'Transfers outside Nigeria', p: ['Some of these providers store or process data outside Nigeria, including in the European Union. We use providers that apply safeguards recognised under the NDPA, such as data processing agreements and standard contractual clauses.'] },
  { h: 'How long we keep it', p: ['Order and payment records are kept for six years for tax and accounting purposes. Early-access requests are kept until your store is set up or for 12 months, whichever is first, unless you ask us to delete them sooner. Unpaid, expired orders are kept for 12 months to resolve late payments.'] },
  { h: 'Your rights', p: ['You can ask to see the personal data we hold about you, correct it, delete it, restrict or object to how we use it, or receive a copy in a portable format. Email us and we will respond within the time the NDPA allows. If you are not satisfied, you can complain to the Nigeria Data Protection Commission (ndpc.gov.ng).'] },
  { h: 'Security', p: ['Data is encrypted in transit. Access to the database is restricted by role, and buyers and visitors can only reach the data their own actions need. No system is perfectly secure; if a breach affects you, we will tell you and the regulator as the law requires.'] },
  { h: 'Children', p: ['Woriki is not meant for children under 18, and we do not knowingly collect their data.'] },
];

const cookies: Section[] = [
  { h: 'The short version', p: ['Woriki does not use advertising or analytics cookies. We only store what the site needs to work, so there is nothing to accept or reject.'] },
  { h: 'What is stored on your device', p: [
    'Your cart for each store you visit (in your browser\'s local storage, named woriki-cart-…). It stays until you check out or clear your browser data.',
    'When merchant sign-in is available, a session token that keeps you signed in. It is removed when you sign out.',
  ] },
  { h: 'Third parties', p: ['Typefaces load from Google Fonts, which receives your IP address to deliver them. The payment page is run by Bachs on its own site and has its own cookie policy.'] },
  { h: 'Changes', p: ['If we ever add analytics or other optional cookies, we will ask for your consent first and update this page.'] },
];

const pages = {
  terms: { title: 'Terms of use', sections: terms },
  privacy: { title: 'Privacy policy', sections: privacy },
  cookies: { title: 'Cookie policy', sections: cookies },
} as const;

export default function Legal({ page }: { page: keyof typeof pages }) {
  const { title, sections } = pages[page];
  return (
    <PageShell title={title} kicker={`Legal · last updated ${COMPANY.legalUpdated}`}>
      <div className="grid lg:grid-cols-[220px_1fr] gap-10 max-w-6xl">
        <nav aria-label="Legal pages" className="lg:sticky lg:top-6 self-start flex lg:flex-col gap-2 label text-[10px]">
          {(Object.keys(pages) as (keyof typeof pages)[]).map((k) => (
            <Link key={k} to={`/${k}`} className={`border-2 px-3 py-2 ${k === page ? 'bg-black text-white border-black' : 'border-black hover:bg-white'}`}>
              {pages[k].title}
            </Link>
          ))}
        </nav>
        <article className="max-w-[68ch]">
          <ol className="grid gap-10">
            {sections.map((s, i) => (
              <li key={s.h}>
                <h2 className="flex gap-3 items-baseline font-bold uppercase text-lg mb-3">
                  <span className="font-tech text-xs text-signal">{String(i + 1).padStart(2, '0')}</span>{s.h}
                </h2>
                <div className="grid gap-3 leading-relaxed opacity-90">
                  {s.p.map((para, j) => <p key={j}>{para}</p>)}
                </div>
              </li>
            ))}
          </ol>
          <div className="mt-14 border-beam bg-white p-5 font-tech text-xs uppercase leading-relaxed">
            Operated by <b>{COMPANY.operator}</b> · {COMPANY.rc} · {COMPANY.country}<br />
            Contact: <EmailLink className="underline hover:text-signal">email us</EmailLink>
          </div>
        </article>
      </div>
    </PageShell>
  );
}
