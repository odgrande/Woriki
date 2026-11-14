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
  { h: 'Who we are', p: [`Woriki is a service operated by ${operatorLine} ("we", "us"). These terms apply to anyone who uses woriki.app or any Woriki store page.`] },
  { h: 'What Woriki does', p: ['Woriki gives merchants an online store, stock management and order tracking. When you buy from a store on Woriki, you are buying from that merchant. The merchant is responsible for the goods, their description, delivery and after-sales service. We provide the technology that takes the order and the payment.'] },
  { h: 'Prices and stock', p: ['Prices are set by each merchant and shown in naira. Retail and wholesale prices can differ; the price you pay is calculated when you check out and shown before you pay. When you check out, the pieces in your cart are held for you for a limited time (15 minutes unless the merchant sets another time). If you do not pay within that time the hold ends and the pieces may be sold to someone else.'] },
  { h: 'Payments', p: ['Payments are processed by our payment provider, Bachs. You pay on their secure page and we do not see or store your card details. An order is confirmed only when the payment provider confirms the payment to us. If a payment arrives after the hold has ended and the stock is no longer available, or the amount paid is not the amount due, the order is marked for refund and the money is returned through the payment provider.'] },
  { h: 'Refunds and returns', p: ['Refunds for payments that could not be matched to an order are handled by us through the payment provider (questions: refunds@woriki.app). Returns and refunds for goods you received are handled by the merchant under their own policy and Nigerian consumer law, including the Federal Competition and Consumer Protection Act 2018. The full rules are in our Refunds & returns policy.'] },
  { h: 'How stores get paid', p: [
    'Buyers pay a store through Bachs, our payment provider working with licensed banks, into the store’s own Bachs account (set up from Verify & get paid). Woriki never receives or holds a store’s money. The payment provider takes its processing fee there (for example 1.5% on bank transfers, capped at ₦2,000, or 2% on Nigerian cards). Where Woriki charges a fee on a sale, the payment provider takes it off at the moment of payment and sends it to Woriki; Woriki charges no fee on sales today, and will tell every store at least 30 days before that changes. With Woriki Delivery, the courier price the buyer chose is taken off the same way and Woriki pays the courier with it.',
    'A store whose own payment account is not active yet cannot take card or transfer payments on Woriki. Its checkout sends the buyer’s order to the store on WhatsApp, and the buyer pays the store directly as they agree. That payment is between the buyer and the store: Woriki is not part of it and cannot hold, refund or recover it.',
    'An order’s money is ready to withdraw from the store’s own account 2 days after it is delivered, so a buyer has time to tell us an order never came. Money for refunded orders is returned to the buyer and never counts. The owner withdraws from the dashboard, at least ₦1,000 at a time. The payment provider sends it, and we email the owner when it goes.',
    'To protect sellers and buyers from fraud, withdrawals go only to a Nigerian bank account in the store’s name, in the business name registered with the Corporate Affairs Commission (CAC), or the owner’s own personal account in the name the payment provider verified against their ID and BVN; never to anyone else’s account. The account name is the one the bank gives us, not one typed in. Where the name could be a person’s, we ask for the CAC registration number and check it. Woriki approves every new or changed bank account before money goes to it; withdrawals to it open 48 hours after it is added; every owner of the store is emailed; and an account cannot be used by stores with different owners. Saving bank details and every withdrawal need a one-time code sent to the owner’s email. Woriki will never ask for that code. The payment provider’s transfer fee (₦50 a withdrawal) comes off its balance.',
    'We may hold a withdrawal, or decline it with the reason, while a fraud report about the store is being reviewed, while the store is suspended, if the bank account changed after the withdrawal was asked for, or if the law requires it. A store cannot be deleted while money is waiting in its account.',
  ] },
  { h: 'Messages between stores and buyers', p: [
    'A store can write to someone who ordered from it, about their orders, at the email they paid with; the buyer reads and answers in My orders and gets an email. Stores must not use messages for adverts the buyer did not ask for, must not ask a buyer to pay outside the Woriki checkout (unless the store takes its orders on WhatsApp, see How stores get paid), and must not share a buyer’s details. We limit how many messages can be sent.',
    'Buyers: where a store has card or transfer checkout, pay only there. Money sent to a bank account given in a message is outside Woriki and we cannot get it back. If a store asks for that, or anything else is wrong, report the conversation: we receive its last messages, the store is not told who reported it, and we may suspend the store.',
  ] },
  { h: 'Deleting a store', p: ['A store owner can delete their store from Settings at any time once paid orders are delivered or refunded and any money waiting in its account has been withdrawn. The store closes to buyers at once, and the owner has 30 days to restore it. After that we erase the store: its name, link, products, photos, team and its buyers\' personal details. We keep the order and payment amounts and dates, without anyone\'s details, for as long as tax and accounting law requires. We may also close a store, or an account, that breaks these terms, with the same 30 days unless the law or the owner asks for sooner.'] },
  { h: 'Selling on Woriki', p: [
    'Anyone 18 or over can open a store. Before a store opens to buyers, Woriki checks it: at least 3 products, a WhatsApp number and the town it sends from, and that it looks like a real business. We may decline a store and tell the owner why; they can fix it and ask again. The owner can close the store to buyers at any time with the Live switch.',
    'Sellers must describe goods honestly, show real prices, keep stock counts right, deliver what was paid for, and follow Nigerian consumer law. Do not sell: counterfeit or fake-brand goods; stolen goods; weapons, ammunition or explosives; drugs, or medicines that need a prescription or are not registered with NAFDAC; alcohol or tobacco to anyone under 18; wildlife or animal parts; adult content; or anything else the law forbids. We may hide products, suspend or close a store, and hold its money while we look into it, when these rules are broken or a buyer reports fraud.',
    'Staff: on Pro, an owner can add up to 2 staff to their store, and on Enterprise as many as agreed. The owner chooses what each staff member may do (stock, orders, products, buyers, invoices) and can change it at any time; staff can act only while the store is on Pro or Enterprise. Only owners can see the balance, change the bank account, withdraw, manage the team, pay for Pro or delete the store. Owners are responsible for what their staff do.',
    'A store can flag a buyer it believes acted fraudulently (fake payment proof, a reversed payment, a fake order). Flags go to Woriki only, with the order and the store’s account of what happened; we look into them and may limit a buyer, but a flag alone never publishes anything about anyone.',
    'To help a seller, or to look into a report, the Woriki team can open a store’s dashboard. Every such visit and every change we make is recorded in our audit log.',
  ] },
  { h: 'Woriki Affiliate', p: [
    'Anyone 18 or over may apply. Woriki decides who joins and may decline without giving a reason. An approved affiliate gets their own link. A store that opens within 30 days of its owner visiting through that link is credited to the affiliate, once; a store cannot be moved to another affiliate, and nobody is credited for a store they own or help run.',
    'For each credited store’s first 12 months, the affiliate earns 20% of every Pro payment that store makes, as received by Woriki (not of the store’s sales). Woriki pays what is owed by bank transfer to an account in the affiliate’s own name, each month once at least ₦10,000 is owed, and records the transfer reference. Amounts for payments that are refunded or reversed come off what is owed. Affiliates are responsible for their own taxes.',
    'Affiliates must describe Woriki honestly (it never holds a seller’s money; Free is free; Pro is optional), must not send spam, must not pretend to be Woriki or work for Woriki, and must not offer money or gifts for sign-ups. Woriki may pause or end an affiliate who breaks these rules and hold what is owed while it looks into it. These terms may change with 30 days’ notice by email.',
  ] },
  { h: 'Plans: Free and Pro', p: [
    'Free is free: a store with limits shown on the Pricing page (for example 20 new conversations with buyers a month; products are never limited). Orders are never limited.',
    'Pro costs the price on the Pricing page, paid for a month or a year at a time through our payment provider. It does not renew by itself: we email before it ends, and paying early adds to the end date. Pro payments are not refunded once the period has started, except where the law requires.',
    'Try Pro free for 30 days: no card is needed and the store goes back to Free by itself. Each store can try it once.',
    'When Pro ends, nothing is deleted: anything Free does not include (products over the limit, extra bundles, featured spots, staff) is switched off and stays saved, ready if the store goes Pro again.',
    'Invites and coupons: a business that opens its store from another store’s invite link gets 20% off its first Pro payment, and the store that invited it gets a free month of Pro once that payment is made. Rewards come only from real payments. Coupons a store creates are discounts that store gives its own buyers.',
  ] },
  { h: 'Your content', p: ['Sellers keep the rights to the photos, words and logos they upload, and give Woriki permission to show them on their store, on Woriki Market, in the links and product feeds the store switches on (such as its Instagram and Facebook shop) and in Woriki’s own promotion of that store. Upload only what you own or may use. We remove content when its owner shows us it was used without permission.'] },
  { h: 'Emails from Woriki', p: ['We send the emails Woriki needs to work: sign-in codes, order and payment updates, delivery steps, messages, payout codes and notices about your store or account. We only send news and offers to people who said yes to them, and every such email lets you stop them in one tap.'] },
  { h: 'Woriki Market, adverts and the Throne', p: [
    'A verified store has passed three checks: its owner’s identity (a government ID and a selfie, checked by our payment provider, and the BVN when it asks), a business bank account in the store’s name or its CAC business name that the bank named and Woriki approved, and payments switched on; or Woriki checked the owner’s ID or CAC papers itself. The badge says who runs the store, not that every order will go well: report a store that does not deliver and we act on it.',
    'Woriki Market lists stores that Woriki has reviewed and approved, and verified stores. The Verified badge shows only on verified stores. The "Top" lists are ranked by real paid orders and deliveries and cannot be bought.',
    'Paid placements are adverts and are always labelled: "Featured" spots, bought by the week at the price shown in the dashboard (it starts when the payment lands and is not refundable once started; we limit how many stores are featured at once), and the Throne, one "Sponsored" crown spot per market each week. Stores bid for the Throne during the week; bidding closes on Sunday at 8pm Lagos time and the highest bid from a store that still qualifies wins. A store qualifies if it is verified, open, has at least 5 delivered orders and has not worn the crown two weeks running. Other stores see the top amount and the number of bidders, never who bid.',
    'The winner has 24 hours to pay. An unpaid crown lapses and is not offered to anyone else that week. Payment is not refundable once the crown has started showing, except that if we remove a crown because the store broke these terms or was suspended, we refund the days not shown. We may pause bidding or set the minimum bid at any time; bids already paid for are honoured.',
    'The Spotlight is free and cannot be paid for: each week we feature the verified store that grew the most the week before.',
    'Advertisers are responsible for what their store and products say. Adverts must follow Nigerian advertising rules, including the Advertising Regulatory Council of Nigeria (ARCON) code, and must not be misleading.',
  ] },
  { h: 'Acceptable use', p: ['Do not use Woriki to break the law, to place orders you do not intend to pay for, to hold stock repeatedly to stop others buying, to impersonate anyone, or to interfere with the service. We may limit or block accounts or devices that do.'] },
  { h: 'Liability', p: ['We work to keep Woriki available and accurate but cannot promise it will always be uninterrupted or error-free. To the extent the law allows, we are not liable for indirect or consequential loss, and our total liability to you is limited to the fees you paid us in the three months before the claim. Nothing in these terms limits liability that cannot be limited under Nigerian law.'] },
  { h: 'Changes', p: ['We may update these terms. The date at the top shows the latest version. If a change materially affects you, we will tell you on the site before it applies.'] },
  { h: 'Law and disputes', p: ['These terms are governed by the laws of the Federal Republic of Nigeria. We will try to settle any dispute with you informally first: email support@woriki.app. If that fails, the courts of Lagos State have jurisdiction.'] },
];

