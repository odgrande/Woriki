// Woriki Control: the owners' admin. Every call is checked again in the
// database (listed admin + authenticator-app step), so nothing here is a
// security boundary on its own.
import { supabase } from './supabase';

export type Overview = Record<string, number>;
export type DayRow = { day: string; signups: number; stores: number; orders: number; paid: number; sales_kobo: number; views: number; visitors: number };
export type StoreRow = {
  id: string; slug: string; name: string; status: 'active' | 'suspended' | 'banned'; status_reason: string | null; plan: 'free' | 'pro';
  pro_until: string | null; enterprise: boolean; listed: boolean; featured_until: string | null; kind: string | null; market: string | null;
  city: string | null; created_at: string; owner_email: string | null; products: number; orders: number; sales_kobo: number; open: boolean; total: number;
};
export type UserRow = {
  id: string; email: string; created_at: string; last_sign_in_at: string | null; status: 'active' | 'suspended' | 'banned';
  reason: string | null; until: string | null; is_admin: boolean; stores: string | null; buyer_orders: number; total: number;
};
export type OrderRow = {
  id: string; reference: string; status: string; channel: string; subtotal_kobo: number; paid_amount_kobo: number | null;
  created_at: string; paid_at: string | null; store: string; store_slug: string; customer: string; phone: string; total: number;
};
export type AuditRow = {
  id: number; admin: string; action: string; target_type: string; target_id: string | null; summary: string; reason: string | null;
  undoable: boolean; undone_at: string | null; undo_of: number | null; created_at: string; total: number;
};
export type ApprovalRow = {
  id: string; name: string; slug: string; created_at: string; city: string | null; market: string | null; kind: string | null;
  whatsapp_phone: string | null; approval: 'pending' | 'approved' | 'declined'; approval_note: string | null; status: string;
  finished: boolean; products: number; owner_email: string | null;
};
export type Approvals = { counts: { pending: number; pending_finished: number; declined: number }; rows: ApprovalRow[] };
export type Activity = { at: string; kind: string; title: string; detail: string | null; link: string | null };
export type Notice = {
  id: string; audience: string; target: string | null; title: string; body: string; level: string; require_ack: boolean; link_url: string | null;
  created_at: string; ends_at: string | null; revoked_at: string | null; seen: number; acked: number; author: string | null;
};
export type NoticeRow = Omit<Notice, 'seen' | 'acked'> & { seen: number; acked: number; for: number };
export type Audience = 'everyone' | 'sellers' | 'buyers' | 'store' | 'user';

/** Database codes to sentences. */
const ERRORS: Record<string, string> = {
  admin_only: 'Admins only, after the authenticator code. Sign in again.',
  cannot_change_admin: 'Admins cannot be suspended or banned from here.',
  already_undone: 'That was already undone.',
  not_undoable: 'That change cannot be undone.',
  changed_since: 'It has changed since. Undo the newer change first.',
  reactivate_first: 'Reactivate it first, then suspend or ban. Each step is its own logged change.',
  coupon_in_use: 'That coupon is already being used.',
  bad_value: 'That value is not allowed.',
  name_needed: 'Write the tester’s name first.',
  reason_needed: 'Write what the list is for first, e.g. October newsletter.',
  bad_change: 'That change is not allowed.',
  only_unpaid_orders: 'Only unpaid orders can be cancelled here.',
  only_refund_due: 'Only orders waiting for a refund can be marked refunded.',
  note_required: 'Write the note first.',
  one_free_listing: 'This owner already has a free store on Market.',
  store_not_found: 'That store does not exist.',
  user_not_found: 'That account does not exist.',
  reason_required: 'Write the reason first: the seller sees it.',
  business_required: 'Type the business name.',
  bad_email: 'Check the email address.',
  bad_phone: 'Check the WhatsApp number (10 to 15 digits).',
  already_a_seller: 'Someone with that email already owns a store on Woriki.',
  already_invited: 'That email already has an open invite. Send it again from the list.',
  already_joined: 'They have already joined.',
  below_minimum: 'Less than ₦10,000 is owed, so there is nothing to pay yet.',
  not_approved: 'Only approved affiliates are paid.',
  invalid_status_change: 'The order already moved past that step. Refresh.',
  bad_selection: 'Pick between 1 and 100 stores.',
  bad_decision: 'That decision is not allowed.',
  not_open: 'That withdrawal is not waiting any more. Refresh.',
  transfer_ref_required: 'Paste the bank transfer reference first.',
  bank_changed: 'The store’s bank account changed or is not approved now. Decline this one; they can ask again.',
};
export const adminError = (e: { message?: string } | null | undefined) =>
  !e ? null : ERRORS[e.message ?? ''] ?? (e.message?.includes('check constraint') ? 'Check what you typed: one value is not allowed.' : 'That did not work. Try again.');

