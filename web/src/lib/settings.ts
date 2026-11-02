import { useEffect, useState } from 'react';
import { supabase } from './supabase';

// Site switches the owners control from Woriki Control. Safe to read for
// anyone; the real checks run in the database.
export type PublicSettings = {
  signups_open?: boolean; checkout_open?: boolean; market_open?: boolean; woriki_delivery?: boolean;
  site_banner?: { text: string; level: 'info' | 'warning' } | null;
  featured_week_kobo?: number; featured_max?: number; throne_open?: boolean; throne_min_bid_kobo?: number;
  /** Test mode: practice payments and Shipbubble test keys only. Never on once payments are live. */
  test_mode?: boolean; payments_live?: boolean;
};

let cache: Promise<PublicSettings> | null = null;
let at = 0;
export function loadSettings(): Promise<PublicSettings> {
  if (!cache || Date.now() - at > 5 * 60_000) {
    at = Date.now();
    cache = supabase
      ? Promise.resolve(supabase.rpc('public_settings')).then(({ data }) => (data ?? {}) as PublicSettings, () => ({}))
      : Promise.resolve({});
  }
  return cache;
}

/** Is Woriki in test mode (practice money, no real couriers)? */
export const isTestMode = (s: PublicSettings) => s.test_mode === true && s.payments_live !== true;

export function usePublicSettings(): PublicSettings {
  const [s, setS] = useState<PublicSettings>({});
  useEffect(() => { let live = true; loadSettings().then((v) => { if (live) setS(v); }); return () => { live = false; }; }, []);
  return s;
}
