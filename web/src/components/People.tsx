import { useSiteLang } from '../lib/siteLang';
import Photo from './Photo';
const people = [
  { img: 'pass-reseller', pass: 'Wholesale', name: 'The reseller', lines: ['Wholesale price, any quantity', 'Registers once, you approve'] },
  { img: 'pass-buyer', pass: 'Retail', name: 'The walk-in buyer', lines: ['Retail price, no account needed', 'Wholesale from your minimum'] },
  { img: 'pass-staff', pass: 'Staff', name: 'Your shop staff', lines: ['Records stall sales, even offline', 'Ticks each delivery step'] },
];

/** One store, three kinds of people: each card turns orange with what they get. */
export default function People() {
  const { t } = useSiteLang();
  return (
    <section className="border-beam-b" aria-labelledby="people-title">
      <div className="px-6 lg:px-12 py-5 border-beam-b flex justify-between items-center bg-white">
        <h2 id="people-title" className="text-xl font-extrabold uppercase tracking-tight">{t('Three passes, one store')}</h2>
        <span className="label text-[10px] hidden sm:inline">{t('Tap or hover a pass')}</span>
      </div>
      <div className="grid md:grid-cols-3 gap-0.5 bg-black">
        {people.map((p) => (
          <div key={p.name} data-x="pass" tabIndex={0} className="group relative h-[380px] lg:h-[440px] overflow-hidden bg-gray-300 focus:outline-none">
            <Photo name={p.img} full={900} sizes="(min-width: 768px) 33vw, 60vw" alt="" loading="lazy" className="mono-img w-full h-full object-cover group-hover:scale-105" />
            <div className="absolute top-4 left-4 bg-concrete border-beam px-3 py-2 flex items-center gap-2">
              <span className="w-2.5 h-2.5 rounded-full border-2 border-black" aria-hidden />
              <span className="font-tech text-[10px] uppercase font-bold">{t('Pass: {p}', { p: t(p.pass) })}</span>
            </div>
            <div className="absolute inset-0 bg-signal/90 opacity-0 group-hover:opacity-100 group-focus:opacity-100 group-[.is-active]:opacity-100 transition-opacity duration-200 flex flex-col justify-end p-6 text-white">
              <p className="text-3xl font-extrabold uppercase tracking-tightest leading-none mb-4">{t(p.name)}</p>
              <ul className="font-tech text-xs uppercase space-y-1 border-t-2 border-white pt-3">
                {p.lines.map((l) => <li key={l}>{t(l)}</li>)}
              </ul>
            </div>
            <p className="absolute inset-x-0 bottom-0 bg-black text-white px-5 py-3 font-bold uppercase group-hover:opacity-0 group-focus:opacity-0 group-[.is-active]:opacity-0">{t(p.name)}</p>
          </div>
        ))}
      </div>
    </section>
  );
}