export type TesterRow = { id: string; name: string; reach: string | null; focus: string | null; code: string; status: 'active' | 'off'; joined_at: string | null; last_seen_at: string | null; created_at: string; email: string | null; stores: string | null; feedback: number; new_feedback: number; pages: number; views: number; days: number };
export type FeedbackRow = { id: string; tester_id: string; tester: string; page: string; doing: string | null; felt: string; message: string | null; shot_path: string | null; device: string | null; status: 'new' | 'seen' | 'done'; admin_note: string | null; created_at: string };
export type MarketingRow = { email: string; kind: 'seller' | 'buyer'; stores: string | null; city: string | null; said_yes_at: string; source: string; unsubscribe_url: string };

async function rpc<T>(fn: string, args: Record<string, unknown> = {}): Promise<T> {
  if (!supabase) throw new Error('Not connected.');
  const { data, error } = await supabase.rpc(fn, args);
  if (error) throw new Error(adminError(error) ?? 'That did not work.');
  return data as T;
}

/** Calls the admin server function (sign-in bans live there). */
async function fn<T>(body: Record<string, unknown>): Promise<T> {
  if (!supabase) throw new Error('Not connected.');
  const { data, error } = await supabase.functions.invoke('admin', { body });
  if (error) {
    let msg = 'That did not work. Try again.';
    try { msg = (await (error as { context?: Response }).context?.json())?.error ?? msg; } catch { /* keep default */ }
    throw new Error(msg);
  }
  return data as T;
}

/** Woriki's self-checks (System health in Control). */
export type HealthCheck = { ok: boolean; note: string; name?: string; ms?: number };
export type HealthAdmin = {
  latest: { checked_at: string; ok: boolean; results: Record<string, HealthCheck> } | null;
  failing: { key: string; since: string; alerted: boolean; note: string | null }[];
  rounds: { at: string; ok: boolean; failed: string[] }[];
};
/** Runs a fresh round of checks now (admins, at most every 30 seconds). */
export async function runHealthChecks(): Promise<{ ok: boolean }> {
  if (!supabase) throw new Error('Not connected.');
  const { data, error } = await supabase.functions.invoke('health-check', { body: {} });
  if (error) {
    let msg = 'The checks could not run. Try again.';
    try { msg = (await (error as { context?: Response }).context?.json())?.error ?? msg; } catch { /* keep default */ }
    throw new Error(msg);
  }
  return data as { ok: boolean };
}