const privacy: Section[] = [
  { h: 'Who is responsible', p: [`${operatorLine} is the data controller for personal data collected on Woriki, under the Nigeria Data Protection Act 2023 (NDPA). Contact us about your data at support@woriki.app.`] },
  { h: 'What we collect', p: [
    'When you ask us to help set up your store: your business name, phone number, the market you trade in and what you sell.',
    'When you check out: your name, phone number and email address, the items and quantities you order, and the order\'s status and delivery steps. The payment provider collects your payment details and may collect your email address; they share with us the outcome of the payment, the amount, and limited payment details such as the payment method.',
    'When something goes wrong: if a store flags an order to us as fraud, we keep that order\'s buyer name, phone number and email with the store\'s account of what happened. If you report a store or send us feedback, we keep what you write and your email if you give it.',
    'When you open a store or join one as staff: your email address (you sign in with a code we email, so there is no password to leak), your store’s details (name, link, WhatsApp number, town, market, logo, products and prices), who is on your team and who did each order step. If you choose to give it, your birthday (day and month only, never the year), used only to send you a birthday greeting; you can remove it in Settings at any time.',
    'When you check your identity to get the verified badge and be paid directly: you give your name, ID, selfie and BVN to our payment provider, Bachs, on its own page (checked through Smile ID). Woriki never sees or stores your ID, selfie or BVN; Bachs tells us only whether each check passed, is pending or failed, and what is still needed.',
    'When you sign in as a buyer: your email address, used to show every order paid with it, from any Woriki store, and the messages stores send you.',
    'Messages: what a store and a buyer write to each other in Woriki, with the time and the order it was about. We do not read them unless one is reported to us or the law requires it.',
    'Store owners who are paid through Woriki: the bank, account number and the account name the bank returns for it, the CAC registration name and number if given, every change to them, and each withdrawal (amount, date, the account it went to and the bank transfer reference). To check an account name, the account number is sent to our payment provider, Bachs, which asks the banking network.',
    'If the Woriki team invites you to test Woriki: your name and how we reach you (given by the founder who invited you), and once you join, the address of each page you open with how many times a day (never what you type), and the feedback and screenshots you choose to send, with the page and the kind of device.',
    'Automatically: your device stores your cart for the store you are viewing (see Cookies). Our hosting and database providers keep short-lived technical logs, such as IP addresses, to run and protect the service.',
  ] },
  { h: 'Why we use it', p: [
    'To take and fill orders, hold stock for you and show you your tracking page (performance of a contract).',
    'To deliver messages between a store and its buyers, and to look into one that is reported (performance of a contract and legitimate interest). Messages are erased with the store; a reported one is kept with the report.',
    'To pay store owners the money buyers paid for them, and to check the bank account is theirs (performance of a contract). A store’s bank details are seen only by its owners (the last four digits) and the Woriki team who send the money; they are erased when the store is, but each withdrawal is kept as a payment record.',
    'To contact merchants who asked us to help set up their store (your request, and our legitimate interest in setting up their store).',
    'To prevent fraud and abuse, such as repeated holds, fake payment proof or stores that do not deliver, to review reports, and to keep records the law requires (legal obligation and legitimate interest). Reports are read by the Woriki team only; a store never sees who reported it.',
    'To run invite-only testing: to see where testers go and what they tell us, and fix it before launch (your consent, given when you tap Join testing). Only the founders see it.',
    'To count visits, so we know how busy the site is: which pages are opened and roughly how many devices a day. No cookies are used, nothing is stored on your device, and the count cannot be linked to you or followed from one day to the next (legitimate interest).',
    'To send Woriki news and offers by email, only if you ticked “Send me Woriki news and offers” when you opened a store or signed in, or turned it on later (your consent). The box is never ticked for you. Stop any time with the link in every such email, in your store’s Settings or on My orders; we keep a record of when you said yes or stopped and the words you agreed to.',
    'We do not sell personal data, and apart from those news and offers to people who said yes, we do not use it for advertising.',
  ] },
  { h: 'Who we share it with', p: [
    'The merchant you buy from, who needs your name, phone and order to deliver it.',
    'Service providers who process data for us: Supabase (database and sign-in, hosted in the European Union), Cloudflare (website hosting and delivery, counting visits without cookies, and forwarding email sent to our addresses), Bachs (payments, and the identity check sellers pass to be paid), Resend (sending our emails), Shipbubble (booking couriers for Woriki Delivery: it receives the name, phone and delivery address needed for the courier, never your email) and Google Fonts (typefaces; your browser requests them from Google).',
    'Your browser’s speech service, only when a seller taps Speak to record on the Stock page: the phone’s browser turns what is said into text, and some browsers do this on their maker’s servers (Google for Chrome, Apple for Safari). Woriki receives only the text, never the recording, and nothing is saved until the seller taps Save. The words a seller uses for their items are remembered on that phone only, so the right item is picked next time. Typing the same words instead sends nothing to anyone else.',
    'Sign-in records, for sellers: for each sign-in we keep the device type (like “Chrome on Android”), the IP address and the time, for 12 months, to warn you about sign-ins you did not make and to show you your recent sign-ins in Settings. If you set up an authenticator app, its secret is held by our sign-in provider (Supabase) and never shown again.',
    'Your browser’s push service, only if you turn on phone alerts (sellers in Settings, buyers on their tracking page): Woriki keeps your browser’s alert address for your account or that one order, and sends each alert through the service your browser uses (Google for Chrome and Android, Apple for Safari and iPhone, Mozilla for Firefox). Alerts are encrypted so only your phone can read them; they show the order number, the amount and the buyer’s name, never payment codes. Turn them off at any time with the same button, or in your browser settings; the address is deleted when you do, or when the browser says it is no longer used.',
    'Facebook and Instagram (Meta), only when a store switches on its Instagram and Facebook shop: the store’s public product list (names, prices, photos, stock). No buyer data goes to Meta.',
    'The Woriki team: to help a seller, look into a report or keep the service safe, our team can see a store’s dashboard and the orders in it. Access needs a second sign-in step, and every visit and change is logged.',
    'The email service we use for news and offers, only for people who said yes: your email address, and for sellers the store name and town, with your own unsubscribe link. Nothing about your orders or buyers.',
    'Authorities, when the law requires it.',
  ] },
  { h: 'Transfers outside Nigeria', p: ['Some of these providers store or process data outside Nigeria, including in the European Union. We use providers that apply safeguards recognised under the NDPA, such as data processing agreements and standard contractual clauses.'] },
  { h: 'How long we keep it', p: [
    'Order and payment records, payouts and the bank account each payout went to: six years, for tax and accounting.',
    'A store and everything in it (products, photos, team, buyers’ details, messages, bank details) while the store is open; once it is deleted, 30 days, then erased, keeping only the order and payment amounts and dates without anyone’s details.',
    'Reports and fraud flags, with what was sent with them: two years after they are closed, or longer if a legal claim needs them.',
    'Early-access requests: until your store is set up or 12 months, whichever is first. Unpaid, expired orders: 12 months, to resolve late payments. Copies of the emails we send: 90 days. Sign-in and payout codes: only as a scrambled check value, until used or expired. Our audit log of team actions: six years. Your news-and-offers choice and its record: while your account exists. Testers’ page counts, feedback and screenshots: until their testing ends, and at most 12 months after they join. A nightly job removes what has reached its time.',
  ] },
  { h: 'Your rights', p: ['You can ask to see the personal data we hold about you, correct it, delete it, restrict or object to how we use it, or receive a copy in a portable format. Email support@woriki.app and we will respond within the time the NDPA allows. If you are not satisfied, you can complain to the Nigeria Data Protection Commission (ndpc.gov.ng).'] },
  { h: 'Security', p: ['Data is encrypted in transit. Access to the database is restricted by role, and buyers and visitors can only reach the data their own actions need. No system is perfectly secure; if a breach affects you, we will tell you and the regulator as the law requires.'] },
  { h: 'Children', p: ['Woriki is not meant for children under 18, and we do not knowingly collect their data.'] },
];

