import { Link } from 'react-router-dom';
import { ArrowRight, BellRing, CalendarClock, HandCoins, ImageIcon, Star, TrendingUp } from 'lucide-react';
import { useSiteLang } from '../lib/siteLang';

// The jobs Woriki does by itself, for the home page and /start. Only what works today.
const JOBS = [
  { icon: HandCoins, title: 'Who owes you', body: 'Sell on credit. Woriki tracks who owes you and reminds them by itself.' },
  { icon: TrendingUp, title: 'Your real profit', body: 'Add what you paid once. See what you really made, every day.' },
  { icon: CalendarClock, title: 'Runs out in 5 days', body: 'Know before your stock finishes, with a reorder list for your supplier.' },
  { icon: Star, title: 'Reviews from real buyers', body: 'Only buyers who really ordered can review, so buyers trust your stars.' },
  { icon: BellRing, title: 'Nobody forgets to pay', body: 'Unpaid orders and left carts get a reminder by themselves.' },
  { icon: ImageIcon, title: 'Your price list at 7:30', body: 'Every morning, today’s stock and prices, ready for WhatsApp Status. Pro.' },
] as const;

export default function AutomationSection({ compact = false }: { compact?: boolean }) {
  const { t } = useSiteLang();
  return (
    <section id="automatic" className={`border-beam-b scroll-mt-20 ${compact ? 'border-b-2 border-black' : ''}`} aria-labelledby="automatic-title">
      <div className="px-4 sm:px-8 lg:px-12 pt-12 lg:pt-16 pb-8 grid lg:grid-cols-[1fr_auto] gap-4 items-end">
        <div className="grid gap-3 max-w-3xl">
          <p className="label text-signal">{t('Automatic')}</p>
          <h2 id="automatic-title" className="text-4xl lg:text-6xl font-extrabold uppercase tracking-tightest leading-[0.9]">{t('It works while you sell.')}</h2>
          <p className="text-lg opacity-80">{t('Six jobs Woriki does for you every day. Free, except the morning price list.')}</p>
        </div>
        <Link to="/features" className="label text-[11px] inline-flex items-center gap-2 hover:text-signal justify-self-start lg:justify-self-end">{t('All features, A to Z')} <ArrowRight className="w-4 h-4" aria-hidden /></Link>
      </div>
      <ul className="grid sm:grid-cols-2 lg:grid-cols-3 gap-0.5 bg-ink border-t-2 border-ink">
        {JOBS.map(({ icon: Icon, title, body }) => (
          <li key={title} data-x-item className="bg-concrete p-6 lg:p-8 grid gap-3 content-start min-w-0">
            <Icon data-x="pop" className="w-8 h-8 text-signal" aria-hidden />
            <h3 className="text-2xl font-extrabold uppercase tracking-tight leading-tight [overflow-wrap:anywhere]">{t(title)}</h3>
            <p className="opacity-80">{t(body)}</p>
          </li>
        ))}
      </ul>
    </section>
  );
}
