import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Check, MailX } from 'lucide-react';
import PageShell from '../components/PageShell';
import { supabase } from '../lib/supabase';

/**
 * woriki.app/unsubscribe?t=...: the link in every news-and-offers email.
 * No sign-in. It waits for a tap so a mail scanner opening the link does not
 * unsubscribe anyone by itself.
 */
export default function Unsubscribe() {
  const [params] = useSearchParams();
  const token = params.get('t') ?? '';
  const valid = /^[0-9a-f]{64}$/.test(token);
  const [state, setState] = useState<'ask' | 'busy' | 'done' | 'bad'>(valid ? 'ask' : 'bad');
  const [email, setEmail] = useState('');

  async function stop() {
    if (!supabase) return;
    setState('busy');
    const { data, error } = await supabase.rpc('marketing_unsubscribe', { p_token: token });
    const r = data as { ok: boolean; email?: string } | null;
    if (error || !r?.ok) { setState('bad'); return; }
    setEmail(r.email ?? ''); setState('done');
  }

  return (
    <PageShell title="Stop news and offers." kicker="Emails from Woriki">
      <div className="grid gap-5 max-w-xl">
        {state === 'done' ? (
          <div className="border-beam bg-slab p-6 grid gap-2" role="status">
            <Check className="w-8 h-8 text-signal" aria-hidden />
            <p className="font-bold uppercase">Done. No more news and offers{email ? ` to ${email}` : ''}.</p>
            <p className="opacity-75">You still get the emails Woriki needs to work: sign-in codes and updates about your orders, payments and store. Changed your mind? Turn it back on in your store’s Settings or on <Link to="/me" className="underline">My orders</Link>.</p>
          </div>
        ) : state === 'bad' ? (
          <div className="border-beam p-6 grid gap-2" role="alert">
            <MailX className="w-8 h-8 text-signal" aria-hidden />
            <p className="font-bold uppercase">This link did not work.</p>
            <p className="opacity-75">Copy the whole link from the email, or sign in and switch off “Woriki news and offers” in your store’s Settings or on <Link to="/me" className="underline">My orders</Link>. You can also <Link to="/contact" className="underline">ask us</Link> to do it.</p>
          </div>
        ) : (
          <>
            <p className="text-lg opacity-80">Tap below and we stop sending you Woriki news and offers. Emails about your orders, payments and sign-in still come.</p>
            <button onClick={stop} disabled={state === 'busy'} className="justify-self-start bg-signal text-white px-8 py-4 font-bold uppercase hover:bg-ink disabled:opacity-60">
              {state === 'busy' ? 'Stopping…' : 'Stop news and offers'}
            </button>
          </>
        )}
      </div>
    </PageShell>
  );
}