const cookies: Section[] = [
  { h: 'The short version', p: ['Woriki does not use advertising or analytics cookies. We only store what the site needs to work, so there is nothing to accept or reject.'] },
  { h: 'What is stored on your device', p: [
    'Your cart for each store you visit (in your browser\'s local storage, named woriki-cart-…). It stays until you check out or clear your browser data.',
    'When you sign in, a session token that keeps you signed in. Shoppers and sellers each have their own, so signing in to a store never signs you in to a seller dashboard. It is removed when you sign out.',
    'Small choices so the site remembers you: your language, the dashboard’s light or dark look, the store you were working in, how you like the products list laid out, the WhatsApp message language, details you typed at checkout (so you need not type them again), that you have seen the tour and the cookie notice, an invite code you arrived with, and, until you finish signing in, that you ticked news and offers. If you joined testing, your tester code, so the Feedback tab shows until you tap Stop testing.',
    'For one visit only (cleared when you close the tab): that the opening screen has already shown, the last live store count, and where to return after signing in.',
    'None of these are sent to anyone or used to follow you. You can clear them any time in your browser settings; the site still works, it just forgets your choices.',
  ] },
  { h: 'Third parties', p: ['Typefaces load from Google Fonts, which receives your IP address to deliver them. The payment page is run by Bachs on its own site and has its own cookie policy.'] },
  { h: 'Changes', p: ['If we ever add analytics or other optional cookies, we will ask for your consent first and update this page.'] },
];

