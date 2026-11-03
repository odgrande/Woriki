import { Rss } from 'lucide-react';
import PageShell from '../components/PageShell';
import updates from '../content/updates.json';
import { useSiteLang } from '../lib/siteLang';
import { versions } from '../lib/versions';

const VERSION = versions(updates.map((u) => u.date));
const LATEST = VERSION[[...updates.map((u) => u.date)].sort().at(-1) ?? ''];

const day = (iso: string) => new Date(`${iso}T12:00:00Z`).toLocaleDateString('en-NG', { day: 'numeric', month: 'long', year: 'numeric' });

export default function Updates() {
  const { t } = useSiteLang();
  return (
    <PageShell title="What's new." kicker="Updates">
      <div>
        <div className="flex flex-wrap items-center gap-3 mb-10">
          <span className="inline-flex items-center gap-2 border-beam bg-ink text-concrete px-4 py-2 label">{t('Version {v}', { v: LATEST })}</span>
          <a href="/rss.xml" className="inline-flex items-center gap-2 border-beam bg-slab px-4 py-2 label hover:bg-ink hover:text-concrete">
            <Rss className="w-4 h-4 text-signal" /> {t('Follow by RSS')}
          </a>
        </div>
        <ol className="border-beam-t">
          {updates.map((u) => (
            <li key={u.id} id={u.id} className="grid sm:grid-cols-[160px_1fr] gap-2 sm:gap-6 py-6 border-b-2 border-ink scroll-mt-24">
              <p className="grid gap-1 content-start">
                <span className="label text-[11px] text-signal">{t('Version {v}', { v: VERSION[u.date] })}</span>
                <time dateTime={u.date} className="font-tech text-xs uppercase opacity-60">{day(u.date)}</time>
              </p>
              <div>
                <h2 className="font-extrabold uppercase text-lg leading-tight mb-2">{t(u.title)}</h2>
                <p className="leading-relaxed opacity-80 max-w-[65ch]">{t(u.summary)}</p>
              </div>
            </li>
          ))}
        </ol>
      </div>
    </PageShell>
  );
}
