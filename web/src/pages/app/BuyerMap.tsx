import { useMemo, useState } from 'react';
import { MapPin } from 'lucide-react';
import { naira } from '../../lib/money';
import { buyerPlaces } from '../../lib/buyerPlaces';
import { placeOf } from '../../lib/places';
import { dotPath, MAP_H, MAP_W, project } from '../../lib/nigeriaMap';

type O = Parameters<typeof buyerPlaces>[0][number];
const DOTS = dotPath();
const LABELS = 4;   // the busiest states are named on a computer; on a phone, only the one tapped

/**
 * Where your buyers are: paid orders of the last 90 days by the state they were sent to.
 * A dotted map of Nigeria with a pin per state (bigger for more orders), lines drawn out
 * from the store, and the top states and cities beside it. Tap a pin for that state.
 */
export default function BuyerMap({ orders, home = [] }: { orders: O[]; home?: (string | null | undefined)[] }) {
  const p = useMemo(() => buyerPlaces(orders, 90), [orders]);
  const [pick, setPick] = useState<string | null>(null);
  const most = p.states[0]?.orders ?? 0;
  const picked = pick ? p.byState.get(pick) ?? { name: pick, orders: 0, kobo: 0 } : null;
  const cities = (pick ? p.cities.filter((c) => c.state === pick) : p.cities).slice(0, 6);

  const homeKey = home.join('|');
  const from = useMemo(() => { const h = placeOf(...home); return h ? project(h.lat, h.lng) : null; }, [homeKey]); // eslint-disable-line react-hooks/exhaustive-deps
  const pins = useMemo(() => p.states.flatMap((s, i) => {
    const at = placeOf(s.name);
    return at ? [{ ...s, ...project(at.lat, at.lng), i, size: 10 + Math.round(14 * Math.sqrt(s.orders / (most || 1))) }] : [];
  }), [p.states, most]);
  // Curved like a flight path; a pin in the store's own state gets no line.
  const arc = (to: { x: number; y: number }) => {
    if (!from) return null;
    const dx = to.x - from.x, dy = to.y - from.y, d = Math.hypot(dx, dy);
    if (d < 2) return null;
    const bend = Math.min(10, d * 0.28);
    return `M${from.x.toFixed(2)} ${from.y.toFixed(2)}Q${((from.x + to.x) / 2 + (dy / d) * bend).toFixed(2)} ${((from.y + to.y) / 2 - (dx / d) * bend * Math.sign(dx || 1)).toFixed(2)} ${to.x.toFixed(2)} ${to.y.toFixed(2)}`;
  };

  return (
    <section className="bg-concrete p-5 lg:p-6 grid gap-5 content-start min-w-0" aria-labelledby="buyer-map">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
        <h2 id="buyer-map" className="label text-[11px]">Where your buyers are</h2>
        <span className="muted">90 days · paid orders sent to an address</span>
      </div>
      {p.delivered === 0 ? (
        <p className="muted">Shows once buyers pay for orders delivered to an address. {p.pickup > 0 ? `${p.pickup} pickup order${p.pickup === 1 ? '' : 's'} so far.` : ''}</p>
      ) : (
        <div className="grid lg:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)] gap-6 items-start">
          <div className="min-w-0">
            <div className="relative w-full" style={{ aspectRatio: `${MAP_W} / ${MAP_H}` }} role="group" aria-label="Map of Nigeria: where your buyers are">
              <svg viewBox={`0 0 ${MAP_W} ${MAP_H}`} className="absolute inset-0 w-full h-full overflow-visible" aria-hidden>
                <path d={DOTS} fill="none" stroke="rgb(var(--c-ink) / 0.22)" strokeWidth="0.95" strokeLinecap="round" />
                {pins.map((s) => {
                  const d = arc(s);
                  return d && <path key={s.name} d={d} pathLength={1} className="map-arc" style={{ ['--i' as string]: s.i }}
                    fill="none" stroke="#FF3300" strokeWidth={pick === s.name ? 0.45 : 0.24} strokeLinecap="round" opacity={pick && pick !== s.name ? 0.35 : 0.9} />;
                })}
              </svg>
              {/* The store's own spot, unless a pin already sits there (its state is where the lines start). */}
              {from && !pins.some((s) => Math.hypot(s.x - from.x, s.y - from.y) < 2) && (
                <span className="absolute w-3 h-3 bg-ink border-2 border-concrete -translate-x-1/2 -translate-y-1/2 pointer-events-none" style={{ left: `${(from.x / MAP_W) * 100}%`, top: `${(from.y / MAP_H) * 100}%` }} aria-hidden>
                  <span className="absolute left-full ml-1.5 top-1/2 -translate-y-1/2 hidden sm:block whitespace-nowrap font-tech text-[9px] uppercase tracking-wider bg-ink text-concrete px-1.5 py-0.5">Your store</span>
                </span>
              )}
              {pins.map((s) => {
                const on = pick === s.name;
                const named = on || s.i < LABELS;
                const left = s.x / MAP_W > 0.68;
                return (
                  <button key={s.name} type="button" onClick={() => setPick(on ? null : s.name)} aria-pressed={on}
                    aria-label={`${s.name}: ${s.orders} order${s.orders === 1 ? '' : 's'}`}
                    className="map-pin absolute grid place-items-center w-8 h-8 z-[1] focus-visible:outline-none group"
                    style={{ left: `${(s.x / MAP_W) * 100}%`, top: `${(s.y / MAP_H) * 100}%`, ['--i' as string]: s.i, zIndex: on ? 3 : 2 }}>
                    <span className={`map-pin-dot block rounded-full bg-signal ${s.i === 0 ? 'is-top' : ''} ${on ? 'ring-2 ring-ink ring-offset-2 ring-offset-concrete' : ''} group-focus-visible:ring-2 group-focus-visible:ring-ink`}
                      style={{ width: s.size, height: s.size }} />
                    <span className={`absolute top-1/2 -translate-y-1/2 ${left ? 'right-[calc(50%+10px)]' : 'left-[calc(50%+10px)]'} whitespace-nowrap font-tech text-[9px] sm:text-[10px] uppercase tracking-wider px-1.5 py-0.5 pointer-events-none
                      ${on ? 'block bg-signal text-white' : named ? 'hidden sm:block bg-ink text-concrete' : 'hidden'}`}>
                      {s.name} <b className="tabular-nums">{s.orders}</b>
                    </span>
                  </button>
                );
              })}
            </div>
            <p className="font-tech text-[10px] uppercase opacity-60 mt-3">Tap a pin. Bigger means more orders{from ? '; lines start at your store' : ''}.</p>
          </div>

          <div className="grid gap-4 min-w-0">
            {picked ? (
              <div className="border-2 border-ink p-3 grid gap-0.5">
                <span className="label text-[10px] flex items-center gap-1"><MapPin className="w-3 h-3" aria-hidden /> {picked.name}</span>
                <span className="text-2xl font-extrabold tabular-nums">{picked.orders} order{picked.orders === 1 ? '' : 's'}</span>
                <span className="text-sm opacity-70">{naira(picked.kobo)} · {Math.round((picked.orders / p.delivered) * 100)}% of your delivered-to orders</span>
                <button type="button" onClick={() => setPick(null)} className="justify-self-start label text-[10px] underline mt-1">All states</button>
              </div>
            ) : (
              <ol className="grid gap-2" aria-label="Top states">
                {p.states.slice(0, 5).map((s) => (
                  <li key={s.name}>
                    <button type="button" onClick={() => setPick(s.name)} className="w-full grid gap-1 text-left group">
                      <span className="flex justify-between gap-3 font-tech text-[11px] uppercase"><span className="group-hover:text-signal">{s.name}</span><span className="tabular-nums opacity-70">{s.orders} · {naira(s.kobo)}</span></span>
                      <span className="h-2 bg-ink/15 block"><span className="h-full bg-signal block" style={{ width: `${Math.round((s.orders / most) * 100)}%` }} /></span>
                    </button>
                  </li>
                ))}
              </ol>
            )}
            {cities.length > 0 && (
              <div className="grid gap-2">
                <p className="label text-[10px]">{pick ? `Top cities in ${pick}` : 'Top cities'}</p>
                <ul className="flex flex-wrap gap-2">
                  {cities.map((c) => (
                    <li key={c.name + c.state} className="border-2 border-ink px-2.5 py-1 font-tech text-[11px] uppercase flex items-center gap-2 max-w-full">
                      <span className="truncate">{c.name}{pick ? '' : <span className="opacity-60"> · {c.state}</span>}</span>
                      <b className="tabular-nums text-signal">{c.orders}</b>
                    </li>
                  ))}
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