const shipping: Section[] = [
  { h: 'Who delivers', p: ['Every store on Woriki is run by its own merchant. The merchant packs your order and sends it, with a courier of their choice or by park waybill, or lets you collect it from their shop. Woriki provides the tracking page and, for stores that use it, books the courier for the merchant.'] },
  { h: 'Delivery fees', p: ['At checkout you choose delivery or, where the store offers it, pickup. Pickup is free. For delivery, the store confirms the courier and the fee with you before it sends the order, unless the fee was shown and paid at checkout. You never pay a delivery fee you were not told about.'] },
  { h: 'How long it takes', p: ['Most stores pack paid orders within one working day. Delivery inside Lagos usually takes 1 to 3 working days; to other states, 2 to 7 working days, depending on the courier and the route. Your tracking page shows each step (paid, packaged, waybill sent, at the park, delivered) and, when the courier shares it, the expected day.'] },
  { h: 'Tracking', p: ['Every paid order has a tracking link, sent by email and shown after payment. Anyone with the order number can see the delivery step; your name, address and items are shown only on your own link or with the last 4 digits of your phone.'] },
  { h: 'Digital products', p: ['E-books, courses, templates and other files have no delivery. The download link appears on your tracking page the moment your payment is confirmed, and the order is marked delivered.'] },
  { h: 'If something goes wrong', p: ['If your order is late, damaged or not what you ordered, contact the store first; its details are on your tracking page. If the store does not respond within 3 working days, email shipping@woriki.app with your order number and we will step in.'] },
  { h: 'Contact for deliveries', p: ['Questions about a delivery, a courier or a tracking link: shipping@woriki.app. Include your order number (it starts with WRK-).'] },
];

