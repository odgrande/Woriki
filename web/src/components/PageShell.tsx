import { useEffect, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { ArrowLeft } from 'lucide-react';
import { LogoA } from './Logo';
import SiteFooter from './SiteFooter';
import RevealText from './RevealText';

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
          <RevealText key={title} className="text-5xl lg:text-7xl font-extrabold uppercase tracking-tightest leading-[0.88] [text-wrap:balance]">{title}</RevealText>
        </div>
        <div className="px-4 lg:px-12 py-10 lg:py-14">{children}</div>
      </main>
      <SiteFooter />
    </div>
  );
}
