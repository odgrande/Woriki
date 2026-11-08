import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Search } from 'lucide-react';
import PageShell from '../components/PageShell';
import { DOCS, type Guide } from '../content/docs';
import { useSiteLang } from '../lib/siteLang';

const words = (g: Guide) => [g.title, g.intro, g.where ?? '', ...g.steps, g.example ?? '', g.tip ?? ''].join(' ').toLowerCase();

/**
 * woriki.app/docs: step-by-step guides for sellers and buyers, by topic, with search.
 * Each guide has its own link (#id), used by the dashboard's "How this works" links,
 * the FAQ and the Features page.
 */
export default function Docs() {
  const { t } = useSiteLang();
  const [q, setQ] = useState('');
  const query = q.trim().toLowerCase();
  const sections = useMemo(() => DOCS.map((s) => ({ ...s, guides: query ? s.guides.filter((g) => words(g).includes(query)) : s.guides })).filter((s) => s.guides.length), [query]);
  const found = sections.reduce((n, s) => n + s.guides.length, 0);

  return (
    <PageShell title="Woriki guides." kicker="Documentation">
      <div className="grid gap-8">
        <div className="grid gap-4 max-w-3xl">
          <p className="text-lg leading-relaxed opacity-85">{t('Step by step, in the words you see on screen: setting up, products and stock, orders, getting paid, delivery and more. Every guide has its own link to share.')}</p>
          <p className="text-sm">{t('New to Woriki?')} <Link to="/about#film" className="underline underline-offset-4 font-bold hover:text-signal">{t('Watch Woriki in 2 minutes')}</Link></p>
          <label className="relative block">
            <span className="sr-only">{t('Search the guides')}</span>
            <Search className="w-5 h-5 absolute left-4 top-1/2 -translate-y-1/2 opacity-60" aria-hidden />
            <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder={t('Search: bus park, withdraw, wholesale…')}
              className="w-full h-14 border-beam bg-paper pl-12 pr-4 font-tech text-sm outline-none focus:border-signal" />
          </label>
          {query && <p role="status" className="font-tech text-[11px] uppercase opacity-70">{found ? t('{n} guides found', { n: found }) : t('No guide matches that.')}</p>}
        </div>

        <div className="grid lg:grid-cols-[15rem_minmax(0,1fr)] gap-8 lg:gap-12 items-start">
          {/* Topics: a side list on big screens, a wrap of buttons on phones. */}
          <nav aria-label={t('Topics')} className="lg:sticky lg:top-24 grid gap-4">
            <ul className="flex flex-wrap gap-2 lg:hidden">
              {sections.map((s) => (
                <li key={s.id}><a href={`#${s.id}`} className="inline-block border-2 border-ink px-3 py-2 font-tech text-[11px] uppercase hover:bg-ink hover:text-concrete">{t(s.title)}</a></li>
              ))}
            </ul>
            <ul className="hidden lg:grid gap-5 max-h-[calc(100vh-8rem)] overflow-y-auto pr-2">
              {sections.map((s) => (
                <li key={s.id} className="grid gap-1.5">
                  <a href={`#${s.id}`} className="label text-[11px] hover:text-signal">{t(s.title)}</a>
                  <ul className="grid gap-1 border-l-2 border-ink pl-3">
                    {s.guides.map((g) => <li key={g.id}><a href={`#${g.id}`} className="text-sm opacity-75 hover:opacity-100 hover:text-signal leading-snug">{t(g.title)}</a></li>)}
                  </ul>
                </li>
              ))}
            </ul>
          </nav>

          <div className="grid gap-12 min-w-0">
            {sections.map((s) => (
              <section key={s.id} id={s.id} aria-labelledby={`${s.id}-title`} className="grid gap-5 scroll-mt-24">
                <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1 border-b-2 border-ink pb-2">
                  <h2 id={`${s.id}-title`} className="text-2xl sm:text-3xl font-extrabold uppercase tracking-tight">{t(s.title)}</h2>
                  <span className="font-tech text-[10px] uppercase opacity-60">{t(s.who === 'sellers' ? 'For sellers' : s.who === 'buyers' ? 'For buyers' : 'For everyone')}</span>
                </div>
                {s.guides.map((g) => (
                  <article key={g.id} id={g.id} className="border-beam bg-paper scroll-mt-24 target:outline target:outline-4 target:outline-signal grid">
                    <header className="p-5 sm:p-6 grid gap-2 border-b-2 border-ink">
                      <h3 className="text-xl font-extrabold uppercase tracking-tight leading-tight flex flex-wrap items-center gap-2">
                        <a href={`#${g.id}`} className="hover:text-signal">{t(g.title)}</a>
                        {g.plan === 'pro' && <span className="bg-ink text-concrete font-tech text-[9px] px-1.5 py-0.5">{t('Pro')}</span>}
                      </h3>
                      <p className="leading-relaxed opacity-85">{t(g.intro)}</p>
                      {g.where && <p className="font-tech text-[11px] uppercase"><span className="opacity-60">{t('Where')}:</span> {t(g.where)}</p>}
                    </header>
                    <ol className="p-5 sm:p-6 grid gap-3">
                      {g.steps.map((step, i) => (
                        <li key={i} className="grid grid-cols-[2rem_1fr] gap-3 items-start">
                          <span className="w-8 h-8 grid place-items-center bg-ink text-concrete font-tech text-sm" aria-hidden>{i + 1}</span>
                          <span className="leading-relaxed pt-1">{t(step)}</span>
                        </li>
                      ))}
                    </ol>
                    {(g.example || g.tip) && (
                      <div className="px-5 sm:px-6 pb-5 sm:pb-6 grid gap-3">
                        {g.example && <p className="border-l-4 border-signal bg-concrete px-4 py-3 text-sm leading-relaxed"><b className="font-tech text-[10px] uppercase block mb-1">{t('Example')}</b>{t(g.example)}</p>}
                        {g.tip && <p className="border-2 border-ink px-4 py-3 text-sm leading-relaxed"><b className="font-tech text-[10px] uppercase block mb-1">{t('Good to know')}</b>{t(g.tip)}</p>}
                      </div>
                    )}
                  </article>
                ))}
              </section>
            ))}
            {!found && (
              <p className="text-sm">{t('Try another word, or read the')} <Link to="/faq" className="underline">FAQ</Link>. {t('Still stuck?')} <Link to="/contact" className="underline">{t('Contact us')}</Link>.</p>
            )}
            <p className="border-t-2 border-ink pt-5 text-sm opacity-80">
              {t('Short answers are in the')} <Link to="/faq" className="underline">FAQ</Link>; {t('every feature, A to Z, is on')} <Link to="/features" className="underline">{t('Features')}</Link>. {t('Something not working?')} <Link to="/status" className="underline">{t('Check Woriki status')}</Link> {t('or')} <Link to="/contact" className="underline">{t('contact us')}</Link>.
            </p>
          </div>
        </div>
      </div>
    </PageShell>
  );
}