const refunds: Section[] = [
  { h: 'Refunds Woriki makes for you', p: [
    'If an item sells out before your payment lands, you get a full refund.',
    'If you pay more or less than the amount due, or pay after your hold ended and the stock is gone, the order is marked for refund and the money goes back through the payment provider.',
    'These refunds start automatically. Card refunds usually reach you in 5 to 10 working days; bank transfers in 1 to 5 working days, depending on your bank.',
  ] },
  { h: 'Returns of goods you received', p: [
    'Returns are handled by the store you bought from, under its own policy, which you can read on the store’s Shipping & returns page. Every store must at least accept the return of goods that are faulty, damaged on arrival, or not what was described, as the Federal Competition and Consumer Protection Act 2018 requires.',
    'Tell the store within 7 days of delivery, with photos if the item is damaged. Keep the item and its packaging until the store answers.',
  ] },
  { h: 'Digital products', p: ['Because a download cannot be returned, digital products are refunded only if the file does not work or is not what was described. Tell the store within 7 days.'] },
  { h: 'Delivery fees on returns', p: ['If the item was faulty, wrong or damaged, the store pays to get it back. If you simply changed your mind and the store accepts the return, you may pay the delivery back.'] },
  { h: 'If the store does not help', p: ['Email refunds@woriki.app with your order number and what happened. We look at the order, the tracking steps and the payment, and we can pause a store that does not deliver what it was paid for.'] },
];

