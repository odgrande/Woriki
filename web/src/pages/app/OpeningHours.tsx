import { useEffect, useState } from 'react';
import { Clock } from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { DAYS, MARKET, storeState, validHours, type OpenHours } from '../../lib/marketHours';

const ORDER = [1, 2, 3, 4, 5, 6, 0];   // Monday first, like a market week
const SUGGESTED: OpenHours = { days: [...MARKET.days], from: MARKET.from, to: MARKET.to };   // the market's own hours

/**
 * Settings → Opening hours (Lagos time). Woriki Market and the store page show "Open now"
 * or "Closed · opens 8:00am" from them. Buyers can still order when the store is closed.
 */
export default function OpeningHours({ merchantId, owner }: { merchantId: string; owner: boolean }) {
  const [saved, setSaved] = useState<OpenHours | null | undefined>(undefined);
  const [h, setH] = useState<OpenHours>(SUGGESTED);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  useEffect(() => {
    supabase?.from('merchants').select('open_hours').eq('id', merchantId).maybeSingle().then(({ data }) => {
      const v = (data as { open_hours: OpenHours | null } | null)?.open_hours ?? null;
      setSaved(v); if (v) setH(v);
    });
  }, [merchantId]);

  async function save(next: OpenHours | null) {
    if (next) { const bad = validHours(next); if (bad) { setMsg(bad); return; } }
    setBusy(true); setMsg(null);
    const { error } = await supabase!.from('merchants').update({ open_hours: next }).eq('id', merchantId);
    setBusy(false);
    if (error) { setMsg('Could not save. Try again.'); return; }
    setSaved(next); if (!next) setH(SUGGESTED);
    setMsg(next ? 'Saved. Woriki Market and your store now show when you are open.' : 'Removed. No opening hours show.');
  }

  const now = saved ? storeState(saved) : null;
  const toggle = (d: number) => setH({ ...h, days: h.days.includes(d) ? h.days.filter((x) => x !== d) : [...h.days, d].sort() });
  const field = 'border-2 border-ink bg-paper px-3 py-2 font-tech text-sm';
  return (
    <section id="hours" className="p-5 lg:p-8 max-w-2xl grid gap-4 border-beam-t scroll-mt-24">
      <div>
        <h2 className="text-xl font-extrabold uppercase tracking-tight flex items-center gap-2"><Clock className="w-5 h-5" aria-hidden /> Opening hours</h2>
        <p className="text-sm opacity-70">Lagos time. Buyers see “Open now” or “Closed · opens 8:00am” on Woriki Market and your store. They can still order when you are closed; you pack when you open.</p>
      </div>
      {saved !== undefined && (
        <p className="font-tech text-xs uppercase">{saved ? (now?.open ? '● Open now' : '○ Closed now') : 'Not set yet: no open or closed light shows.'}</p>
      )}
      <fieldset disabled={!owner || busy} className="grid gap-3">
        <legend className="label text-[10px] mb-2">Days</legend>
        <div className="flex flex-wrap gap-1.5">
          {ORDER.map((d) => (
            <button key={d} type="button" onClick={() => toggle(d)} aria-pressed={h.days.includes(d)}
              className={`px-3 py-2 border-2 border-ink label text-[10px] ${h.days.includes(d) ? 'bg-ink text-concrete' : 'bg-paper'}`}>{DAYS[d].slice(0, 3)}</button>
          ))}
        </div>
        <div className="flex flex-wrap items-end gap-3">
          <label className="grid gap-1"><span className="label text-[10px]">Opens</span><input type="time" value={h.from} onChange={(e) => setH({ ...h, from: e.target.value })} className={field} /></label>
          <label className="grid gap-1"><span className="label text-[10px]">Closes</span><input type="time" value={h.to} onChange={(e) => setH({ ...h, to: e.target.value })} className={field} /></label>
        </div>
      </fieldset>
      {msg && <p role="status" className="font-tech text-xs">{msg}</p>}
      {owner && (
        <div className="flex flex-wrap gap-2">
          <button type="button" disabled={busy} onClick={() => save(h)} className="btn btn-accent">{busy ? 'Saving…' : 'Save opening hours'}</button>
          {saved && <button type="button" disabled={busy} onClick={() => save(null)} className="btn">Remove</button>}
        </div>
      )}
    </section>
  );
}
