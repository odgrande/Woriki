import { useEffect, useState } from 'react';
import { Star } from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { useMerchant } from '../../lib/merchant';
import { naira } from '../../lib/money';

type Status = { until: string | null; week_kobo: number; verified: boolean; listed: boolean; full: boolean; spots_left: number };

const longDate = (iso: string) => new Date(iso).toLocaleDateString('en-NG', { weekday: 'short', day: 'numeric', month: 'long', timeZone: 'Africa/Lagos' });

/** A Featured spot on Woriki Market: shows first, labelled, bought by the week. */
export default function Featured({ owner }: { owner: boolean }) {
  const { current } = useMerchant();
  const [st, setSt] = useState<Status | null>(null);
  const [busy, setBusy] = useState<number | null>(null);
  const [msg, setMsg] = useState<string | null>(null);

  useEffect(() => {
    if (!current || !supabase) return;
    const load = () => supabase!.rpc('featured_status', { p_merchant: current.id }).then(({ data }) => setSt(data as Status | null));
    load();
    // Back from the payment page: the spot switches on as soon as the payment lands.
    if (new URLSearchParams(window.location.search).get('featured') !== 'paid') return;
    setMsg('Payment received. Your Featured spot switches on within a minute.');
    const id = window.setInterval(load, 5000);
    const stop = window.setTimeout(() => window.clearInterval(id), 60_000);
    return () => { window.clearInterval(id); window.clearTimeout(stop); };
  }, [current]);
  if (!current || !st) return null;

  async function buy(weeks: number) {
    setBusy(weeks); setMsg(null);
    const { data, error } = await supabase!.functions.invoke('billing', { body: { merchant_id: current!.id, featured_weeks: weeks } });
    if (error || !data?.checkout_url) {
      let m = 'Could not open the payment page. Try again.';
      try { const b = await (error as { context?: Response }).context?.json(); if (b?.error) m = b.error; } catch { /* keep */ }
      setBusy(null); setMsg(m); return;
    }
    window.location.href = data.checkout_url;
  }

  const ready = st.verified && st.listed;
  return (
    <section id="featured" className="p-5 lg:p-8 max-w-3xl grid gap-4 border-beam-b scroll-mt-20">
      <div>
        <h2 className="text-xl font-extrabold uppercase tracking-tight flex items-center gap-2"><Star className="w-5 h-5 text-signal" /> Featured on Market</h2>
        <p className="text-sm opacity-70 max-w-[62ch]">Show first on Woriki Market, in every place and search you appear in, with a “Featured” label. {naira(st.week_kobo)} a week. Featured is an advert; your place in the Top lists still comes from real sales.</p>
      </div>
      {st.until && <p className="border-2 border-signal bg-paper px-4 py-3 font-tech text-[11px] uppercase">Featured until {longDate(st.until)}{owner ? ' · buy more weeks to add on' : ''}</p>}
      {!ready ? (
        <p className="text-sm">List your store on Woriki Market above first. Woriki lists a store once it has reviewed it.</p>
      ) : st.full ? (
        <p className="text-sm">Every Featured spot is taken right now. Woriki keeps the number small so each one is seen. Check back soon.</p>
      ) : owner ? (
        <div className="grid grid-cols-3 gap-0.5 bg-ink border-beam max-w-lg">
          {[1, 2, 4].map((w) => (
            <button key={w} disabled={busy !== null} onClick={() => buy(w)} className="bg-paper p-4 text-left hover:bg-signal hover:text-white disabled:opacity-60">
              <span className="block font-tech text-[10px] uppercase opacity-70">{w} week{w === 1 ? '' : 's'}</span>
              <span className="text-xl font-extrabold">{naira(st.week_kobo * w)}</span>
            </button>
          ))}
        </div>
      ) : <p className="text-sm opacity-70">The store owner buys Featured spots.</p>}
      {ready && !st.full && st.spots_left <= 3 && <p className="font-tech text-[11px] uppercase text-signal">{st.spots_left} spot{st.spots_left === 1 ? '' : 's'} left</p>}
      <p className="text-xs opacity-70">{busy ? 'Opening the payment page…' : 'Pay by card or bank transfer. It starts as soon as the payment lands and is not refundable once it has started.'}</p>
      {msg && <p role="status" className="font-tech text-xs">{msg}</p>}
    </section>
  );
}
