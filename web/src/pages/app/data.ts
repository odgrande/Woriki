import { useCallback, useEffect, useState } from 'react';
import { supabase } from '../../lib/supabase';

export type VariantRowDb = {
  id: string; sku: string; label: string; swatch_hex: string | null; image_path: string | null;
  retail_price_kobo: number; wholesale_price_kobo: number; stock_on_hand: number; stock_reserved: number; is_active: boolean;
  /** What the store paid per piece (for profit). Only the team sees it. */ cost_price_kobo?: number | null;
};
export type ProductRowDb = {
  id: string; name: string; description: string | null; wholesale_moq: number; is_active: boolean; created_at: string;
  featured: boolean; sort_order: number; is_digital?: boolean; digital_url?: string | null; weight_kg?: number | string | null;
  product_variants: VariantRowDb[];
};
export type OrderRowDb = {
  id: string; reference: string; tracking_token: string; channel: string; status: string; subtotal_kobo: number; delivery_fee_kobo?: number;
  created_at: string; hold_expires_at: string | null; payment_url?: string | null; buyer_email?: string | null;
  /** method 'park': sent by bus to a motor park (park, and the bus company the buyer likes). */
  delivery: { method?: string; address?: string; city?: string; state?: string; note?: string; pickup?: string; courier?: string; park?: string; company?: string } | null;
  courier_order_id: string | null; tracking_url: string | null;
  /** 'woriki': the buyer paid Woriki Delivery and Woriki books the courier. */ delivery_by?: string;
  customers: { name: string; phone: string; wholesale_status: string } | null;
  /** The name typed for this order; the phone's saved name can differ. */ buyer_name?: string | null;
  /** 'direct': a WhatsApp order the buyer pays to the store, never through Woriki. */ pay_route?: string;
  /** Placed while Woriki was in test mode: practice money, never send goods. */ test?: boolean;
  /** When the buyer tapped "I have paid" (the store still checks its bank app). */ buyer_says_paid_at?: string | null;
  /** A WhatsApp payment's courier is booked at this time (15-minute safety window to undo). */ auto_book_at?: string | null;
  order_items: { quantity: number; unit_price_kobo: number; price_tier: string; bundle_id?: string | null; product_variants: { label: string; sku: string; products: { name: string } | null } | null }[];
  /** Bundles as sold; their pieces carry the bundle_id. */
  order_bundles?: { bundle_id: string | null; name: string; price_kobo: number; quantity: number }[];
  order_events: { status: string; courier: string | null; waybill_number: string | null; created_at: string }[];
};
export type CustomerRowDb = {
  id: string; name: string; phone: string; business_name: string | null; wholesale_status: string; tier: string; created_at: string;
};

