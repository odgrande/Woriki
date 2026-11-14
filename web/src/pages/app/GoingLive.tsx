import { useEffect, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { Check, Circle, Power } from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { useMerchant, type Merchant, type StoreMode } from '../../lib/merchant';

// Going live, from the seller's side: the Live switch, where Woriki's review
// stands, and how complete the store is. The database decides what buyers
// can do (store_ready); this only explains it and offers the next step.

const MODES: { v: StoreMode; label: string; body: string; buyers: string }[] = [
  { v: 'live', label: 'Live', body: 'Buyers can shop and pay.', buyers: 'your store' },
  { v: 'maintenance', label: 'Maintenance', body: 'Fixing or changing things.', buyers: '“Back soon”' },
  { v: 'coming_soon', label: 'Coming soon', body: 'Getting ready to launch.', buyers: '“Coming soon”' },
  { v: 'restocking', label: 'Restocking', body: 'New stock on the way.', buyers: '“Restocking”' },
];
export const modeLabel = (m?: StoreMode) => MODES.find((x) => x.v === (m ?? 'live'))?.label ?? 'Live';

/** Everything the meter and the strip need, loaded once per page. */
export function useSetup(current: Merchant | null) {
  const location = useLocation();
  const [s, setS] = useState<{ products: number; logo: boolean; tagline: boolean; socials: boolean; location: boolean; verified: boolean } | null>(null);
  useEffect(() => {
    if (!current || !supabase) return;
    let gone = false;
    Promise.all([
      supabase.from('products').select('id', { count: 'exact', head: true }).eq('merchant_id', current.id).eq('is_active', true).is('archived_at', null),
      supabase.rpc('storefront_merchant', { p_merchant_slug: current.slug }),
    ]).then(([p, h]) => {
      if (gone) return;
      const head = (h.data as { logo_path: string | null; tagline: string | null; socials: Record<string, string> | null; locations: unknown[]; verified: boolean }[] | null)?.[0];
      setS({
        products: p.count ?? 0, logo: Boolean(head?.logo_path), tagline: Boolean(head?.tagline?.trim()),
        socials: Object.values(head?.socials ?? {}).some(Boolean), location: (head?.locations?.length ?? 0) > 0, verified: Boolean(head?.verified),
      });
    });
    return () => { gone = true; };
  }, [current, location.pathname]);
  if (!current || !s) return null;
  const items = [
    { label: 'Store name and link', done: true, to: '/app/settings' },
    { label: 'WhatsApp number', done: Boolean(current.whatsapp_phone), to: '/app/settings', need: true },
    { label: 'Town you send from', done: Boolean(current.city?.trim()), to: '/app/settings', need: true },
    { label: 'Where buyers pay you (bank details)', done: Boolean(current.pay_note), to: '/app/settings#pay-to', need: true },
    { label: `3 products on sale${s.products < 3 ? ` (${s.products} of 3)` : ''}`, done: s.products >= 3, to: '/app/switch', need: true },
    { label: 'Logo', done: s.logo, to: '/app/settings' },
    { label: 'A line about your store', done: s.tagline, to: '/app/grow' },
    { label: 'A social account (Instagram, TikTok…)', done: s.socials, to: '/app/settings' },
    { label: 'Your shop or pickup point', done: s.location, to: '/app/settings' },
    // Card payments (Bachs identity check) are optional now, in Advanced: not a step every shop must finish.
    // A finished store opens at once; Woriki reviews it afterwards. Only a declined store is closed.
    { label: current.approval === 'declined' ? 'Not approved by Woriki (see why above)' : 'Open to buyers', done: current.approval !== 'declined', to: null },
  ];
  const finished = items.filter((i) => i.need).every((i) => i.done);
  return { items, finished, percent: Math.round((items.filter((i) => i.done).length / items.length) * 100) };
}

/** The meter: one bar, the percentage, and every step with a link to do it. */
export function Completion({ compact = false }: { compact?: boolean }) {
  const { current } = useMerchant();
  const setup = useSetup(current);
  if (!setup) return null;
  const next = setup.items.find((i) => !i.done && i.to);
  if (compact) {
    if (setup.percent === 100) return null;
    return (
      <div className="border-beam-b px-5 lg:px-8 py-4 grid sm:grid-cols-[auto_1fr_auto] items-center gap-3">
        <span className="font-extrabold uppercase text-sm">Store {setup.percent}% complete</span>
        <Bar percent={setup.percent} />
        {next && <Link to={next.to!} className="label text-[10px] underline">Next: {next.label}</Link>}
      </div>
    );
  }
  return (
    <section className="border-beam bg-paper p-5 grid gap-4" aria-label="Store completion">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <h2 className="font-extrabold uppercase tracking-tight text-lg">Your store is {setup.percent}% complete</h2>
        <span className="font-tech text-[10px] uppercase opacity-60">The first five are needed to sell</span>
      </div>
      <Bar percent={setup.percent} />
      <ul className="grid sm:grid-cols-2 gap-x-6 gap-y-2">
        {setup.items.map((i) => (
          <li key={i.label} className="flex items-center gap-2 text-sm">
            {i.done ? <Check className="w-4 h-4 text-signal shrink-0" /> : <Circle className="w-4 h-4 opacity-40 shrink-0" />}
            {!i.done && i.to ? <Link to={i.to} className="underline">{i.label}</Link> : <span className={i.done ? 'font-semibold' : 'opacity-70'}>{i.label}</span>}
          </li>
        ))}
      </ul>
    </section>
  );
}

function Bar({ percent }: { percent: number }) {
  return (
    <div className="h-3 bg-ink/15 border-2 border-ink" role="progressbar" aria-valuenow={percent} aria-valuemin={0} aria-valuemax={100} aria-label="Store completion">
      <div className="h-full bg-signal transition-[width] duration-500" style={{ width: `${percent}%` }} />
    </div>
  );
}

/**
 * The strip on every dashboard page once the store is finished: waiting for
 * Woriki, not approved (with the reason), or switched off, with one-tap Go live.
 * (FinishStore covers the store that is not finished yet.)
 */
export function GoingLiveStrip() {
  const { current, reload } = useMerchant();
  const setup = useSetup(current);
  const [busy, setBusy] = useState(false);
  if (!current || !setup || !setup.finished || current.adminView) return null;
  const owner = current.role === 'owner';
  if (current.approval === 'declined') {
    return (
      <div className="border-beam-b bg-signal text-white px-5 lg:px-8 py-3 grid gap-1">
        <p className="font-extrabold uppercase">Not approved yet</p>
        <p className="text-sm">Reason: {current.approval_note ?? 'not given'}. Fix it, then write to <a href="mailto:support@woriki.app" className="underline font-bold">support@woriki.app</a> and we will look again. Your store and products are all still here.</p>
      </div>
    );
  }
  if (current.approval === 'pending') {
    return (
      <div className="border-beam-b bg-ink text-concrete px-5 lg:px-8 py-3 flex flex-wrap items-center gap-x-4 gap-y-1">
        <span className="font-extrabold uppercase flex items-center gap-2"><span className="w-2.5 h-2.5 rounded-full bg-emerald-500" aria-hidden /> Your store is open</span>
        <span className="text-sm opacity-80 flex-1 min-w-[220px]">Buyers can see your store and order now: share your link. Woriki also looks at every new store, and emails you if anything needs fixing.</span>
      </div>
    );
  }
  if ((current.store_mode ?? 'live') !== 'live') {
    const m = MODES.find((x) => x.v === current.store_mode)!;
    return (
      <div className="border-beam-b bg-[#F5B800] text-black px-5 lg:px-8 py-3 flex flex-wrap items-center gap-x-4 gap-y-2">
        <span className="font-extrabold uppercase flex items-center gap-2"><Power className="w-4 h-4" /> Store switched off · {m.label}</span>
        <span className="text-sm flex-1 min-w-[220px]">Buyers see {m.buyers}{current.mode_note ? ` with your note “${current.mode_note}”` : ''}. Checkout and Market are closed until you go live.</span>
        {owner && <button disabled={busy} onClick={async () => {
          if (!supabase) return;
          setBusy(true);
          await supabase.from('merchants').update({ store_mode: 'live', mode_note: null, mode_until: null }).eq('id', current.id);
          setBusy(false); reload();
        }} className="bg-black text-white px-4 h-9 label text-[10px] hover:bg-white hover:text-black disabled:opacity-60">{busy ? 'Switching…' : 'Go live'}</button>}
      </div>
    );
  }
  return null;
}

/** Settings: the Live switch. */
export function LiveSwitch() {
  const { current, reload } = useMerchant();
  const [picking, setPicking] = useState(false);
  const [note, setNote] = useState('');
  const [until, setUntil] = useState('');
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState<string | null>(null);
  useEffect(() => { setNote(current?.mode_note ?? ''); setUntil(current?.mode_until ?? ''); }, [current?.mode_note, current?.mode_until]);
  useEffect(() => { if (!saved) return; const id = window.setTimeout(() => setSaved(null), 4000); return () => window.clearTimeout(id); }, [saved]);
  if (!current) return null;
  const owner = current.role === 'owner';
  const mode = current.store_mode ?? 'live';
  const live = mode === 'live';
  const today = new Date().toISOString().slice(0, 10);
  const m = MODES.find((x) => x.v === mode)!;

  // Every tap saves at once; the switch shows what the store really is now.
  async function save(next: StoreMode, extra?: { mode_note: string | null; mode_until: string | null }) {
    if (!supabase || !current) return;
    setBusy(true);
    const { error } = await supabase.from('merchants').update({
      store_mode: next, mode_note: next === 'live' ? null : extra?.mode_note ?? current.mode_note ?? null, mode_until: next === 'live' ? null : extra?.mode_until ?? current.mode_until ?? null,
    }).eq('id', current.id);
    await reload();
    setBusy(false);
    setSaved(error ? 'That did not save. Check your connection and tap again.' : next === 'live' ? 'Saved: your store is live.' : `Saved: switched off · buyers see ${MODES.find((x) => x.v === next)!.buyers}.`);
    if (!error) setPicking(false);
  }

  return (
    <section id="status" className="grid gap-4 scroll-mt-24">
      <div>
        <h2 className="text-xl font-extrabold uppercase tracking-tight flex items-center gap-2"><Power className="w-5 h-5" /> Live switch</h2>
        <p className="text-sm opacity-70">Switch your store off for a while and buyers see a tidy page instead, with your note and the day you are back. Your dashboard, stock and WhatsApp orders keep working.</p>
      </div>

      {/* The switch: its look is the store's real state, saved the moment it is tapped. */}
      <div className={`border-2 border-ink p-4 flex flex-wrap items-center gap-4 ${live ? 'bg-paper' : 'bg-[#F5B800] text-black'}`}>
        <button type="button" role="switch" aria-checked={live} disabled={!owner || busy}
          onClick={() => (live ? setPicking(!picking) : save('live'))}
          aria-label={live ? 'Store is live. Tap to switch it off' : 'Store is off. Tap to go live'}
          className={`relative w-[84px] h-11 border-2 border-ink shrink-0 transition-colors disabled:opacity-60 ${live ? 'bg-[#22C55E]' : 'bg-ink/20'}`}>
          <span className={`absolute top-1 w-8 h-[30px] bg-ink transition-all ${live ? 'left-[44px]' : 'left-1'}`} aria-hidden />
        </button>
        <div className="min-w-0 flex-1">
          <p className="font-extrabold uppercase text-lg leading-tight">{busy ? 'Saving…' : live ? 'Live' : `Off · ${m.label}`}</p>
          <p className="text-sm opacity-80">{live
            ? current.approval === 'approved' ? 'Buyers can shop and pay.' : 'Set to live: buyers can shop once Woriki approves your store.'
            : `Buyers see ${m.buyers}${current.mode_note ? ` with “${current.mode_note}”` : ''}${current.mode_until ? `, back on ${new Date(`${current.mode_until}T12:00:00`).toLocaleDateString('en-NG', { day: 'numeric', month: 'short' })}` : ''}.`}</p>
        </div>
        {!live && owner && <button type="button" disabled={busy} onClick={() => save('live')} className="bg-ink text-concrete px-5 py-3 label hover:bg-signal disabled:opacity-60">Go live</button>}
      </div>
      {saved && <p role="status" className={`font-tech text-xs uppercase ${saved.startsWith('That') ? 'text-signal' : ''}`}>✓ {saved}</p>}

      {/* Switching off: pick why. Each choice saves straight away; the note and date are optional. */}
      {owner && (picking || !live) && (
        <div className="grid gap-3 border-2 border-ink p-4">
          <p className="font-bold text-sm">{live ? 'Why are you switching off? Tap one: it saves at once.' : 'Change what buyers see while you are off:'}</p>
          <div className="grid sm:grid-cols-3 gap-0.5 bg-ink border-2 border-ink" role="radiogroup" aria-label="Off mode">
            {MODES.filter((x) => x.v !== 'live').map((x) => (
              <button key={x.v} type="button" role="radio" aria-checked={mode === x.v} disabled={busy}
                onClick={() => save(x.v, { mode_note: note.trim() || null, mode_until: until || null })}
                className={`text-left p-3 grid gap-0.5 disabled:opacity-60 ${mode === x.v ? 'bg-ink text-concrete' : 'bg-concrete hover:bg-paper'}`}>
                <span className="font-extrabold uppercase text-sm">{x.label}</span>
                <span className="text-xs opacity-80">{x.body}</span>
                <span className="font-tech text-[9px] uppercase opacity-60">Buyers see {x.buyers}</span>
              </button>
            ))}
          </div>
          <div className="grid sm:grid-cols-[1fr_180px_auto] gap-2 items-end">
            <label className="grid gap-1"><span className="label text-[10px]">Note for buyers (optional)</span>
              <input value={note} onChange={(e) => setNote(e.target.value)} maxLength={160} placeholder="New Ankara prints arriving Friday" className="field" /></label>
            <label className="grid gap-1"><span className="label text-[10px]">Back on (optional)</span>
              <input type="date" min={today} value={until} onChange={(e) => setUntil(e.target.value)} className="field" /></label>
            {!live && <button type="button" disabled={busy} onClick={() => save(mode, { mode_note: note.trim() || null, mode_until: until || null })} className="btn">Save note</button>}
          </div>
          {live && <p className="text-xs opacity-60">Changed your mind? Tap the switch again to stay live.</p>}
        </div>
      )}
      {!owner && <p className="text-sm opacity-70">Only the store owner can switch the store on and off.</p>}
    </section>
  );
}
