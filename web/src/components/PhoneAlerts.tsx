import { useEffect, useState } from 'react';
import { BellRing } from 'lucide-react';
import type { SupabaseClient } from '@supabase/supabase-js';
import { pushState, sellerAlertsKey, sendTestAlert, turnOffAlerts, turnOnOrderAlerts, turnOnSellerAlerts, type PushState } from '../lib/push';

// Phone alerts. Which kind this phone said yes to is remembered on the phone:
// one browser has one push address for its seller alerts and any orders it follows.
const mark = (k: string, on: boolean) => { try { if (on) localStorage.setItem(k, '1'); else localStorage.removeItem(k); } catch { /* storage blocked */ } };
const marked = (k: string) => { try { return localStorage.getItem(k) === '1'; } catch { return false; } };

function useAlerts(key: string) {
  const [state, setState] = useState<PushState | null>(null);
  const [on, setOn] = useState(false);
  useEffect(() => { pushState().then((s) => { setState(s); setOn(s === 'on' && marked(key)); }).catch(() => setState('unsupported')); }, [key]);
  return { state, on, setOn, setState };
}

/** Settings: this seller's phone. Free gets new orders; Pro adds the rest. */
export function SellerPhoneAlerts({ client, pro, userId }: { client: SupabaseClient; pro: boolean; userId: string }) {
  // Per person: two sellers sharing a phone each turn their own alerts on.
  const KEY = sellerAlertsKey(userId);
  const { state, on, setOn, setState } = useAlerts(KEY);
  const [busy, setBusy] = useState(false);
  // Asked once, when turning alerts on: buyers' names and amounts show on this phone's lock screen.
  const [own, setOwn] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const flip = async () => {
    setBusy(true); setMsg(null);
    try {
      if (on) { await turnOffAlerts(client); mark(KEY, false); setOn(false); setMsg('Alerts are off on this phone.'); }
      else { await turnOnSellerAlerts(client); mark(KEY, true); setOn(true); setMsg('Done. Your next order will show on this phone.'); }
    } catch (e) {
      if ((e as Error).message === 'blocked') setState('blocked');
      else setMsg('Could not change alerts. Check your connection and try again.');
    }
    setBusy(false);
  };
  return (
    <section className="p-5 lg:p-8 max-w-2xl grid gap-4 border-beam-t">
      <div>
        <h2 className="text-xl font-extrabold uppercase tracking-tight flex items-center gap-2"><BellRing className="w-5 h-5" /> Phone alerts</h2>
        <p className="text-sm opacity-70">A pop-up on this phone the moment something happens, like a WhatsApp message, even with Woriki closed. Free, and your emails keep coming too.</p>
      </div>
      <ul className="grid gap-1 text-sm">
        <li>✓ New orders <span className="font-tech text-[10px] uppercase opacity-60">every plan</span></li>
        <li className={pro ? '' : 'opacity-50'}>{pro ? '✓' : '·'} Low stock, wholesaler requests and buyer replies <span className="font-tech text-[10px] uppercase opacity-60">Pro</span></li>
        <li className={pro ? '' : 'opacity-50'}>{pro ? '✓' : '·'} Your buyers can get alerts for their order: paid, on the way, delivered <span className="font-tech text-[10px] uppercase opacity-60">Pro</span></li>
      </ul>
      {state === 'ios-home-screen' && <p className="text-sm border-2 border-ink p-3">On iPhone, Apple allows alerts only from the home screen: tap <b>Share</b>, then <b>Add to Home Screen</b>, open Woriki from that icon and turn alerts on there.</p>}
      {state === 'unsupported' && <p className="text-sm opacity-75">This browser cannot show alerts. Open Woriki in Chrome on Android, or from the home screen on iPhone.</p>}
      {state === 'blocked' && <p className="text-sm border-2 border-ink p-3">Alerts are blocked for Woriki on this phone. Allow notifications for woriki.app in your browser settings, then come back and tap the button.</p>}
      {!on && (state === 'off' || state === 'on') && (
        <label className="flex items-start gap-3 border-2 border-ink p-3 cursor-pointer max-w-xl">
          <input type="checkbox" checked={own} onChange={(e) => setOwn(e.target.checked)} className="mt-0.5 w-5 h-5 shrink-0 accent-[#FF3300]" />
          <span className="text-sm"><b>This is my own phone.</b> Buyers’ names and order amounts will show on its lock screen. Never use alerts on a borrowed or shared phone.</span>
        </label>
      )}
      {(state === 'on' || state === 'off' || state === 'blocked') && (
        <button type="button" onClick={flip} disabled={busy || state === 'blocked' || (!on && !own)}
          className={`justify-self-start px-6 py-3 font-bold uppercase border-2 border-ink disabled:opacity-50 ${on ? 'bg-paper hover:bg-ink hover:text-concrete' : 'bg-signal text-white hover:bg-ink'}`}>
          {busy ? 'One moment…' : on ? 'Turn off on this phone' : 'Turn on alerts on this phone'}
        </button>
      )}
      {on && <p className="font-tech text-xs uppercase">● On for this phone. Turn it on on each phone you use.</p>}
      {on && (
        <button type="button" disabled={busy} className="justify-self-start label text-[10px] underline" onClick={async () => {
          setBusy(true); setMsg(null);
          try { await sendTestAlert(client); setMsg('Sent. It pops up within a minute. Nothing after a minute? Allow notifications for woriki.app in Chrome’s site settings, and check the phone is not on Do not disturb.'); }
          catch (e) {
            const m = (e as Error).message;
            if (m.includes('not_on_here')) { setOn(false); setMsg('Alerts were off for this phone. Turn them on again above.'); }
            else setMsg(m.includes('too_many_tests') ? 'That is enough tests for now. Try again in 10 minutes.' : 'Could not send a test. Check your connection and try again.');
          }
          setBusy(false);
        }}>Send a test alert</button>
      )}
      {msg && <p role="status" className="font-tech text-xs">{msg}</p>}
    </section>
  );
}

