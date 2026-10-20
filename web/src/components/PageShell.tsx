import { useEffect, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { ArrowLeft } from 'lucide-react';
import { LogoA } from './Logo';
import { COMPANY } from '../lib/company';

export const footerLinks = [
  { to: '/contact', label: 'Contact' },
  { to: '/faq', label: 'FAQ' },
  { to: '/terms', label: 'Terms' },
  { to: '/privacy', label: 'Privacy' },
  { to: '/cookies', label: 'Cookies' },
];

export function FooterLinks({ className = '' }: { className?: string }) {
  return (
    <nav aria-label="Site" className={`flex flex-wrap gap-x-5 gap-y-2 font-tech text-[10px] uppercase ${className}`}>
      {footerLinks.map((l) => <Link key={l.to} to={l.to} className="hover:text-signal">{l.label}</Link>)}
    </nav>
  );
}

/** Plain pages (contact, FAQ, legal): same header language as the landing page, quieter. */
export default function PageShell({ title, kicker, children }: { title: string; kicker: string; children: ReactNode }) {
  useEffect(() => { document.title = `${title} · Woriki`; window.scrollTo(0, 0); }, [title]);
  return (
    <div className="min-h-screen flex flex-col">
      <header className="border-beam-b bg-concrete flex items-stretch justify-between h-[68px]">
        <Link to="/" className="flex items-center px-4 lg:px-6 border-beam-r" aria-label="Woriki home">
          <LogoA className="w-[92px] text-[11px]" />
        </Link>
        <Link to="/" className="flex items-center gap-2 px-5 border-l-2 border-black label hover:bg-black hover:text-white">
          <ArrowLeft className="w-4 h-4" /> Home
        </Link>
      </header>
      <main className="flex-1">
        <div className="border-beam-b px-4 lg:px-12 py-10 lg:py-14">
          <p className="label text-signal mb-3">{kicker}</p>
          <h1 className="text-5xl lg:text-7xl font-extrabold uppercase tracking-tightest leading-[0.88] [text-wrap:balance]">{title}</h1>
        </div>
        <div className="px-4 lg:px-12 py-10 lg:py-14">{children}</div>
      </main>
      <footer className="bg-black text-concrete px-4 lg:px-12 py-8 flex flex-col sm:flex-row justify-between gap-4">
        <FooterLinks />
        <span className="font-tech text-[10px] uppercase opacity-50">© {new Date().getFullYear()} Woriki · {COMPANY.email}</span>
      </footer>
    </div>
  );
}