/** Loads data for the current store and reloads on demand and on realtime-free polling. */
function useLoad<T>(merchantId: string | undefined, load: (id: string) => Promise<T>, pollMs = 0) {
  const [data, setData] = useState<T | undefined>(undefined);
  const [error, setError] = useState<string | null>(null);
  const reload = useCallback(async () => {
    if (!merchantId) return;
    try { setData(await load(merchantId)); setError(null); }
    catch { setError('Could not load. Check your connection.'); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [merchantId]);
  useEffect(() => { reload(); }, [reload]);
  useEffect(() => {
    if (!pollMs) return;
    const id = window.setInterval(() => { if (navigator.onLine && document.visibilityState === 'visible') reload(); }, pollMs);
    return () => window.clearInterval(id);
  }, [reload, pollMs]);
  return { data, error, reload };
}

const must = <T,>(r: { data: T | null; error: unknown }) => { if (r.error) throw r.error; return r.data as T; };

export const useProducts = (merchantId?: string) => useLoad(merchantId, async (id) =>
  (must(await supabase!.from('products')
    .select('id, name, description, wholesale_moq, is_active, created_at, featured, sort_order, is_digital, digital_url, weight_kg, product_variants(id, sku, label, swatch_hex, image_path, retail_price_kobo, wholesale_price_kobo, cost_price_kobo, stock_on_hand, stock_reserved, is_active)')
    .eq('merchant_id', id).is('archived_at', null).order('featured', { ascending: false }).order('sort_order').order('created_at', { ascending: false })) as unknown as ProductRowDb[])
    // A removed colour or size is inactive: kept for order history, gone from the dashboard.
    .map((p) => ({ ...p, product_variants: p.product_variants.filter((v) => v.is_active) })), 20_000);

/** An order shows the name it was placed under, not whatever the phone is saved as. */
export function ownName<T extends { buyer_name?: string | null; customers: { name: string } | null }>(o: T): T {
  return o.buyer_name && o.customers ? { ...o, customers: { ...o.customers, name: o.buyer_name } } : o;
}

const ORDER_COLUMNS = 'id, reference, tracking_token, channel, test, status, subtotal_kobo, delivery_fee_kobo, created_at, hold_expires_at, payment_url, buyer_email, delivery, delivery_by, courier_order_id, tracking_url, buyer_name, pay_route, auto_book_at, buyer_says_paid_at, customers(name, phone, wholesale_status), order_items(quantity, unit_price_kobo, price_tier, bundle_id, product_variants(label, sku, products(name))), order_bundles(bundle_id, name, price_kobo, quantity), order_events(status, courier, waybill_number, created_at)';
/**
 * Busy stores have thousands of orders. The dashboard loads every order that
 * still needs something done (up to 3,000) and the latest finished ones;
 * anything older is found by its WRK- number.
 */
export const ORDER_LIMIT = 400;
const OPEN = ['pending_payment', 'paid', 'packaged', 'dispatched', 'arrived', 'refund_due'];

export const useOrders = (merchantId?: string) => useLoad(merchantId, async (id) => {
  const [open, done] = await Promise.all([
    supabase!.from('orders').select(ORDER_COLUMNS).eq('merchant_id', id).in('status', OPEN).order('created_at', { ascending: false }).limit(3000),
    supabase!.from('orders').select(ORDER_COLUMNS).eq('merchant_id', id).not('status', 'in', `(${OPEN.join(',')})`).order('created_at', { ascending: false }).limit(ORDER_LIMIT),
  ]);
  return [...must(open) as unknown as OrderRowDb[], ...must(done) as unknown as OrderRowDb[]].map(ownName)
    .sort((a, b) => b.created_at.localeCompare(a.created_at));
}, 15_000);

/**
 * Stall sales with the money received (last 30 days), shaped like paid
 * orders so the Today charts add them in. Channel 'shop' marks them.
 */
export const useStallSales = (merchantId?: string) => useLoad(merchantId, async (id) => {
  const since = new Date(Date.now() - 31 * 864e5).toISOString();
  const { data, error } = await supabase!.from('stock_movements').select('created_at, amount_kobo, delta')
    .eq('merchant_id', id).eq('reason', 'sale').not('amount_kobo', 'is', null).gte('created_at', since).order('created_at', { ascending: false }).limit(5000);
  if (error) throw error;
  return (data ?? []).map((m) => ({ status: 'paid', created_at: m.created_at as string, subtotal_kobo: Number(m.amount_kobo), channel: 'shop', order_items: [] as never[], pieces: -Number(m.delta) }));
}, 60_000);

/** Orders older than the latest ORDER_LIMIT, looked up by their WRK- reference. */
export async function findOrders(merchantId: string, reference: string): Promise<OrderRowDb[]> {
  const ref = reference.toUpperCase().replace(/[^A-Z0-9-]/g, '');
  if (ref.length < 6) return [];
  const { data } = await supabase!.from('orders').select(ORDER_COLUMNS)
    .eq('merchant_id', merchantId).ilike('reference', `${ref}%`).order('created_at', { ascending: false }).limit(20);
  return ((data ?? []) as unknown as OrderRowDb[]).map(ownName);
}

export const useCustomers = (merchantId?: string) => useLoad(merchantId, async (id) =>
  must(await supabase!.from('customers')
    .select('id, name, phone, business_name, wholesale_status, tier, created_at')
    .eq('merchant_id', id).neq('wholesale_status', 'none').order('created_at', { ascending: false })) as CustomerRowDb[], 30_000);