export type PayoutBank = { bank: string; account_number: string; account_name: string };
export type PayoutRequest = {
  id: number; reference: string; amount_kobo: number; status: 'requested' | 'processing' | 'paid' | 'declined' | 'cancelled' | 'failed'; bank: PayoutBank; via: 'woriki' | 'bachs';
  requested_at: string; decided_at: string | null; transfer_ref: string | null; note: string | null;
  store: { id: string; name: string; slug: string }; spare_kobo: number | null; on_hold: boolean;
  bank_now: { status: string; same: boolean } | null;
};
export type BankReview = {
  store: { id: string; name: string; slug: string; created_at: string; status: string }; owners: string[];
  bank: string; bank_code: string; account_number: string; account_name: string; match: 'store' | 'business' | 'owner';
  business_name: string | null; business_number: string | null; changed_at: string; looks_personal: boolean; renamed: boolean;
  changes_30_days: number; other_stores: string[]; fraud_hold: boolean;
};
export type HeldStore = {
  id: string; name: string; slug: string; on_the_way_kobo: number; clearing_kobo: number; cleared_kobo: number;
  paid_out_kobo: number; requested_kobo: number; available_kobo: number; held_kobo: number; fees_kobo: number; bank_status: string | null;
};
export type ReportRow = {
  id: string; kind: 'buyer' | 'store' | 'feedback' | 'courier'; reason: string; status: string; details: string; admin_note: string | null;
  created_at: string; resolved_at: string | null; buyer_name: string | null; buyer_phone: string | null; buyer_email: string | null;
  store_text: string | null; reporter_email: string | null; merchant_id: string | null; store: string | null; slug: string | null;
  store_status: string | null; order_reference: string | null; same_buyer: number; same_store: number;
  courier_check: { status: string; courier: string | null; courier_order_id: string | null; tracking_url: string | null; tracking_token: string;
    by_woriki: boolean; waybill: string | null; last_news: string | null } | null;
};

export type ThroneBid = { id: string; store: string; slug: string; market: string; week: string; amount_kobo: number; status: string; paid_at: string | null; created_at: string };

export type AffiliateRow = {
  id: string; code: string; name: string; phone: string | null; how: string; website: string | null; status: 'pending' | 'approved' | 'declined' | 'paused';
  admin_note: string | null; bank: string | null; bank_account: string | null; bank_name: string | null; created_at: string; email: string;
  stores: number; earned_kobo: number; owed_kobo: number;
};
export type PartnerRow = {
  id: string; org: string; kind: string; contact: string; email: string; phone: string | null; website: string | null; city: string | null;
  reach: string | null; message: string; status: 'new' | 'talking' | 'partner' | 'declined'; admin_note: string | null; created_at: string; updated_at: string;
};
export type SellerInvite = {
  id: string; business_name: string; market: string | null; city: string | null; whatsapp: string | null; email: string; note: string | null;
  created_at: string; expires_at: string; used_at: string | null; merchant_id: string | null; link: string;
  status: 'waiting' | 'joined' | 'expired' | 'cancelled'; store: string | null; slug: string | null;
};

