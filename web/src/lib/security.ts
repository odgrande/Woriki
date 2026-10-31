// Sign-in security for sellers: the authenticator app (two-step sign-in),
// sign-in records and "sign out everywhere else". The database refuses money
// and team actions without the authenticator code (aal2), whatever the screen.
import { useCallback, useEffect, useState } from 'react';
import { supabase } from './supabase';

export type Strength = { level: 'aal1' | 'aal2'; hasAuthenticator: boolean; factorId: string | null };

/** The session's level and whether this person has an authenticator set up. */
export async function strength(): Promise<Strength> {
  if (!supabase) return { level: 'aal1', hasAuthenticator: false, factorId: null };
  const [{ data: aal }, { data: f }] = await Promise.all([supabase.auth.mfa.getAuthenticatorAssuranceLevel(), supabase.auth.mfa.listFactors()]);
  const ready = f?.totp?.find((x) => x.status === 'verified') ?? null;
  // nextLevel comes from the session itself: an authenticator is set up even if the factor list failed to load.
  return { level: aal?.currentLevel === 'aal2' ? 'aal2' : 'aal1', hasAuthenticator: !!ready || aal?.nextLevel === 'aal2', factorId: ready?.id ?? null };
}

export function useStrength() {
  const [s, setS] = useState<Strength | null>(null);
  // If the check fails, treat the account as protected: the dashboard asks to reload instead of opening.
  // A later check that fails keeps what was already known, so an open dashboard is never replaced.
  const refresh = useCallback(() => { strength().then(setS).catch(() => setS((prev) => prev ?? { level: 'aal1', hasAuthenticator: true, factorId: null })); }, []);
  useEffect(() => {
    refresh();
    const sub = supabase?.auth.onAuthStateChange((e) => { if (e === 'TOKEN_REFRESHED' || e === 'MFA_CHALLENGE_VERIFIED' || e === 'SIGNED_IN') refresh(); });
    return () => sub?.data.subscription.unsubscribe();
  }, [refresh]);
  return { s, refresh };
}

/** Types the 6 digits for an existing authenticator; the session becomes aal2. */
export async function verifyCode(factorId: string, code: string) {
  const { error } = await supabase!.auth.mfa.challengeAndVerify({ factorId, code: code.replace(/\D/g, '') });
  if (error) throw error;
  await supabase!.auth.refreshSession();
}

/** "Chrome on Android": enough to recognise a device, nothing more. */
export function deviceName(ua = typeof navigator === 'undefined' ? '' : navigator.userAgent) {
  const browser = /Edg\//.test(ua) ? 'Edge' : /OPR\/|Opera/.test(ua) ? 'Opera' : /SamsungBrowser/.test(ua) ? 'Samsung Internet'
    : /Firefox\//.test(ua) ? 'Firefox' : /Chrome\//.test(ua) ? 'Chrome' : /Safari\//.test(ua) ? 'Safari' : 'A browser';
  const os = /iPhone/.test(ua) ? 'iPhone' : /iPad/.test(ua) ? 'iPad' : /Android/.test(ua) ? 'Android' : /Windows/.test(ua) ? 'Windows'
    : /Mac OS X|Macintosh/.test(ua) ? 'Mac' : /Linux/.test(ua) ? 'Linux' : '';
  return os ? `${browser} on ${os}` : browser;
}

/** Records this sign-in once per session (the database alerts the seller about new ones). */
export function recordSignIn(sessionKey: string) {
  if (!supabase) return;
  const k = `woriki-signin-${sessionKey}`;
  try { if (sessionStorage.getItem(k)) return; sessionStorage.setItem(k, '1'); } catch { /* storage blocked: the database ignores repeats */ }
  supabase.rpc('record_sign_in', { p_device: deviceName() }).then(() => {}, () => {});
}

/** Database refusals from the money and team actions, in plain words. */
export const needsAuthenticator = (message?: string | null) => !!message && /needs_authenticator/.test(message);
