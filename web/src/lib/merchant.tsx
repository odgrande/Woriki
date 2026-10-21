import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import { supabase } from './supabase';

export type Merchant = {
  id: string; slug: string; name: string; whatsapp_phone: string | null; market: string | null;
  qty_unlocks_wholesale: boolean; hold_minutes: number; role: 'owner' | 'staff';
  plan: 'free' | 'pro'; listed: boolean; kind: 'wholesale' | 'retail' | 'both'; category: string | null; city: string | null;
  tagline: string | null; custom_domain: string | null; domain_status: 'none' | 'pending' | 'active'; alerts: Alerts; logo_path: string | null;
  pro_until: string | null; enterprise: boolean; created_at?: string;
};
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
    await supabase.rpc('accept_invites'); // joins any store this email was invited to
    const { data, error } = await supabase
      .from('merchant_members')
      .select('role, merchants(id, slug, name, whatsapp_phone, market, qty_unlocks_wholesale, hold_minutes, plan, listed, kind, category, city, tagline, custom_domain, domain_status, alerts, logo_path, pro_until, enterprise, created_at)')
      .eq('user_id', userId);
    if (error) { setMerchants([]); return; }
    type Row = { role: 'owner' | 'staff'; merchants: Omit<Merchant, 'role'> | null };
    setMerchants(((data ?? []) as unknown as Row[]).filter((r) => r.merchants).map((r) => ({ ...r.merchants!, role: r.role })));
  }, [userId]);

  useEffect(() => { reload(); }, [reload]);

  const choose = (id: string) => { setCurrentId(id); try { localStorage.setItem(KEY, id); } catch { /* ignore */ } };
  const current = merchants?.find((m) => m.id === currentId) ?? merchants?.[0] ?? null;
  return <MerchantContext.Provider value={{ merchants, current, choose, reload }}>{children}</MerchantContext.Provider>;
}

export const useMerchant = () => useContext(MerchantContext);
