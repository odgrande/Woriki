import { useEffect, type ReactNode } from 'react';
import SiteHeader from './SiteHeader';
import SiteFooter from './SiteFooter';
import RevealText from './RevealText';
import { useSiteLang } from '../lib/siteLang';

/** Plain pages (contact, FAQ, legal): same header language as the landing page, quieter. */
export default function PageShell({ title, kicker, children }: { title: string; kicker: string; children: ReactNode }) {
  const { t, lang } = useSiteLang();
  // A link to a section (/terms#woriki-affiliate) lands on that section; anything else starts at the top.
  useEffect(() => {
    const id = window.location.hash.slice(1);
    if (id) window.setTimeout(() => document.getElementById(decodeURIComponent(id))?.scrollIntoView({ block: 'start' }), 80);
    else window.scrollTo(0, 0);
  }, [title]);
  useEffect(() => { document.title = `${t(title)} · Woriki`; }, [title, lang]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <div className="min-h-screen flex flex-col">
      <SiteHeader />
      <main className="flex-1">
        <div className="border-beam-b px-4 lg:px-12 py-10 lg:py-14">
          <p className="label text-signal mb-3">{t(kicker)}</p>
          <RevealText key={t(title)} className="text-5xl lg:text-7xl font-extrabold uppercase tracking-tightest leading-[0.88] [text-wrap:balance]">{t(title)}</RevealText>
        </div>
        <div className="px-4 lg:px-12 py-10 lg:py-14">{children}</div>
      </main>
      <SiteFooter />
    </div>
  );
}
