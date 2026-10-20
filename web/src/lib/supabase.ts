import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { demoClient, isDemo } from './demo';

const url = import.meta.env.VITE_SUPABASE_URL as string | undefined;
const anonKey = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined;

const real: SupabaseClient | null = url && anonKey ? createClient(url, anonKey) : null;

/**
 * Null until the project is connected (see web/.env.example). Under
 * /app/demo every call goes to the in-browser demo data instead, decided
 * per call so moving in and out of the demo needs no reload.
 */
export const supabase: SupabaseClient | null = real && new Proxy(real, {
  get: (target, key) => {
    const source = (isDemo() ? demoClient : target) as unknown as Record<PropertyKey, unknown>;
    const value = source[key];
    return typeof value === 'function' ? (value as (...a: unknown[]) => unknown).bind(source) : value;
  },
});
