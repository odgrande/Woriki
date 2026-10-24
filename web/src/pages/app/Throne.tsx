import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Check, Crown, X } from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { useMerchant } from '../../lib/merchant';
import { friendlyError } from '../../lib/auth';
import { naira } from '../../lib/money';

type Eligibility = {
  ok: boolean; clean?: boolean; verified: boolean; open: boolean; delivered: number; enough_deliveries: boolean; rested: boolean;
  markets: string[]; min_bid_kobo: number; week: string; closes: string;
};
type Board = { market: string; top_bid_kobo: number | null; bidders: number; min_bid_kobo: number; closes: string };
type Bid = { id: string; market: string; week_start: string; amount_kobo: number; status: string; won_at: string | null };

const day = (d: string) => new Date(`${d}T12:00:00`).toLocaleDateString('en-NG', { weekday: 'short', day: 'numeric', month: 'short' });
const weekOf = (monday: string) => {
  const sun = new Date(`${monday}T12:00:00`); sun.setDate(sun.getDate() + 6);
  return `${day(monday)} to ${sun.toLocaleDateString('en-NG', { weekday: 'short', day: 'numeric', month: 'short' })}`;
};
const closesAt = (iso: string) => new Date(iso).toLocaleString('en-NG', { weekday: 'long', hour: 'numeric', minute: '2-digit', timeZone: 'Africa/Lagos' });

