import { useMemo, useState } from 'react';
import { MapPin } from 'lucide-react';
import { naira } from '../../lib/money';
import { buyerPlaces, TILES } from '../../lib/buyerPlaces';

type O = Parameters<typeof buyerPlaces>[0][number];
const COLS = 8, ROWS = 7;

/**
 * Where your buyers are: paid orders of the last 90 days by the state they
 * were sent to, on a tile map of Nigeria, with the top states and cities.
 */
export default function BuyerMap({ orders }: { orders: O[] }) {
  const p = useMemo(() => buyerPlaces(orders, 90), [orders]);
  const [pick, setPick] = useState<string | null>(null);
  const most = p.states[0]?.orders ?? 0;
  const shade = (n: number) => (n === 0 ? 0 : 0.18 + 0.82 * (n / most));
  const picked = pick ? p.byState.get(pick) ?? { name: pick, orders: 0, kobo: 0 } : null;
  const cities = (pick ? p.cities.filter((c) => c.state === pick) : p.cities).slice(0, 5);

  return (
    <section className="bg-concrete p-5 lg:p-6 grid gap-5 content-start min-w-0" aria-labelledby="buyer-map">
      <div className="flex items-baseline justify-between gap-3">
        <h2 id="buyer-map" className="label text-[11px]">Where your buyers are</h2>
        <span className="muted">90 days · paid orders sent to an address</span>
      </div>
      {p.delivered === 0 ? (
        <p className="muted">Shows once buyers pay for orders delivered to an address. {p.pickup > 0 ? `${p.pickup} pickup order${p.pickup === 1 ? '' : 's'} so far.` : ''}</p>
      ) : (
        <div className="grid lg:grid-cols-[minmax(0,1.1fr)_1fr] gap-6 items-start">
          <div>
            <div className="grid gap-1" style={{ gridTemplateColumns: `repeat(${COLS}, minmax(0, 1fr))`, gridTemplateRows: `repeat(${ROWS}, auto)` }} role="group" aria-label="Map of Nigeria by state">
              {TILES.map(([name, short, col, row]) => {
                const n = p.byState.get(name)?.orders ?? 0;
                const a = shade(n);
                return (
                  <button key={name} type="button" onClick={() => setPick(pick === name ? null : name)}
                    title={`${name}: ${n} order${n === 1 ? '' : 's'}`} aria-pressed={pick === name} aria-label={`${name}, ${n} orders`}
                    className={`aspect-square grid place-items-center font-tech text-[10px] sm:text-[11px] font-bold border-2 ${pick === name ? 'border-ink' : 'border-transparent'} ${a > 0.55 ? 'text-white' : ''}`}
                    style={{ gridColumn: col + 1, gridRow: row + 1, background: n ? `rgba(255, 51, 0, ${a})` : 'rgb(var(--c-ink) / 0.07)' }}>
                    {short}
                  </button>
                );
              })}
            </div>
            <p className="font-tech text-[10px] uppercase opacity-60 mt-2">Tap a state. Darker means more orders.</p>
          </div>
          <div className="grid gap-4 min-w-0">
            {picked ? (
              <div className="border-2 border-ink p-3 grid gap-0.5">
                <span className="label text-[10px] flex items-center gap-1"><MapPin className="w-3 h-3" /> {picked.name}</span>
                <span className="text-2xl font-extrabold tabular-nums">{picked.orders} order{picked.orders === 1 ? '' : 's'}</span>
                <span className="text-sm opacity-70">{naira(picked.kobo)} · {Math.round((picked.orders / p.delivered) * 100)}% of your delivered-to orders</span>
              </div>
            ) : (
              <ol className="grid gap-2" aria-label="Top states">
                {p.states.slice(0, 5).map((s) => (
                  <li key={s.name} className="grid gap-1">
                    <div className="flex justify-between gap-3 font-tech text-[11px] uppercase"><span>{s.name}</span><span className="tabular-nums opacity-70">{s.orders} · {naira(s.kobo)}</span></div>
                    <div className="h-2 bg-ink/15"><div className="h-full bg-signal" style={{ width: `${Math.round((s.orders / most) * 100)}%` }} /></div>
                  </li>
                ))}
              </ol>
            )}
            {cities.length > 0 && (
              <div className="grid gap-1">
                <p className="label text-[10px]">{pick ? `Top cities in ${pick}` : 'Top cities'}</p>
                <ul className="text-sm grid gap-0.5">
                  {cities.map((c) => <li key={c.name + c.state} className="flex justify-between gap-3"><span className="truncate">{c.name}{pick ? '' : <span className="opacity-60"> · {c.state}</span>}</span><span className="tabular-nums opacity-70 shrink-0">{c.orders}</span></li>)}
                </ul>
              </div>
            )}
            <p className="muted">{p.pickup > 0 && `${p.pickup} pickup order${p.pickup === 1 ? '' : 's'} not on the map. `}{p.noAddress > 0 && `${p.noAddress} order${p.noAddress === 1 ? '' : 's'} with no address (WhatsApp or the stall). `}Use it to choose where to advertise and which couriers to use.</p>
          </div>
        </div>
      )}
    </section>
  );
}
