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
    verify_to_list: 'Woriki Market lists verified stores only. Verify your identity in Verify & get paid, or email support@woriki.app and Woriki will verify you.',
    free_product_limit: 'Free has 15 products on sale. Hide one you sell less, or go Pro for no limit.',
    free_featured_limit: 'Free has 1 featured product. Unfeature the other one, or go Pro for up to 8.',
    featured_limit: 'You can feature up to 8 products. Unfeature one first.',
    free_bundle_limit: 'Free has 1 bundle on sale. Switch the other off, or go Pro for unlimited bundles.',
    free_one_social: 'Free shows your WhatsApp and one social account. Go Pro to add the others.',
    pro_only_staff: 'Staff accounts come with Pro (up to 5). Try Pro free for 3 days in Market & Pro.',
    staff_limit: 'Pro has up to 5 staff. Remove one, or talk to us about Enterprise.',
  };
  if (!message) return 'Something went wrong. Try again.';
  return map[message] ?? (message.includes('duplicate key') ? 'That already exists.' : 'Something went wrong. Try again.');
}
