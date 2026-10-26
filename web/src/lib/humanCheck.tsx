import { useCallback, useEffect, useRef, useState } from 'react';

// I1: Cloudflare Turnstile, the "I am human" check on sign-in, sign-up and
// checkout. Off until VITE_TURNSTILE_SITE_KEY is set on Cloudflare Pages;
// then most people never see it (it only asks when it is unsure).

declare global {
  interface Window {
    turnstile?: {
      render: (el: HTMLElement, o: Record<string, unknown>) => string;
      reset: (id: string) => void;
      remove: (id: string) => void;
    };
  }
}

const KEY = (import.meta.env.VITE_TURNSTILE_SITE_KEY as string | undefined) || '';
export const humanCheckOn = KEY !== '';

let loading: Promise<void> | null = null;
function load(): Promise<void> {
  if (window.turnstile) return Promise.resolve();
  loading ??= new Promise((done, fail) => {
    const s = document.createElement('script');
    s.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
    s.async = true;
    s.onload = () => done();
    s.onerror = () => { loading = null; fail(new Error('turnstile')); };
    document.head.appendChild(s);
  });
  return loading;
}

/**
 * Put `node` in the form, send
 * `token` with the request, and call `reset()` after each use: a token works
 * once. With no site key, `ready` is always true and `token` is empty.
 */
export function useHumanCheck() {
  const [token, setToken] = useState<string | null>(null);
  const id = useRef<string | null>(null);
  const el = useRef<HTMLDivElement | null>(null);

  const attach = useCallback((node: HTMLDivElement | null) => {
    el.current = node;
    // The form step went away: drop its widget so the next step can show a fresh one.
    if (!node) { if (id.current) window.turnstile?.remove(id.current); id.current = null; setToken(null); return; }
    if (!KEY || id.current) return;
    load().then(() => {
      if (!el.current || id.current || !window.turnstile) return;
      id.current = window.turnstile.render(el.current, {
        sitekey: KEY, size: 'flexible', appearance: 'interaction-only',
        callback: (t: string) => setToken(t),
        'expired-callback': () => setToken(null),
        'error-callback': () => setToken(null),
      });
    }).catch(() => { /* the server still decides; the form says what to do */ });
  }, []);

  useEffect(() => () => { if (id.current) window.turnstile?.remove(id.current); id.current = null; }, []);

  const reset = useCallback(() => {
    if (!KEY) return;
    setToken(null);
    if (id.current) window.turnstile?.reset(id.current);
  }, []);

  return {
    node: KEY ? <div ref={attach} className="empty:hidden" /> : null,
    token: KEY ? token ?? '' : '',
    ready: !KEY || Boolean(token),
    reset,
  };
}

/** Sign-in errors that mean the human check failed or ran out. */
export const isCaptchaError = (m: string | undefined) => /captcha/i.test(m ?? '');
export const WAIT_FOR_CHECK = 'One second: we are checking you are a person. Tap the button again.';
export const CHECK_FAILED = 'The “I am human” check did not pass. Tick it, then try again.';
