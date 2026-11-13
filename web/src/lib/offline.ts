import { supabase } from './supabase';

// Stall sales and stock changes made without data are kept on the device and
// sent when the network returns. Each change carries a client_op_id made on
// the device, so the server applies it once even if it is sent twice.

export type PendingMove = {
  client_op_id: string;
  variant_id: string;
  delta: number;
  reason: 'sale' | 'restock' | 'adjustment' | 'return' | 'count';
  note: string | null;
  /** Stall sales: the money received, in kobo. */
  amount_kobo?: number | null;
  /** A paid sale's buyer, and their number when known (links their buyer record). */
  buyer?: string | null; buyer_phone?: string | null;
  label: string; // shown in the queue while waiting
  at: string;
};

const key = (merchantId: string) => `woriki-queue-${merchantId}`;

export function readQueue(merchantId: string): PendingMove[] {
  try { return JSON.parse(localStorage.getItem(key(merchantId)) ?? '[]'); } catch { return []; }
}
function writeQueue(merchantId: string, q: PendingMove[]) {
  try { localStorage.setItem(key(merchantId), JSON.stringify(q)); } catch { /* storage full or blocked */ }
  window.dispatchEvent(new CustomEvent('woriki-queue', { detail: merchantId }));
}

export function enqueue(merchantId: string, move: Omit<PendingMove, 'client_op_id' | 'at'>): PendingMove {
  const full: PendingMove = { ...move, client_op_id: crypto.randomUUID(), at: new Date().toISOString() };
  writeQueue(merchantId, [...readQueue(merchantId), full]);
  return full;
}

let flushing = false;
/** Sends queued changes in order. Stops at the first network failure; drops changes the server rejects. */
export async function flush(merchantId: string): Promise<{ sent: number; rejected: number; left: number }> {
  if (!supabase || flushing) return { sent: 0, rejected: 0, left: readQueue(merchantId).length };
  flushing = true;
  let sent = 0, rejected = 0;
  try {
    for (const move of readQueue(merchantId)) {
      if (!navigator.onLine) break;
      const { error } = await supabase.rpc('record_stock_movement', {
        p_variant_id: move.variant_id, p_delta: move.delta, p_reason: move.reason,
        p_channel: 'shop', p_client_op_id: move.client_op_id, p_note: move.note, p_amount_kobo: move.amount_kobo ?? null,
        // Sent only with a buyer, so a sale without one never depends on the newer database.
        ...(move.buyer ? { p_buyer: move.buyer, p_buyer_phone: move.buyer_phone ?? null } : {}),
      });
      if (error && !error.code) break; // network: keep it and try later
      if (error) rejected++; else sent++;
      writeQueue(merchantId, readQueue(merchantId).filter((m) => m.client_op_id !== move.client_op_id));
    }
  } finally {
    flushing = false;
  }
  return { sent, rejected, left: readQueue(merchantId).length };
}
