import FraudWarning from '../components/FraudWarning';
import type { ReactNode } from 'react';
import { BellRing, CreditCard, FileSignature, KeyRound, Landmark, Lock, MapPinOff, PackageCheck, ServerCog, ShieldCheck, EyeOff } from 'lucide-react';
import PageShell from '../components/PageShell';
import { EmailLink } from '../components/SiteFooter';
import WorikiReceipt from '../components/WorikiReceipt';
import { useSiteLang } from '../lib/siteLang';

// Only what Woriki actually does. Nothing here is a promise we do not keep.
const items: { icon: ReactNode; title: string; body: string }[] = [
  { icon: <ShieldCheck className="w-6 h-6" />, title: 'Woriki never holds your money', body: 'Card and transfer payments go into the store’s own account at Bachs, our licensed payment provider; WhatsApp orders are paid to the store directly. Woriki records orders, holds stock and tracks deliveries, and never receives or keeps a store’s money.' },
  { icon: <CreditCard className="w-6 h-6" />, title: 'Card details never touch Woriki', body: 'Buyers pay on the payment company’s own secure page, by card or bank transfer. Woriki never sees or stores card numbers or PINs.' },
  { icon: <FileSignature className="w-6 h-6" />, title: 'A payment only counts when it is signed', body: 'An order is marked paid only when the payment company sends a confirmation signed with a secret key, and only if the amount matches the order. The same message twice is counted once.' },
  { icon: <KeyRound className="w-6 h-6" />, title: 'No passwords to steal', body: 'Everyone signs in with a one-time code sent to their email, so there is no password list to leak. Every store owner also uses an authenticator app, set up with their store: signing in needs a code from their phone too, so a stolen email is not enough.' },
  { icon: <Landmark className="w-6 h-6" />, title: 'Money moves only with your phone', body: 'Withdrawals, bank account changes, deleting a store and adding staff always need the authenticator code. Our servers check it too, not just the screen.' },
  { icon: <BellRing className="w-6 h-6" />, title: 'Every new sign-in, told', body: 'Sellers get an email and a phone alert for every new sign-in, see their recent sign-ins in Settings, and can sign out every other device in one tap.' },
  { icon: <ShieldCheck className="w-6 h-6" />, title: 'Every store is walled off', body: 'Rules inside the database decide who sees what. A store’s team sees only that store. Staff cannot change the plan or payouts. Buyers see only their own orders.' },
  { icon: <Lock className="w-6 h-6" />, title: 'Encrypted on every page', body: 'Every Woriki page and store loads over HTTPS, the padlock in your browser, so what you type cannot be read on the way.' },
  { icon: <PackageCheck className="w-6 h-6" />, title: 'Stock that cannot be oversold', body: 'At checkout the pieces are held for the buyer while they pay. Two people cannot buy the last piece. We test this with dozens of orders at the same moment.' },
  { icon: <MapPinOff className="w-6 h-6" />, title: 'Tracking that keeps addresses private', body: 'Tracking links are long random codes. With only an order number, anyone sees just the delivery step. Items and details need the last 4 digits of the buyer’s phone, and repeated wrong guesses are locked out.' },
  { icon: <ServerCog className="w-6 h-6" />, title: 'Keys stay on our servers', body: 'Payment and courier keys are kept on the server and never sent to a browser. Delivery updates from couriers are checked for the courier’s signature before they change an order.' },
  { icon: <EyeOff className="w-6 h-6" />, title: 'We collect little, and sell nothing', body: 'No advertising trackers, and we never sell data. Stores only keep what they need to work: your cart, your sign-in and your settings.' },
];

export default function Security() {
  const { t } = useSiteLang();
  return (
    <PageShell title="Safe by design." kicker="Security">
      <div className="grid gap-10">
        <div className="grid lg:grid-cols-[1fr_auto] gap-10 items-center">
          <p className="text-lg lg:text-xl leading-relaxed max-w-[60ch] opacity-90">
            {t('Sellers trust Woriki with their stock and their buyers’ money. Here is exactly how we protect both, in plain words. Our rules, printed: one stock count, nothing oversold, no card details kept, and none of a store’s money held by Woriki.')}
          </p>
          <WorikiReceipt className="justify-self-center" />
        </div>
        <ul className="grid sm:grid-cols-2 lg:grid-cols-3 gap-0.5 bg-black border-beam">
          {items.map((i) => (
            <li key={i.title} className="bg-concrete p-6 lg:p-8 grid gap-3 content-start">
              <span className="text-signal">{i.icon}</span>
              <h2 className="font-extrabold uppercase tracking-tight text-lg leading-tight">{t(i.title)}</h2>
              <p className="text-sm leading-relaxed opacity-80">{t(i.body)}</p>
            </li>
          ))}
          {/* Fill the last row so no black gap shows (2 across on tablets, 3 on computers). */}
          {Array.from({ length: items.length % 2 }, (_, i) => <li key={`s${i}`} aria-hidden className="hidden sm:block lg:hidden bg-concrete" />)}
          {Array.from({ length: (3 - (items.length % 3)) % 3 }, (_, i) => <li key={`l${i}`} aria-hidden className="hidden lg:block bg-concrete" />)}
        </ul>
        <FraudWarning />
        <div className="border-beam p-6 lg:p-8 grid sm:grid-cols-[1fr_auto] gap-4 items-center">
          <div>
            <p className="font-extrabold uppercase tracking-tight text-xl">{t('Found a problem?')}</p>
            <p className="opacity-80 mt-1">{t('If you think you have found a security issue, tell us first and privately at')} <EmailLink show className="underline font-semibold" />. {t('We reply quickly and fix it.')}</p>
          </div>
          <EmailLink className="justify-self-start bg-black text-white px-7 py-4 font-bold uppercase hover:bg-signal">{t('Email us')}</EmailLink>
        </div>
      </div>
    </PageShell>
  );
}
