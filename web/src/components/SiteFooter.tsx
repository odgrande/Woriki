import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { ArrowUpRight, ShieldAlert, ShieldCheck } from 'lucide-react';
import { Wordmark } from './Logo';
import { COMPANY } from '../lib/company';
import SocialLinks from './SocialLinks';
import LivePulse from './LivePulse';
import { useSiteLang } from '../lib/siteLang';
import InstallApp from './InstallApp';

// One footer for every page. The email address is never printed, only linked.
const groups: { title: string; links: { label: string; to: string }[] }[] = [
  {
    title: 'Woriki',
    links: [
      { label: 'Start free', to: '/login?next=/app/start' },
      { label: 'Why Woriki', to: '/start' },
      { label: 'Switch to Woriki', to: '/switch' },
      { label: 'Pricing', to: '/pricing' },
      { label: 'Woriki Market', to: '/market' },
      { label: 'Security', to: '/security' },
      { label: 'Invite a seller, earn Pro', to: '/app/grow#invite' },
      { label: 'Become a partner', to: '/partner' },
      { label: 'Become an affiliate', to: '/affiliate' },
    ],
  },
  {
    title: 'Help',
    links: [
      { label: 'Guides and documentation', to: '/docs' },
      { label: 'How Woriki works', to: '/faq' },
      { label: 'All features, A to Z', to: '/features' },
      { label: 'Track an order', to: '/track' },
      { label: 'My orders', to: '/me' },
      { label: 'About Woriki', to: '/about' },
      { label: 'Contact', to: '/contact' },
      { label: 'Report a problem', to: '/report' },
      { label: 'Updates', to: '/updates' },
      { label: 'Status', to: '/status' },
    ],
  },
  {
    title: 'Legal',
    links: [
      { label: 'Terms of use', to: '/terms' },
      { label: 'Privacy policy', to: '/privacy' },
      { label: 'Cookie policy', to: '/cookies' },
      { label: 'Shipping & delivery', to: '/shipping' },
      { label: 'Refunds & returns', to: '/refunds' },
    ],
  },
];

/** A mailto link to one of Woriki's addresses (support unless told otherwise). `show` prints the address itself. */
export function EmailLink({ children, className = '', to = 'support', show = false }: { children?: ReactNode; className?: string; to?: keyof typeof COMPANY.emails; show?: boolean }) {
  const address = COMPANY.emails[to];
  return <a href={`mailto:${address}`} className={className}>{children ?? (show ? address.replace('@', '​@') : 'Email us')}</a>;
}

export default function SiteFooter({ children }: { children?: ReactNode }) {
  const { t } = useSiteLang();
  return (
    <footer className="bg-black text-concrete">
      {children}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-0.5 bg-concrete/15 border-y-2 border-concrete/15">
        {groups.map((g) => (
          <nav key={g.title} aria-label={t(g.title)} className="bg-black p-6 lg:p-10">
            <p className="label text-signal mb-4">{t(g.title)}</p>
            <ul className="grid gap-3">
              {g.links.map((l) => (
                <li key={l.label}>
                  {l.to.startsWith('/#')
                    ? <a href={l.to} className="text-sm font-semibold hover:text-signal">{t(l.label)}</a>
                    : <Link to={l.to} className="text-sm font-semibold hover:text-signal">{t(l.label)}</Link>}
                </li>
              ))}
            </ul>
          </nav>
        ))}
        <div className="bg-black p-6 lg:p-10 flex flex-col justify-between gap-6">
          <div>
            <p className="label text-signal mb-4">{t('Talk to us')}</p>
            <EmailLink className="inline-flex items-center gap-2 text-lg font-extrabold uppercase tracking-tight hover:text-signal">
              {t('Email us')} <ArrowUpRight className="w-5 h-5" />
            </EmailLink>
            <EmailLink show className="block mt-2 font-tech text-xs opacity-70 hover:opacity-100 hover:text-signal break-words" />
            <p className="label text-signal mt-8 mb-3">{t('Follow @woriki')}</p>
            <SocialLinks />
          </div>
          <LivePulse />
        </div>
      </div>
      {/* Two promises, said once and plainly. */}
      <div className="grid sm:grid-cols-2 gap-0.5 bg-concrete/15 border-b-2 border-concrete/15">
        <p className="bg-black px-6 lg:px-10 py-5 flex items-center gap-3 text-sm font-semibold"><ShieldCheck className="w-5 h-5 shrink-0 text-signal" aria-hidden />{t('Woriki never holds your money. Buyers pay you directly.')}</p>
        <p className="bg-black px-6 lg:px-10 py-5 flex items-center gap-3 text-sm font-semibold"><ShieldAlert className="w-5 h-5 shrink-0 text-signal" aria-hidden />{t('Woriki never asks for your codes, or for payment into any account.')}</p>
      </div>
      <div className="px-4 sm:px-6 lg:px-10 pt-10 pb-6">
        <div className="overflow-hidden"><div data-x="wordmark"><Wordmark className="w-full h-auto text-concrete" title="Woriki" /></div></div>
        <InstallApp label="Install the Woriki app" help="/docs#install-app" t={t} className="mt-6 font-tech text-[11px] uppercase border-2 border-concrete px-4 py-2.5 hover:bg-concrete hover:text-black" />
        {/* One line on wider screens; two on phones. (RSS lives on the What's new page.) */}
        <p className="mt-6 font-tech text-[10px] uppercase opacity-40 grid gap-1 sm:block">
          <span>{t('© {year} Woriki · Merchant Operating System', { year: new Date().getFullYear() })}</span>
          <span className="hidden sm:inline"> · </span>
          <span>{t('Built in Lagos, Nigeria')}</span>
        </p>
      </div>
    </footer>
  );
}
