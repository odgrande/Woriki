import { useEffect, useState } from 'react';
import { supabase } from '../../lib/supabase';
import { naira } from '../../lib/money';
import { useAppT } from '../../lib/appLang';
import type { Merchant } from '../../lib/merchant';

type Person = { name: string; role: string | null; sales: number; pieces: number; sold_kobo: number; received_kobo: number };
type Summary = { sold_kobo: number; received_kobo: number; credit_kobo: number; owed_kobo: number; late: number; low: number; owner: boolean; people: Person[] };

/**
 * Today so far, on one screen: what was sold, the money that came in, goods given on credit,
 * who owes, what is low, and who on the team sold what (the owner sees everyone; staff see
 * themselves). The same numbers pop up on the owner's phone at 7pm.
 */
export default function TodaySoFar({ merchant, refreshKey }: { merchant: Merchant; refreshKey?: unknown }) {
  const { t } = useAppT();
  const [s, setS] = useState<Summary | null>(null);
  useEffect(() => {
    if (!supabase) return;
    let live = true;
    supabase.rpc('today_summary', { p_merchant: merchant.id }).then(({ data, error }) => { if (live && !error) setS(data as Summary); });
    return () => { live = false; };
  }, [merchant, refreshKey]);
  if (!s) return null;
  const cells: [string, string, boolean?][] = [
    [t('Sold today'), naira(Number(s.sold_kobo))],
    [t('Money in'), naira(Number(s.received_kobo))],
    [t('Given on credit'), naira(Number(s.credit_kobo))],
    [t('Buyers owe you'), naira(Number(s.owed_kobo)), s.late > 0],
  ];
  return (
    <section id="today" aria-labelledby="today-title" className="border-beam-b scroll-mt-20">
      <h2 id="today-title" className="px-5 lg:px-8 pt-4 pb-3 label text-[11px]">{t('Today so far')}</h2>
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-0.5 bg-ink border-t-2 border-ink">
        {cells.map(([label, value, hot]) => (
          <div key={label} className="bg-concrete p-4 grid gap-1 min-w-0">
            <span className="label text-[10px]">{label}</span>
            <span className={`text-xl sm:text-2xl font-extrabold tabular-nums whitespace-nowrap ${hot ? 'text-signal' : ''}`}>{value}</span>
          </div>
        ))}
      </div>
      {(s.late > 0 || s.low > 0) && (
        <p className="px-5 lg:px-8 py-2 text-sm border-t-2 border-ink bg-paper">
          {[s.late > 0 && t('{n} late paying', { n: s.late }), s.low > 0 && t('{n} items low on stock', { n: s.low })].filter(Boolean).join(' · ')}
        </p>
      )}
      {s.people.length > 0 && (
        <div className="border-t-2 border-ink">
          <h3 className="px-5 lg:px-8 pt-3 pb-2 label text-[10px]">{s.owner ? t('Who sold what today') : t('What you sold today')}</h3>
          <ul className="grid gap-0.5 bg-ink border-t-2 border-ink">
            {s.people.map((p) => (
              <li key={p.name} className="bg-concrete px-5 lg:px-8 py-3 flex items-center justify-between gap-3">
                <span className="min-w-0">
                  <b className="block truncate">{p.name === 'You' ? t('You') : p.name}</b>
                  <span className="text-xs opacity-70">{t('{n} sales · {p} pieces', { n: p.sales, p: p.pieces })}</span>
                </span>
                <span className="text-right shrink-0">
                  <b className="block tabular-nums">{naira(Number(p.sold_kobo))}</b>
                  <span className="text-xs opacity-70 tabular-nums">{t('{amount} in', { amount: naira(Number(p.received_kobo)) })}</span>
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}
