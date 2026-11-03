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

export async function signOut(client: SupabaseClient | null = supabase, scope: 'global' | 'local' | 'others' = 'global') {
  await client?.auth.signOut({ scope });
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
    needs_authenticator: 'This needs your authenticator code. Set it up or type it in Settings → Sign-in security, then try again.',
    authenticator_cooling: 'For your safety, payment details and bank accounts cannot change for 72 hours after a new authenticator is set up. Try again after that, or email support@woriki.app.',
    phone_belongs_to_another_account: 'That phone number is linked to another account. Use your own number.',
    insufficient_stock: 'Not enough stock left for one of the items.',
    invalid_quantity: 'One of the quantities is not valid.',
    invalid_status_change: 'That step cannot be done yet.',
    signups_closed: 'New stores are paused for a short while. Please try again soon.',
    account_blocked: 'Your account is on hold. Email Woriki to sort it out.',
    confirm_mismatch: 'That does not match. Type it exactly as shown.',
    open_orders: 'Some buyers have paid and are still waiting (or are due a refund). Finish those orders first.',
    woriki_closing: 'Woriki is closing this store. Write to support@woriki.app if you think it is a mistake.',
    reason_required: 'Write a reason first.',
    is_admin: 'A founder’s account cannot be deleted from Woriki Control.',
    not_deleting: 'This is not being deleted any more. Refresh the page.',
    money_held: 'Woriki still holds money for this store. Withdraw it first from Verify & get paid (orders delivered in the last 2 days clear soon).',
    owner_only: 'Only a store owner can do that.',
    no_bank: 'Add the bank account to send your money to first.',
    bank_waiting: 'For your safety, a new bank account can receive money 48 hours after it is added.',
    payout_open: 'A withdrawal is already with Woriki. Wait for it, or cancel it first.',
    payout_on_hold: 'Withdrawals are paused while Woriki looks into a report about this store. Email support@woriki.app.',
    bad_amount: 'Type a whole naira amount, at least ₦1,000 and no more than what is ready.',
    bad_account_number: 'Account numbers have 10 digits.',
    bad_bank: 'Choose your bank.',
    bad_account_name: 'Type the account name as your bank shows it.',
    not_open: 'That withdrawal is not waiting any more. Refresh the page.',
    transfer_ref_required: 'Paste the bank transfer reference first.',
    free_message_limit: 'Free starts 20 new conversations a month, and you have used them. Replies stay free. Go Pro to message as many buyers as you like.',
    no_buyer_email: 'This buyer gave no email, so they cannot get messages. Use WhatsApp.',
    too_many_messages: 'That is a lot of messages in a short time. Wait a little, then send again.',
    store_on_hold: 'Your store is on hold, so it cannot send messages. Email support@woriki.app.',
    thread_not_found: 'That conversation is not here any more. Refresh the page.',
    name_mismatch: 'That account is not in your store’s name or your registered business name. Payouts go only to the business’s own account.',
    cac_required: 'Add your CAC registration number (BN or RC): this account name looks like a person’s, not a business’s.',
    business_number_required: 'Add the CAC number (BN or RC) of your registered business.',
    bad_business_number: 'CAC numbers look like BN 3456789 or RC 1029807.',
    bank_in_use: 'This account is already used by a store with a different owner. Use your own business account.',
    too_many_bank_changes: 'You have changed the bank account 3 times in 30 days. Email support@woriki.app if you need to change it again.',
    too_many_codes: 'Too many codes in the last hour. Wait a little, then try again.',
    too_many_lookups: 'Too many bank lookups for this store. Try again in an hour.',
    bank_not_approved: 'Woriki has not approved this bank account yet.',
    bank_name_unknown: 'The bank did not give a name for this account. Check the number and the bank.',
    bank_lookup_failed: 'We could not check that account with the bank. Check the number and the bank, then try again.',
    bank_changed: 'The store changed its bank account after asking. Decline this one and let them ask again.',
    no_email: 'Your account has no email address for the code. Email support@woriki.app.',
    already_flagged: 'You already flagged this buyer for this order. Woriki is looking at it.',
    already_checking: 'Woriki is already checking the courier for this order.',
    no_courier_to_check: 'Only orders with a booked courier that are not delivered yet can be checked.',
    say_more: 'Tell us a little more: at least a sentence about what happened.',
    too_many_reports: 'Too many reports from here in a short time. Wait an hour, or email support@woriki.app.',
    which_store: 'Type the store’s name or paste its link.',
    bad_email: 'That email address does not look right.',
    bad_reason: 'Choose what happened.',
    not_eligible: 'Your store cannot bid for the Throne yet: it needs to be verified, open, with 5 delivered orders, and not crowned two weeks running.',
    not_your_market: 'You can bid only in your own market or city. Change it in Store settings.',
    bid_too_low: 'That bid is below the minimum. Bids are in whole naira.',
    raise_only: 'You can only raise your bid. Enter more than your last bid.',
    bidding_closed: 'Bidding for next week closed on Sunday at 8pm. Bidding for the week after opens on Monday.',
    throne_closed: 'The Throne is paused by Woriki for now.',
    verify_to_list: 'Woriki Market lists verified stores only. Verify your identity in Verify & get paid, or email support@woriki.app and Woriki will verify you.',
    free_product_limit: 'Free has 15 products on sale. Hide one you sell less, or go Pro for no limit.',
    free_featured_limit: 'Free has 1 featured product. Unfeature the other one, or go Pro for up to 8.',
    featured_limit: 'You can feature up to 8 products. Unfeature one first.',
    free_bundle_limit: 'Free has 1 bundle on sale. Switch the other off, or go Pro for unlimited bundles.',
    free_one_social: 'Free shows your WhatsApp and one social account. Go Pro to add the others.',
    pro_only_staff: 'Staff accounts come with Pro (you plus 2 staff). Try Pro free for 30 days in Market & Pro.',
    staff_limit: 'Pro has you plus 2 staff. Remove one, or talk to us about Enterprise for more.',
  };
  if (!message) return 'Something went wrong. Try again.';
  return map[message] ?? (message.includes('duplicate key') ? 'That already exists.' : 'Something went wrong. Try again.');
}
