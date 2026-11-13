import { useEffect, useState } from 'react';
import { MessageCircle } from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { naira } from '../../lib/money';
import { waLink } from '../../lib/whatsapp';
import { useAppT } from '../../lib/appLang';
import { can, type Merchant } from '../../lib/merchant';
import AddNumber from '../../components/AddNumber';
import { owedMessage, type Owed } from './MoneyAndStock';

const lagosToday = () => new Date(Date.now() + 36e5).toISOString().slice(0, 10);

/**
 * "3 buyers owe you today": everyone whose pay day is today or already passed, each with a
 * one-tap reminder from the trader's own WhatsApp. A buyer saved by name only gets a number
 * box first. No email needed: most credit buyers have none.
 */
export default function OwesToday({ merchant }: { merchant: Merchant }) {
  const { t } = useAppT();
  const [list, setList] = useState<Owed[] | null>(null);
  const [sent, setSent] = useState<Set<string>>(new Set());
  useEffect(() => {
    if (!supabase || !can(merchant, 'invoices')) return;
    let live = true;
    supabase.rpc('who_owes_me', { p_merchant: merchant.id }).then(({ data }) => {
      if (!live) return;
      const today = lagosToday();
      setList(((data ?? []) as Owed[]).filter((o) => o.oldest_due && o.oldest_due <= today));
    });
    return () => { live = false; };
  }, [merchant]);
  if (!list?.length) return null;
  const origin = window.location.origin;
  const key = (o: Owed) => o.phone ?? o.buyer.toLowerCase();

  return (
    <section aria-labelledby="owes-today" className="border-beam-b bg-paper">
      <h2 id="owes-today" className="px-5 lg:px-8 pt-4 pb-3 font-extrabold uppercase text-lg leading-tight">
        {list.length === 1 ? t('1 buyer owes you today · tap to remind') : t('{n} buyers owe you today · tap to remind', { n: list.length })}
      </h2>
      <ul className="grid gap-0.5 bg-ink border-t-2 border-ink">
        {list.slice(0, 10).map((o) => (
          <li key={key(o)} className="bg-concrete px-5 lg:px-8 py-3 grid gap-2 sm:grid-cols-[1fr_auto] sm:items-center">
            <span className="min-w-0">
              <b className="block truncate text-base">{o.buyer}</b>
              <span className="text-sm">
                <b className="tabular-nums">{naira(Number(o.owed_kobo))}</b>
                {' · '}{o.days_overdue > 0 ? t('{n} days late', { n: o.days_overdue }) : t('due today')}
              </span>
            </span>
            {o.phone ? (
              <a href={waLink(o.phone, owedMessage(o, merchant.name, origin))} target="_blank" rel="noreferrer"
                onClick={() => setSent((s) => new Set(s).add(key(o)))}
                className={`h-12 px-4 flex items-center justify-center gap-2 font-bold uppercase text-sm ${sent.has(key(o)) ? 'border-2 border-ink' : 'bg-signal text-white hover:bg-ink'}`}>
                <MessageCircle className="w-5 h-5" aria-hidden /> {sent.has(key(o)) ? t('Reminded') : t('Remind')}
              </a>
            ) : (
              <AddNumber merchantId={merchant.id} name={o.buyer} label={t('Remind')}
                link={(ph) => waLink(ph, owedMessage({ ...o, phone: ph }, merchant.name, origin))} />
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}
