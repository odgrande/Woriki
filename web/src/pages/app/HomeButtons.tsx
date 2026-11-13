import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Boxes, Camera, Mic, Wallet, type LucideIcon } from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { naira } from '../../lib/money';
import { can, useMerchant } from '../../lib/merchant';
import type { StaffPerm } from '../../lib/plan';
import type { Owed } from './MoneyAndStock';
import { useAppT } from '../../lib/appLang';

// The home screen: four giant buttons for the day's work, made for a busy trader
// on a phone. Big picture, one word, a Pidgin line under it and the number that
// matters, so nobody has to read a dashboard to know what to do next.

export type Btn = { to: string; icon: LucideIcon; label: string; pidgin: string; value?: string; hot?: boolean; perm?: StaffPerm };

export default function HomeButtons({ toSend, low }: { toSend: number; low: number }) {
  const { current } = useMerchant();
  const { t } = useAppT();
  const [owed, setOwed] = useState<number | null>(null);
  useEffect(() => {
    if (!current || !supabase || !can(current, 'invoices')) return;
    let live = true;
    supabase.rpc('who_owes_me', { p_merchant: current.id }).then(({ data }) => {
      if (live) setOwed(((data ?? []) as Owed[]).reduce((t, o) => t + Number(o.owed_kobo), 0));
    });
    return () => { live = false; };
  }, [current]);

  const buttons: Btn[] = [
    { to: '/app/stock?voice=1', icon: Mic, label: t('Speak sale'), pidgin: t('Talk am, we go write am'), perm: 'stock' },
    { to: '/app/send', icon: Camera, label: t('Snap waybill'), pidgin: t('Goods don go? Snap am'), value: toSend ? t('{n} to send', { n: toSend }) : undefined, hot: toSend > 0, perm: 'orders' },
    { to: '/app/invoices#owed', icon: Wallet, label: t('Who owes me'), pidgin: t('Who never pay'), value: owed ? naira(owed) : undefined, hot: !!owed, perm: 'invoices' },
    { to: '/app/stock', icon: Boxes, label: t('Stock left'), pidgin: t('Wetin remain'), value: low ? t('{n} low', { n: low }) : undefined, perm: 'stock' },
  ];
  return <HomeGrid buttons={buttons.filter((b) => !b.perm || can(current, b.perm))} />;
}

/** The four buttons themselves: 2 by 2 on a phone, in one row on a big screen. */
export function HomeGrid({ buttons: shown }: { buttons: Btn[] }) {
  if (!shown.length) return null;
  return (
    <nav aria-label="Today" className="grid grid-cols-2 lg:grid-cols-4 gap-0.5 bg-ink border-beam-b">
      {shown.map(({ to, icon: Icon, label, pidgin, value, hot }, i) => (
        <Link key={to} to={to}
          className={`group relative grid content-between gap-4 p-4 sm:p-6 min-h-[156px] sm:min-h-[200px] select-none touch-manipulation active:scale-[0.98] transition-transform
            ${i === 0 ? 'bg-signal text-white hover:bg-ink hover:text-concrete' : 'bg-concrete hover:bg-ink hover:text-concrete'}`}>
          <Icon className="w-11 h-11 sm:w-14 sm:h-14 shrink-0" strokeWidth={2.25} aria-hidden />
          <span className="grid gap-1 min-w-0">
            {value && (
              <span className={`font-extrabold tabular-nums whitespace-nowrap leading-none text-lg sm:text-2xl mb-1 ${hot && i !== 0 ? 'text-signal group-hover:text-concrete' : ''}`}>{value}</span>
            )}
            <span className="text-xl sm:text-3xl font-extrabold uppercase tracking-tight leading-[0.95]">{label}</span>
            <span className={`font-tech uppercase text-[11px] sm:text-xs ${i === 0 ? 'opacity-90' : 'opacity-70 group-hover:opacity-90'}`}>{pidgin}</span>
          </span>
        </Link>
      ))}
    </nav>
  );
}
