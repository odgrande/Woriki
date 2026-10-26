import { useEffect, useState } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';

/** The words next to the tick. The database keeps its own copy for the consent record. */
export const NEWS_WORDS = 'Send me Woriki news and offers by email. I can stop them any time.';

type Source = 'seller_signup' | 'buyer_signup' | 'seller_settings' | 'buyer_account';

/** Saves the choice for whoever is signed in on that client. A failure never blocks sign-up. */
export async function saveNews(client: SupabaseClient | null, yes: boolean, source: Source) {
  if (!client) return null;
  const { data, error } = await client.rpc('set_marketing_consent', { p_yes: yes, p_source: source });
  return error ? null : (data as { said_yes: boolean });
}

/** The optional tick at sign-up. Never ticked for them (NDPA: consent is a clear yes). */
export function NewsTick({ checked, onChange, className = '' }: { checked: boolean; onChange: (v: boolean) => void; className?: string }) {
  return (
    <label className={`flex items-start gap-3 cursor-pointer ${className}`}>
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} className="mt-0.5 w-5 h-5 shrink-0 accent-[var(--accent,#FF3300)]" />
      <span className="text-sm leading-snug">{NEWS_WORDS} <span className="opacity-60">(optional)</span></span>
    </label>
  );
}

/** Settings and /me: the same choice, changeable any time. */
export function NewsSetting({ client, source }: { client: SupabaseClient | null; source: 'seller_settings' | 'buyer_account' }) {
  const [on, setOn] = useState<boolean | null>(null);
  const [note, setNote] = useState<string | null>(null);
  useEffect(() => {
    client?.rpc('my_marketing_consent').then(({ data }) => setOn(Boolean((data as { said_yes?: boolean } | null)?.said_yes)));
  }, [client]);

  async function change(v: boolean) {
    setOn(v); setNote(null);
    const r = await saveNews(client, v, source);
    if (!r) { setOn(!v); setNote('That did not save. Try again.'); return; }
    setNote(v ? 'Saved. We will send news and offers now and then.' : 'Saved. No more news and offers. You still get emails about your orders and account.');
  }

  return (
    <div className="grid gap-2">
      <label className="flex items-start gap-3 border-beam bg-paper p-4 cursor-pointer">
        <input type="checkbox" disabled={on === null} checked={Boolean(on)} onChange={(e) => change(e.target.checked)} className="mt-1 w-5 h-5 shrink-0 accent-[#FF3300]" />
        <span><span className="font-bold block">Woriki news and offers by email</span>
          <span className="text-sm opacity-70">New features, offers and news from Woriki, now and then. Emails about your orders, payments and sign-in always come; this is only the extra ones.</span></span>
      </label>
      {note && <p role="status" className="font-tech text-xs">{note}</p>}
    </div>
  );
}
