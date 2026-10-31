import { Check, Minus } from 'lucide-react';
import { st, useSiteLang } from '../lib/siteLang';

// Woriki against the ways sellers run today. Kept general on purpose: what
// each shop builder offers varies, so those cells say so.
const compare: { row: string; notebook: boolean | string; builder: boolean | string; woriki: boolean | string }[] = [
  { row: 'Retail and wholesale prices on one link', notebook: false, builder: 'Rarely', woriki: true },
  { row: 'One stock count for WhatsApp, website and stall', notebook: false, builder: 'Website only', woriki: true },
  { row: 'Pieces held while the buyer pays', notebook: false, builder: 'Sometimes', woriki: true },
  { row: 'Courier booking and a tracking page', notebook: false, builder: 'Extra apps', woriki: true },
  { row: 'A phone alert the moment an order comes in', notebook: false, builder: 'With their app', woriki: true },
  { row: 'Works offline at the stall', notebook: true, builder: false, woriki: true },
  { row: 'Your money goes straight to you', notebook: true, builder: 'Varies', woriki: true },
  { row: 'Free to start and run', notebook: true, builder: 'Varies', woriki: true },
];

const mark = (v: boolean | string) => v === true ? <Check className="w-5 h-5 text-signal mx-auto" aria-label={st('Yes')} /> : v === false ? <Minus className="w-5 h-5 opacity-40 mx-auto" aria-label={st('No')} /> : <span className="font-tech text-[10px] uppercase opacity-70">{st(v)}</span>;

/** "How it compares": on /start and Pricing. */
export default function CompareTable() {
  const { t } = useSiteLang();
  return (
    <section className="border-b-2 border-black px-5 sm:px-10 py-12 grid gap-6" aria-labelledby="start-compare">
      <h2 id="start-compare" className="text-3xl lg:text-5xl font-extrabold uppercase tracking-tightest leading-[0.9]">{t('How it compares.')}</h2>
      <div className="overflow-x-auto -mx-5 sm:mx-0 px-5 sm:px-0">
        <table className="w-full min-w-[560px] border-2 border-black text-sm">
          <thead><tr className="bg-black text-white font-tech text-[10px] uppercase">
            <th className="text-left p-3">{t('What you need')}</th><th className="p-3">{t('Notebook and WhatsApp')}</th><th className="p-3">{t('Regular shop builders')}</th><th className="p-3 bg-signal">Woriki</th>
          </tr></thead>
          <tbody>
            {compare.map((r) => (
              <tr key={r.row} className="border-t-2 border-black/15">
                <td className="p-3 font-medium">{t(r.row)}</td>
                <td className="p-3 text-center">{mark(r.notebook)}</td>
                <td className="p-3 text-center">{mark(r.builder)}</td>
                <td className="p-3 text-center bg-white">{mark(r.woriki)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="font-tech text-[10px] uppercase opacity-60">{t('“Regular shop builders”: general online store tools; what each offers varies.')}</p>
    </section>

  );
}
