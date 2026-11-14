import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import { rememberSellerStore } from './sellerHint';
import { supabase } from './supabase';
import { actingStore } from './admin';
import type { StaffPerm } from './plan';

export type Merchant = {
  id: string; slug: string; name: string; whatsapp_phone: string | null; market: string | null;
  qty_unlocks_wholesale: boolean; hold_minutes: number; role: 'owner' | 'staff';
  plan: 'free' | 'pro'; listed: boolean; kind: 'wholesale' | 'retail' | 'both'; category: string | null; city: string | null;
  tagline: string | null; custom_domain: string | null; domain_status: 'none' | 'pending' | 'active'; alerts: Alerts; logo_path: string | null;
  pro_until: string | null; enterprise: boolean; delete_after?: string | null; delete_reason?: string | null; created_at?: string; pro_trial_used_at?: string | null;
  /** The Live switch: live, or off as maintenance / coming soon / restocking. */
  store_mode?: StoreMode; mode_note?: string | null; mode_until?: string | null;
  /** Woriki's review of a new store. */
  approval?: 'pending' | 'approved' | 'declined'; approval_note?: string | null;
  /** WhatsApp orders paid to the store directly: how buyers pay, and how long their pieces are held. */
  pay_note?: string | null; direct_hold_hours?: number;
  /** New bank details waiting for Woriki to check (migration 99). */ pay_note_pending?: string | null;
  /** A Woriki admin working in this store from Woriki Control (not a member). */
  adminView?: boolean;
  /** What the owner lets this staff member do (owners can do everything). */
  permissions?: StaffPerm[];
};

/**
 * May the signed-in person do this here? Owners always; staff when the owner
 * ticked it and the store is on Pro or Enterprise. The database checks the same.
 */
export function can(m: Merchant | null | undefined, perm: StaffPerm): boolean {
  if (!m) return false;
  if (m.role === 'owner' || m.adminView) return true;
  if (!(m.plan === 'pro' || m.enterprise)) return false;
  return m.permissions ? m.permissions.includes(perm) : true;
}
export type StoreMode = 'live' | 'maintenance' | 'coming_soon' | 'restocking';
export type Alerts = { low_stock?: boolean; low_stock_at?: number; daily_summary?: boolean };

type Ctx = {
  merchants: Merchant[] | undefined; // undefined while loading
  current: Merchant | null;
  choose: (id: string) => void;
  reload: () => Promise<void>;
};

const MerchantContext = createContext<Ctx>({ merchants: undefined, current: null, choose: () => {}, reload: async () => {} });
const KEY = 'woriki-current-store';

export function MerchantProvider({ userId, children }: { userId: string; children: ReactNode }) {
  const [merchants, setMerchants] = useState<Merchant[] | undefined>(undefined);
  const [currentId, setCurrentId] = useState<string | null>(() => { try { return localStorage.getItem(KEY); } catch { return null; } });

  const reload = useCallback(async () => {
    if (!supabase) { setMerchants([]); return; }
    await supabase.rpc('accept_my_invites'); // joins any store this email was invited to
    const FIELDS = 'id, slug, name, whatsapp_phone, market, qty_unlocks_wholesale, hold_minutes, plan, listed, kind, category, city, tagline, custom_domain, domain_status, alerts, logo_path, pro_until, enterprise, created_at, pro_trial_used_at, store_mode, mode_note, mode_until, approval, approval_note, delete_after, delete_reason, pay_note, pay_note_pending, direct_hold_hours';
    const { data, error } = await supabase
      .from('merchant_members')
      .select(`role, merchants(${FIELDS})`)
      .eq('user_id', userId);
    // A network blip keeps the stores already loaded (never sends the seller to "create a store").
    if (error) { setMerchants((prev) => prev ?? []); return; }
    type Row = { role: 'owner' | 'staff'; merchants: Omit<Merchant, 'role'> | null };
    const mine = ((data ?? []) as unknown as Row[]).filter((r) => r.merchants).map((r) => ({ ...r.merchants!, role: r.role }));
    // An admin opened this store from Woriki Control: the database lets admins in, so load it directly.
    const acting = actingStore();
    if (acting && !mine.some((m) => m.id === acting)) {
      const { data: m } = await supabase.from('merchants').select(FIELDS).eq('id', acting).maybeSingle();
      if (m) mine.unshift({ ...(m as unknown as Omit<Merchant, 'role'>), role: 'owner', adminView: true });
    }
    // Staff permissions (read on their own, so the dashboard still opens if they cannot be read).
    const { data: perms } = await supabase.from('merchant_members').select('merchant_id, permissions').eq('user_id', userId);
    for (const p of (perms ?? []) as { merchant_id: string; permissions: StaffPerm[] | null }[]) {
      const m = mine.find((x) => x.id === p.merchant_id);
      if (m && p.permissions) m.permissions = p.permissions;
    }
    // Enterprise is Pro and more: every Pro screen opens for it, whatever plan says.
    for (const m of mine) if (m.enterprise && m.plan !== 'pro') m.plan = 'pro';
    setMerchants(mine);
  }, [userId]);

  useEffect(() => { reload(); }, [reload]);

  const choose = (id: string) => { setCurrentId(id); try { localStorage.setItem(KEY, id); } catch { /* ignore */ } };
  const acting = actingStore();
  const current = merchants?.find((m) => m.id === (acting ?? currentId)) ?? merchants?.find((m) => m.id === currentId) ?? merchants?.[0] ?? null;
  // The site header shows which store a signed-in seller works in (lib/sellerHint).
  useEffect(() => { if (current && !current.adminView) rememberSellerStore({ name: current.name, slug: current.slug }); }, [current]);
  return <MerchantContext.Provider value={{ merchants, current, choose, reload }}>{children}</MerchantContext.Provider>;
}

export const useMerchant = () => useContext(MerchantContext);