/** Tracking page: the buyer's phone, for this order. Shown only when the store is on Pro. */
export function OrderPhoneAlerts({ client, token, tr }: { client: SupabaseClient; token: string; tr: (s: string) => string }) {
  const KEY = `woriki-alerts-order-${token}`;
  const { state, on, setOn, setState } = useAlerts(KEY);
  const [available, setAvailable] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState(false);
  useEffect(() => {
    client.rpc('push_order_available', { p_tracking_token: token }).then(({ data }) => setAvailable(data === true));
  }, [client, token]);
  if (!available || !state || state === 'unsupported') return null;
  const flip = async () => {
    setBusy(true); setErr(false);
    try {
      if (on) { await turnOffAlerts(client, token); mark(KEY, false); setOn(false); }
      else { await turnOnOrderAlerts(client, token); mark(KEY, true); setOn(true); }
    } catch (e) {
      if ((e as Error).message === 'blocked') setState('blocked'); else setErr(true);
    }
    setBusy(false);
  };
  return (
    <section className="no-print border-2 border-black p-4 mb-6 grid gap-2">
      <p className="font-bold flex items-center gap-2"><BellRing className="w-4 h-4" /> {on ? tr('Alerts are on for this order') : tr('Get updates on this phone')}</p>
      {!on && <p className="text-sm opacity-80">{tr('We tell you when your order is paid, packed, on the way and delivered, even with this page closed.')}</p>}
      {state === 'ios-home-screen' && <p className="text-sm">{tr('On iPhone: tap Share, then Add to Home Screen, open it from there and turn alerts on.')}</p>}
      {state === 'blocked' && <p className="text-sm">{tr('Alerts are blocked for this site in your browser settings.')}</p>}
      {(state === 'on' || state === 'off') && (
        <button type="button" onClick={flip} disabled={busy}
          className={`justify-self-start border-2 border-black px-5 h-11 font-bold uppercase text-sm disabled:opacity-50 ${on ? 'hover:bg-black hover:text-white' : 'bg-[var(--accent)] text-white hover:bg-black'}`}>
          {on ? tr('Turn off') : tr('Turn on alerts')}
        </button>
      )}
      {err && <p role="alert" className="text-sm font-bold">{tr('Could not turn alerts on. Try again.')}</p>}
    </section>
  );
}
