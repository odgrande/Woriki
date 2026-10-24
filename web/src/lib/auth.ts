import { useEffect, useState } from 'react';
import type { Session, SupabaseClient } from '@supabase/supabase-js';
import { buyer, supabase } from './supabase';

/** undefined while loading, null when signed out. The seller side unless told otherwise. */
export function useSession(client: SupabaseClient | null = supabase): Session | null | undefined {
  const [session, setSession] = useState<Session | null | undefined>(undefined);
  useEffect(() => {
    if (!client) { setSession(null); return; }
    client.auth.getSession().then(({ data }) => setSession(data.session));
    const { data: sub } = client.auth.onAuthStateChange((_e, s) => setSession(s));
    return () => sub.subscription.unsubscribe();
  }, [client]);
  return session;
}

/** A shopper's own sign-in (stores, checkout, /me): never the seller's. */
export const useBuyerSession = () => useSession(buyer);

export async function signOut(client: SupabaseClient | null = supabase) {
  await client?.auth.signOut();
}

/** Database error codes to sentences a merchant can act on. */
export function friendlyError(message: string | undefined): string {
  const map: Record<string, string> = {
    slug_taken: 'That store link is taken. Try another.',
    invalid_slug: 'Store links use small letters, numbers and dashes, 3 to 40 characters.',
    invalid_name: 'Enter your business name.',
    too_many_stores: 'You can own up to 3 stores.',
    one_free_listing: 'On Free, one of your stores can be on Woriki Market. Unlist the other one, or move this store to Pro to list both.',
    sign_in_required: 'Please sign in first.',
    phone_belongs_to_another_account: 'That phone number is linked to another account. Use your own number.',
    insufficient_stock: 'Not enough stock left for one of the items.',
    invalid_quantity: 'One of the quantities is not valid.',
    invalid_status_change: 'That step cannot be done yet.',
    signups_closed: 'New stores are paused for a short while. Please try again soon.',
    account_blocked: 'Your account is on hold. Email Woriki to sort it out.',
  };
  if (!message) return 'Something went wrong. Try again.';
  return map[message] ?? (message.includes('duplicate key') ? 'That already exists.' : 'Something went wrong. Try again.');
}
