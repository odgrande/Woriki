import { useEffect, useState } from 'react';
import { supabase } from './supabase';

// Site switches the owners control from Woriki Control. Safe to read for
// anyone; the real checks run in the database.
export type PublicSettings = {
  signups_open?: boolean; checkout_open?: boolean; market_open?: boolean; woriki_delivery?: boolean;
  site_banner?: { text: string; level: 'info' | 'warning' } | null;
  featured_week_kobo?: number; featured_max?: number; throne_open?: boolean; throne_min_bid_kobo?: number;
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

export function usePublicSettings(): PublicSettings {
  const [s, setS] = useState<PublicSettings>({});
  useEffect(() => { let live = true; loadSettings().then((v) => { if (live) setS(v); }); return () => { live = false; }; }, []);
  return s;
}