const pages = {
  terms: { title: 'Terms of use', sections: terms },
  privacy: { title: 'Privacy policy', sections: privacy },
  cookies: { title: 'Cookie policy', sections: cookies },
  shipping: { title: 'Shipping & delivery', sections: shipping },
  refunds: { title: 'Refunds & returns', sections: refunds },
} as const;

export default function Legal({ page }: { page: keyof typeof pages }) {
  const { title, sections } = pages[page];
  return (
    <PageShell title={title} kicker={`Legal · last updated ${COMPANY.legalUpdated}`}>
      <div className="grid lg:grid-cols-[220px_1fr] gap-10 lg:gap-16">
        <nav aria-label="Legal pages" className="lg:sticky lg:top-24 self-start flex flex-wrap lg:flex-col gap-2 label text-[10px]">
          {(Object.keys(pages) as (keyof typeof pages)[]).map((k) => (
            <Link key={k} to={`/${k}`} className={`border-2 px-3 py-2 ${k === page ? 'bg-black text-white border-black' : 'border-black hover:bg-slab'}`}>
              {pages[k].title}
            </Link>
          ))}
        </nav>
        <article className="max-w-[72ch]">
          <ol className="grid gap-10">
            {sections.map((s, i) => (
              <li key={s.h} id={s.h.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')} className="scroll-mt-24">
                <h2 className="flex gap-3 items-baseline font-bold uppercase text-lg mb-3">
                  <span className="font-tech text-xs text-signal">{String(i + 1).padStart(2, '0')}</span>{s.h}
                </h2>
                <div className="grid gap-3 leading-relaxed opacity-90">
                  {s.p.map((para, j) => <p key={j}>{para}</p>)}
                </div>
              </li>
            ))}
          </ol>
          <div className="mt-14 border-beam bg-slab p-5 font-tech text-xs uppercase leading-relaxed">
            Operated by <b>{COMPANY.operator}</b> · {COMPANY.rc} · {COMPANY.country}<br />
            Questions: <EmailLink show className="underline normal-case hover:text-signal" /> · Deliveries: <EmailLink to="shipping" show className="underline normal-case hover:text-signal" /> · Refunds: <EmailLink to="refunds" show className="underline normal-case hover:text-signal" />
          </div>
        </article>
      </div>
    </PageShell>
  );
}
