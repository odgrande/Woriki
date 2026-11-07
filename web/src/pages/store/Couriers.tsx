import { useEffect, useRef, useState } from 'react';
import { Check, RefreshCw, Truck } from 'lucide-react';
import { buyer as supabase } from '../../lib/supabase';
import { naira } from '../../lib/money';
import { useT } from '../../lib/i18n';

export type Courier = { courier_id: string; name: string; image: string | null; eta: string | null; fee_kobo: number };
export type Quote = { id: string; couriers: Courier[]; at: number };
type Ask = { merchant: string; name: string; phone: string; email: string; address: string; city: string; state: string; items: { variant_id: string; quantity: number }[] };

/** Quotes are good for 30 minutes on the server; refresh a little before that. */
export const quoteFresh = (q: Quote | null) => !!q && Date.now() - q.at < 25 * 60_000;

/**
 * Courier prices at checkout (Woriki Delivery, or the store's own courier
 * account): once the address is in, live prices appear and the buyer picks
 * one. The cheapest is chosen to start with. The price shown is the price
 * charged; the server keeps the quote. With the store's own account, a buyer
 * whose address gets no prices can still order: the store confirms delivery.
 */
export default function Couriers({ ask, ready, quote, setQuote, chosen, setChosen, by = 'woriki', onNoPrices, reprice = 0 }: {
  ask: Ask; ready: boolean; quote: Quote | null; setQuote: (q: Quote | null) => void; chosen: string | null; setChosen: (id: string | null) => void;
  by?: 'woriki' | 'store'; onNoPrices?: (none: boolean) => void; reprice?: number;
}) {
  const { t } = useT();
  const [state, setState] = useState<{ kind: 'idle' | 'loading' } | { kind: 'error'; message: string }>({ kind: 'idle' });
  const seq = useRef(0);
  const picked = useRef<string | null>(null);
  const place = `${ask.address.trim()}|${ask.city.trim()}|${ask.state}`;
  const cart = JSON.stringify(ask.items);

  async function load() {
    if (!supabase) return;
    const n = ++seq.current;
    setState({ kind: 'loading' });
    const { data, error } = await supabase.functions.invoke('woriki-delivery', {
      body: { action: 'quote', merchant: ask.merchant, name: ask.name.trim(), phone: ask.phone, email: ask.email.trim() || undefined,
        address: { address: ask.address.trim(), city: ask.city.trim(), state: ask.state }, items: ask.items },
    });
    if (n !== seq.current) return; // an older answer arriving late
    if (error || !data?.quote_id) {
      let message = t('Could not get delivery prices. Check the address, or choose pickup.');
      try { const b = await (error as { context?: Response })?.context?.json(); if (b?.error) message = b.error; } catch { /* keep default */ }
      setQuote(null); setChosen(null); setState({ kind: 'error', message }); onNoPrices?.(true);
      return;
    }
    const q: Quote = { id: data.quote_id, couriers: data.couriers as Courier[], at: Date.now() };
    setQuote(q);
    // The courier the buyer picked, if it is still offered; otherwise the cheapest.
    setChosen(q.couriers.find((c) => c.courier_id === picked.current)?.courier_id ?? q.couriers[0]?.courier_id ?? null);
    setState({ kind: 'idle' }); onNoPrices?.(false);
  }

  // A new address or cart means new prices: ask again once typing stops.
  useEffect(() => {
    setQuote(null); setChosen(null); onNoPrices?.(false);
    if (!ready) { setState({ kind: 'idle' }); return; }
    const id = window.setTimeout(load, 900);
    return () => window.clearTimeout(id);
  }, [place, cart, ready, reprice]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div className="grid gap-2" aria-live="polite">
      <span className="label text-[10px] flex items-center gap-2"><Truck className="w-3.5 h-3.5" /> {t('Courier')}</span>
      {!ready ? (
        <p className="border-2 border-dashed border-black/40 p-4 text-sm opacity-70">{t('Enter your name, phone and address to see courier prices.')}</p>
      ) : state.kind === 'loading' ? (
        <p className="border-2 border-black p-4 font-tech text-xs uppercase animate-pulse">{t('Checking delivery prices…')}</p>
      ) : state.kind === 'error' ? (
        <div className="border-2 border-[var(--accent)] p-4 grid gap-3">
          <p className="text-sm">{state.message}</p>
          {by === 'store' && <p className="text-sm font-bold">{t('You can still order: the store confirms the delivery fee with you.')}</p>}
          <button type="button" onClick={load} className="justify-self-start border-2 border-black px-4 py-2 font-tech text-[11px] uppercase hover:bg-black hover:text-white inline-flex items-center gap-2"><RefreshCw className="w-3.5 h-3.5" /> {t('Try again')}</button>
        </div>
      ) : quote ? (
        <>
          <div className="grid gap-0.5 bg-black border-2 border-black" role="radiogroup" aria-label={t('Courier')}>
            {quote.couriers.map((c, i) => {
              const on = chosen === c.courier_id;
              return (
                <button key={c.courier_id} type="button" role="radio" aria-checked={on} onClick={() => { picked.current = c.courier_id; setChosen(c.courier_id); }}
                  className={`grid grid-cols-[auto_1fr_auto] items-center gap-3 p-3 text-left ${on ? 'bg-black text-white' : 'bg-concrete hover:bg-slab'}`}>
                  <span className="w-10 h-10 grid place-items-center bg-white border-2 border-black overflow-hidden shrink-0">
                    {c.image ? <img src={c.image} alt="" className="w-full h-full object-contain" loading="lazy" /> : <Truck className="w-5 h-5 text-black" />}
                  </span>
                  <span className="min-w-0">
                    <span className="block font-bold uppercase text-sm truncate">{c.name}</span>
                    <span className="flex items-center gap-2 min-w-0 font-tech text-[10px] uppercase">
                      {i === 0 && <span className={`shrink-0 text-[9px] px-1.5 py-0.5 ${on ? 'bg-[var(--accent)] text-white' : 'bg-black text-white'}`}>{t('Cheapest')}</span>}
                      {c.eta && <span className="opacity-70 truncate">{c.eta}</span>}
                    </span>
                  </span>
                  <span className="font-extrabold tabular-nums flex items-center gap-2">{naira(c.fee_kobo)}{on && <Check className="w-4 h-4 text-[var(--accent)]" />}</span>
                </button>
              );
            })}
          </div>
          <p className="font-tech text-[10px] uppercase opacity-60 leading-relaxed">{by === 'store'
            ? t('The courier collects from the store and brings it to you, with a tracking link. You pay the courier’s own price, to the store, with your order.')
            : t('Woriki Delivery: the courier collects from the store and brings it to you, with a tracking link. The price you see is the price you pay.')}</p>
        </>
      ) : null}
    </div>
  );
}