/** The Throne: bid for next week's sponsored crown spot in your market on Woriki Market. */
export default function Throne({ owner }: { owner: boolean }) {
  const { current } = useMerchant();
  const [e, setE] = useState<Eligibility | null>(null);
  const [market, setMarket] = useState('');
  const [board, setBoard] = useState<Board | null>(null);
  const [bids, setBids] = useState<Bid[]>([]);
  const [amount, setAmount] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!current || !supabase) return;
    const [el, mine] = await Promise.all([
      supabase.rpc('throne_eligibility', { p_merchant: current.id }),
      supabase.from('throne_bids').select('id, market, week_start, amount_kobo, status, won_at').eq('merchant_id', current.id).order('week_start', { ascending: false }).limit(12),
    ]);
    const x = el.data as Eligibility | null;
    setE(x);
    setBids((mine.data ?? []) as Bid[]);
    setMarket((m) => m || x?.markets[0] || '');
  }, [current]);
  useEffect(() => { load(); }, [load]);
  useEffect(() => {
    if (!market || !supabase) return;
    supabase.rpc('throne_board', { p_market: market }).then(({ data }) => setBoard(data as Board));
  }, [market, bids]);
  // Arriving from the "You won" email or back from paying: come straight here.
  useEffect(() => {
    if (e && window.location.hash === '#throne') document.getElementById('throne')?.scrollIntoView({ block: 'start' });
    if (new URLSearchParams(window.location.search).get('throne') === 'paid') setMsg('Payment received. Your crown shows on Woriki Market from Monday.');
  }, [e]);
  if (!current || !e) return null;

  const mine = bids.find((b) => b.market === market && b.week_start === e.week && b.status === 'open');
  const won = bids.find((b) => b.status === 'won');
  const crowned = bids.filter((b) => b.status === 'paid' && new Date(`${b.week_start}T00:00:00`).getTime() + 7 * 864e5 > Date.now());
  const floor = Math.max(e.min_bid_kobo, (board?.top_bid_kobo ?? 0) + 100000, (mine?.amount_kobo ?? 0) + 100000);
  const closed = new Date(e.closes) <= new Date();

  async function bid(ev: FormEvent) {
    ev.preventDefault();
    const kobo = Math.round(Number(amount.replace(/[^0-9]/g, '')) * 100);
    setBusy(true); setMsg(null);
    const { data, error } = await supabase!.rpc('place_throne_bid', { p_merchant: current!.id, p_market: market, p_amount_kobo: kobo });
    setBusy(false);
    if (error) { setMsg(friendlyError(error.message)); return; }
    const r = data as { leading: boolean; top_bid_kobo: number };
    setMsg(r.leading ? `Bid placed: ${naira(kobo)}. You are leading in ${market}. Bidding closes ${closesAt(e!.closes)}.` : `Bid placed: ${naira(kobo)}. Another store is higher at ${naira(r.top_bid_kobo)}. Raise it to lead.`);
    setAmount('');
    load();
  }

  async function pay(b: Bid) {
    setBusy(true); setMsg(null);
    const { data, error } = await supabase!.functions.invoke('billing', { body: { throne_bid_id: b.id } });
    if (error || !data?.checkout_url) {
      let m = 'Could not open the payment page. Try again.';
      try { const body = await (error as { context?: Response }).context?.json(); if (body?.error) m = body.error; } catch { /* keep */ }
      setBusy(false); setMsg(m); return;
    }
    window.location.href = data.checkout_url;
  }

  const checks: [boolean, string][] = [
    [e.verified, 'Verified store'],
    [e.open, 'Store open and finished'],
    [e.enough_deliveries, `5 delivered orders (${e.delivered} so far)`],
    [e.rested, 'Not crowned two weeks running'],
    ...(e.clean === false ? [[false, 'No fraud review open with Woriki'] as [boolean, string]] : []),
  ];
  return (
    <section id="throne" className="p-5 lg:p-8 max-w-3xl grid gap-4 border-beam-b scroll-mt-20">
      <div>
        <h2 className="text-xl font-extrabold uppercase tracking-tight flex items-center gap-2"><Crown className="w-5 h-5 text-signal" /> The Throne</h2>
        <p className="text-sm opacity-70 max-w-[62ch]">One crown spot per market, at the very top of Woriki Market for a whole week, labelled “Sponsored”. Stores bid for next week; the highest bid when bidding closes on Sunday at 8pm wins. You pay only if you win.</p>
      </div>

      {won && (
        <div className="border-2 border-signal bg-paper p-4 grid gap-2">
          <p className="font-extrabold uppercase tracking-tight">You won the Throne in {won.market}</p>
          <p className="text-sm">Pay {naira(won.amount_kobo)} within 24 hours of winning to wear the crown for the week of {weekOf(won.week_start)}. Unpaid, the crown lapses and nobody takes it that week.</p>
          {owner ? <button disabled={busy} onClick={() => pay(won)} className="justify-self-start bg-signal text-white px-6 py-3 font-bold uppercase hover:bg-ink disabled:opacity-60">{busy ? 'Opening…' : `Pay ${naira(won.amount_kobo)}`}</button>
            : <p className="text-sm opacity-70">The store owner pays for the Throne.</p>}
        </div>
      )}
      {crowned.map((b) => (
        <p key={b.id} className="border-2 border-ink bg-ink text-concrete px-4 py-3 font-tech text-[11px] uppercase">👑 Your crown in {b.market} · week of {weekOf(b.week_start)}</p>
      ))}

      <ul className="grid sm:grid-cols-2 gap-1 text-sm">
        {checks.map(([ok, label]) => (
          <li key={label} className="flex items-center gap-2">{ok ? <Check className="w-4 h-4 text-emerald-700" /> : <X className="w-4 h-4 text-signal" />} {label}</li>
        ))}
      </ul>

      {e.markets.length === 0 ? (
        <p className="text-sm">Add your market or city in Store settings to bid in it.</p>
      ) : (
        <div className="grid gap-3 border-beam bg-paper p-4">
          <div className="flex flex-wrap items-center gap-3">
            <label className="grid gap-1"><span className="label text-[10px]">Market</span>
              <select value={market} onChange={(ev) => setMarket(ev.target.value)} className="border-beam bg-concrete px-3 py-2 font-tech text-sm">
                {e.markets.map((m) => <option key={m}>{m}</option>)}
              </select></label>
            <p className="font-tech text-[11px] uppercase">Week of {weekOf(e.week)}</p>
          </div>
          <dl className="grid grid-cols-3 gap-0.5 bg-ink border-2 border-ink">
            {[['Top bid', board?.top_bid_kobo ? naira(board.top_bid_kobo) : 'None yet'], ['Stores bidding', String(board?.bidders ?? 0)], ['Your bid', mine ? naira(mine.amount_kobo) : '—']].map(([k, v]) => (
              <div key={k} className="bg-concrete p-3"><dt className="font-tech text-[9px] uppercase opacity-60">{k}</dt><dd className="text-lg font-extrabold tracking-tight">{v}</dd></div>
            ))}
          </dl>
          {closed ? <p className="text-sm">Bidding for this week has closed. Bidding for the week after opens on Monday.</p>
            : owner && e.ok ? (
            <form onSubmit={bid} className="flex flex-wrap gap-2 items-end">
              <label className="grid gap-1 flex-1 min-w-[180px]"><span className="label text-[10px]">Your bid, in naira (at least {naira(floor)} to lead)</span>
                <input inputMode="numeric" value={amount} onChange={(ev) => setAmount(ev.target.value.replace(/[^0-9,]/g, ''))} placeholder={String(floor / 100)}
                  className="border-beam bg-concrete px-3 py-2.5 font-tech text-sm w-full" /></label>
              <button disabled={busy || !amount} className="bg-ink text-concrete px-5 py-3 label hover:bg-signal hover:text-white disabled:opacity-50">{busy ? 'Saving…' : mine ? 'Raise my bid' : 'Place bid'}</button>
            </form>
          ) : !owner ? <p className="text-sm opacity-70">The store owner bids for the Throne.</p>
            : <p className="text-sm">Tick everything above to bid. The minimum bid is {naira(e.min_bid_kobo)}.</p>}
          <p className="text-xs opacity-70">Bidding closes {closesAt(e.closes)} (Lagos time). You can raise a bid, not lower or cancel it. Minimum {naira(e.min_bid_kobo)}.</p>
        </div>
      )}
      {msg && <p role="status" className="font-tech text-xs">{msg}</p>}
      <details className="text-sm">
        <summary className="label text-[11px] cursor-pointer">The rules</summary>
        <ul className="list-disc pl-5 grid gap-1 mt-2 opacity-80">
          <li>One crown per market per week, Monday 12am to Sunday 11:59pm, Lagos time. It is an advert and always shows “Sponsored”.</li>
          <li>The highest bid from a store that still qualifies when bidding closes wins. Other stores see the top amount and how many are bidding, never who.</li>
          <li>The winner has 24 hours to pay by card or bank transfer. Payment is not refundable once your crown has started showing.</li>
          <li>A store can wear the crown at most two weeks in a row, then rests a week so others get a turn.</li>
          <li>Woriki may remove a crown, with a refund for the days not shown, if the store breaks the seller rules or is suspended.</li>
          <li>The <b>Spotlight</b> is separate and free: each Monday Woriki puts the store that grew the most last week in the spotlight. Nobody can pay for it.</li>
        </ul>
      </details>
    </section>
  );
}