export const api = {
  whoami: () => rpc<{ is_admin: boolean; aal: string; label: string | null }>('admin_whoami'),
  admins: () => rpc<{ user_id: string; label: string; email: string; added_at: string }[]>('admin_admins'),
  overview: () => rpc<Overview>('admin_overview'),
  health: () => rpc<HealthAdmin>('admin_health'),
  series: (days: number) => rpc<DayRow[]>('admin_series', { p_days: days }),
  traffic: (days: number) => rpc<{ pages: { path: string; views: number }[]; stores: { slug: string; views: number }[]; referrers: { host: string; views: number }[]; live_now: number }>('admin_traffic', { p_days: days }),
  delivery: (days: number) => rpc<Record<string, number>>('admin_delivery_summary', { p_days: days }),
  activity: (n = 50, before: string | null = null, kind: string | null = null) => rpc<Activity[]>('admin_activity', { p_limit: n, p_before: before, p_kind: kind }),
  counts: (from: string | null = null) => rpc<{ orders: Record<string, number>; stores: Record<string, number>; plans: Record<string, number>; users: Record<string, number> }>('admin_counts', { p_from: from }),
  stores: (q: string, status: string | null, plan: string | null, offset = 0, size = 50, sort = 'new') =>
    rpc<StoreRow[]>('admin_stores', { p_search: q || null, p_status: status, p_plan: plan, p_limit: size, p_offset: offset, p_sort: sort }),
  store: (id: string) => rpc<Record<string, unknown>>('admin_store', { p_id: id }),
  users: (q: string, status: string | null, offset = 0, size = 50, sort = 'new') => rpc<UserRow[]>('admin_users', { p_search: q || null, p_status: status, p_limit: size, p_offset: offset, p_sort: sort }),
  user: (id: string) => rpc<Record<string, unknown>>('admin_user', { p_id: id }),
  orders: (q: string, status: string | null, offset = 0, size = 50, from: string | null = null, sort = 'new') =>
    rpc<OrderRow[]>('admin_orders', { p_search: q || null, p_status: status, p_limit: size, p_offset: offset, p_from: from, p_sort: sort }),
  order: (id: string) => rpc<Record<string, unknown>>('admin_order', { p_id: id }),
  audit: (offset = 0, size = 50, search = '', type: string | null = null, from: string | null = null, target: string | null = null) =>
    rpc<AuditRow[]>('admin_audit_log', { p_limit: size, p_offset: offset, p_search: search || null, p_type: type, p_from: from, ...(target ? { p_target_id: target } : {}) }),
  settings: () => rpc<Record<string, { value: unknown; updated_at: string; by: string | null }>>('admin_settings'),

  approvals: (state: string, finished: boolean | null, q: string, size = 50, offset = 0) =>
    rpc<Approvals>('admin_approvals', { p_state: state, p_finished: finished, p_search: q || null, p_limit: size, p_offset: offset }),
  setApproval: (ids: string[], decision: 'approved' | 'declined' | 'pending', note?: string) =>
    rpc<number>('admin_set_approval', { p_ids: ids, p_decision: decision, p_note: note || null }),
  setVerified: (id: string, on: boolean, reason?: string) => rpc<number>('admin_set_verified', { p_id: id, p_on: on, p_reason: reason || null }),
  setStore: (id: string, patch: Record<string, unknown>, reason?: string) => rpc<number>('admin_set_store', { p_id: id, p_patch: patch, p_reason: reason || null }),
  enterStore: (id: string) => rpc<number>('admin_enter_store', { p_id: id }),
  deleteStore: (id: string, confirm: string, reason: string, now: boolean) => rpc<number>('admin_delete_store', { p_id: id, p_confirm: confirm, p_reason: reason, p_now: now }),
  cancelStoreDeletion: (id: string) => rpc<number>('admin_cancel_store_deletion', { p_id: id }),
  deleteAccount: (id: string, confirm: string, reason: string, now: boolean) => rpc<number>('admin_delete_account', { p_user: id, p_confirm: confirm, p_reason: reason, p_now: now }),
  cancelAccountDeletion: (id: string) => rpc<number>('admin_cancel_account_deletion', { p_user: id }),
  accountDeletion: (id: string) => rpc<{ delete_after: string; reason: string | null } | null>('admin_account_deletion', { p_user: id }),
  reports: (status: string | null, kind: string | null, size = 50, offset = 0) =>
    rpc<{ counts: Record<string, number>; rows: ReportRow[] }>('admin_reports', { p_status: status, p_kind: kind, p_size: size, p_offset: offset }),
  setReport: (id: string, status: string, note?: string) => rpc<number>('admin_set_report', { p_id: id, p_status: status, p_note: note || null }),
  courierStep: (id: string, status: string, note: string) => rpc<number>('admin_courier_step', { p_report: id, p_status: status, p_note: note }),
  payouts: () => rpc<{ banks: BankReview[]; requests: PayoutRequest[]; stores: HeldStore[] }>('admin_payouts'),
  reviewBank: (merchant: string, decision: 'approved' | 'rejected', note: string | null) =>
    rpc<number>('admin_review_payout_bank', { p_merchant: merchant, p_decision: decision, p_note: note }),
  setPayout: (id: number, status: 'paid' | 'declined', transferRef: string | null, note: string | null) =>
    rpc<number>('admin_set_payout', { p_id: id, p_status: status, p_transfer_ref: transferRef, p_note: note }),
  throne: (week?: string) => rpc<ThroneBid[]>('admin_throne', { p_week: week ?? null }),
  setSetting: (key: string, value: unknown) => rpc<number>('admin_set_setting', { p_key: key, p_value: value }),
  announce: (a: { audience: Audience; title: string; body: string; level: string; require_ack: boolean; merchant?: string | null; user?: string | null; link_url?: string; link_label?: string; ends_at?: string | null }) =>
    rpc<string>('admin_announce', {
      p_audience: a.audience, p_title: a.title, p_body: a.body, p_level: a.level, p_require_ack: a.require_ack,
      p_merchant: a.merchant ?? null, p_user: a.user ?? null, p_link_url: a.link_url || null, p_link_label: a.link_label || null, p_ends_at: a.ends_at || null,
    }),
  sentNotices: (q: string, audience: string | null, state: string | null, limit: number, offset: number) =>
    rpc<{ total: number; rows: NoticeRow[] }>('admin_notices', { p_search: q || null, p_audience: audience, p_state: state, p_limit: limit, p_offset: offset }),
  noticePeople: (id: string, which: 'unseen' | 'seen' | 'not_agreed', limit: number, offset: number) =>
    rpc<{ total: number; rows: { id: string; email: string; seen_at: string | null; acked_at: string | null }[] }>('admin_notice_people', { p_id: id, p_which: which, p_limit: limit, p_offset: offset }),
  revokeNotice: (id: string) => rpc<number>('admin_revoke_announcement', { p_id: id }),
  testers: () => rpc<TesterRow[]>('admin_testers'),
  affiliates: (status: string | null) => rpc<AffiliateRow[]>('admin_affiliates', { p_status: status }),
  setAffiliate: (id: string, status: string, note?: string) => rpc<number>('admin_set_affiliate', { p_id: id, p_status: status, p_note: note || null }),
  payAffiliate: (id: string, reference: string) => rpc<{ amount_kobo: number; reference: string }>('admin_pay_affiliate', { p_id: id, p_reference: reference }),
  partners: (status: string | null, size = 50, offset = 0) => rpc<{ counts: Record<string, number>; rows: PartnerRow[] }>('admin_partners', { p_status: status, p_size: size, p_offset: offset }),
  setPartner: (id: string, status: string, note?: string) => rpc<number>('admin_set_partner', { p_id: id, p_status: status, p_note: note || null }),
  sellerInvites: (size = 50, offset = 0) => rpc<{ total: number; rows: SellerInvite[] }>('admin_seller_invites', { p_size: size, p_offset: offset }),
  inviteSeller: (f: { business: string; market: string; city: string; whatsapp: string; email: string; note: string }) =>
    rpc<{ id: string; link: string }>('admin_invite_seller', { p_business: f.business, p_market: f.market, p_city: f.city, p_whatsapp: f.whatsapp, p_email: f.email, p_note: f.note }),
  sellerInviteAction: (id: string, action: 'resend' | 'cancel') => rpc<void>('admin_seller_invite_action', { p_id: id, p_action: action }),
  tester: (id: string) => rpc<{ usage: { path: string; views: number; last_day: string }[]; by_day: { day: string; views: number; pages: number }[]; shots: string[] }>('admin_tester', { p_id: id }),
  feedback: (status: string | null, tester: string | null = null) => rpc<FeedbackRow[]>('admin_feedback', { p_status: status, p_tester: tester }),
  addTester: (name: string, reach: string, focus: string) => rpc<{ id: string; code: string }>('admin_add_tester', { p_name: name, p_reach: reach, p_focus: focus }),
  setTester: (id: string, status: 'active' | 'off', focus: string | null) => rpc<void>('admin_set_tester', { p_id: id, p_status: status, p_focus: focus }),
  setFeedback: (id: string, status: 'new' | 'seen' | 'done', note: string | null) => rpc<void>('admin_set_feedback', { p_id: id, p_status: status, p_note: note }),
  deleteTester: (id: string, reason: string) => rpc<void>('admin_delete_tester', { p_id: id, p_reason: reason }),
  marketingCount: () => rpc<{ yes: number; stopped: number; last_export: string | null }>('admin_marketing_count'),
  marketingExport: (reason: string) => rpc<MarketingRow[]>('admin_marketing_export', { p_reason: reason }),
  giveCoupon: (merchant: string, kind: 'free_month' | 'percent_off', percent: number | null, days: number, reason?: string) =>
    rpc<string>('admin_give_coupon', { p_merchant: merchant, p_kind: kind, p_percent: percent, p_days: days, p_reason: reason || null }),
  wholesaler: (customer: string, status: string) => rpc<number>('admin_wholesaler', { p_customer: customer, p_status: status }),
  orderAction: (id: string, action: 'note' | 'cancel' | 'refunded', note?: string) => rpc<number>('admin_order_action', { p_id: id, p_action: action, p_note: note || null }),
  /** God mode: any fulfilment step (paid, packed, sent, at the park, delivered), with a reason, logged. */
  payChanges: () => rpc<PayChangeRow[]>('admin_pay_changes'),
  reviewPayChange: (id: string, approve: boolean, reason?: string) => rpc<number>('admin_review_pay_change', { p_merchant: id, p_approve: approve, p_reason: reason || null }),
  setOrderStatus: (id: string, status: string, reason: string) => rpc<number>('admin_set_order_status', { p_id: id, p_status: status, p_reason: reason }),
  deleteOrder: (id: string, reason?: string) => rpc<number>('admin_delete_order', { p_order_id: id, p_reason: reason || null }),
  // These two also change whether the person can sign in, so they go through the server function.
  setUser: (id: string, status: string, until: string | null, reason: string) => fn<{ ok: true; sign_in: string }>({ action: 'user_status', user_id: id, status, until, reason }),
  undo: (auditId: number) => fn<{ ok: true }>({ action: 'undo', audit_id: auditId }),
  resetAuthenticator: (email: string, reason: string) => fn<{ ok: true; removed: number }>({ action: 'reset_authenticator', email, reason }),
  bachsStatus: () => fn<{ env: 'live' | 'sandbox' | null; account?: string | null; connect: boolean; connect_status?: string | null; stores?: number | null; capabilities: string[]; type?: string | null; note?: string }>({ action: 'bachs_status' }),
};

/** The store an admin is working in from the store dashboard (this tab only). */
export const ADMIN_STORE_KEY = 'woriki-admin-store';
export function actAsStore(id: string | null) {
  try { if (id) sessionStorage.setItem(ADMIN_STORE_KEY, id); else sessionStorage.removeItem(ADMIN_STORE_KEY); } catch { /* private mode */ }
}
export function actingStore(): string | null {
  try { return sessionStorage.getItem(ADMIN_STORE_KEY); } catch { return null; }
}

export const when = (iso: string | null | undefined) => {
  if (!iso) return '—';
  const d = new Date(iso), s = (Date.now() - d.getTime()) / 1000;
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86400) return `${Math.floor(s / 3600)} h ago`;
  return d.toLocaleDateString('en-NG', { day: 'numeric', month: 'short', year: d.getFullYear() === new Date().getFullYear() ? undefined : 'numeric' });
};

/** Bank details waiting for Woriki (migration 99). */
export type PayChangeRow = { id: string; name: string; slug: string; pay_note: string | null; pay_note_pending: string; pay_note_pending_at: string; owner_email: string | null; orders_90d: number;
  pending_check: { checked: boolean; account_name: string; matched: boolean } | null; first_day: boolean };
