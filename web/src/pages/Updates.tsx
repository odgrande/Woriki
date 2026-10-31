import { Rss } from 'lucide-react';
import PageShell from '../components/PageShell';
import updates from '../content/updates.json';
import { useSiteLang } from '../lib/siteLang';

const day = (iso: string) => new Date(`${iso}T12:00:00Z`).toLocaleDateString('en-NG', { day: 'numeric', month: 'long', year: 'numeric' });

export default function Updates() {
  const { t } = useSiteLang();
  return (
    <PageShell title="What's new." kicker="Updates">
      <div>
        <a href="/rss.xml" className="inline-flex items-center gap-2 border-beam bg-slab px-4 py-2 label hover:bg-ink hover:text-concrete mb-10">
          <Rss className="w-4 h-4 text-signal" /> {t('Follow by RSS')}
        </a>
        <ol className="border-beam-t">
          {updates.map((u) => (
            <li key={u.id} id={u.id} className="grid sm:grid-cols-[160px_1fr] gap-2 sm:gap-6 py-6 border-b-2 border-ink scroll-mt-24">
              <time dateTime={u.date} className="font-tech text-xs uppercase opacity-60">{day(u.date)}</time>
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
