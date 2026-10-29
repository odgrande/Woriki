import { useCallback, useEffect, useState } from 'react';

export type Theme = 'light' | 'dark';
const KEY = 'woriki-dashboard-theme';

function initial(): Theme {
  try {
    const saved = localStorage.getItem(KEY);
    if (saved === 'light' || saved === 'dark') return saved;
  } catch { /* storage blocked */ }
  return window.matchMedia?.('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

/** Dashboard theme: follows the device until the merchant picks one, then remembers it. */
export function useTheme(): [Theme, () => void] {
  const [theme, setTheme] = useState<Theme>(initial);
  useEffect(() => {
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', theme === 'dark' ? '#111111' : '#E6E6E6');
    return () => { document.querySelector('meta[name="theme-color"]')?.setAttribute('content', '#E6E6E6'); };
  }, [theme]);
  const toggle = useCallback(() => setTheme((t) => {
    const next = t === 'dark' ? 'light' : 'dark';
    try { localStorage.setItem(KEY, next); } catch { /* storage blocked */ }
    return next;
  }), []);
  return [theme, toggle];
}

const SITE_KEY = 'woriki-site-theme';
function siteInitial(): Theme {
  try { const s = localStorage.getItem(SITE_KEY); if (s === 'light' || s === 'dark') return s; } catch { /* storage blocked */ }
  return 'light';   // Woriki is light until the visitor picks dark
}
const listeners = new Set<(t: Theme) => void>();
let siteTheme: Theme | null = null;

/** Woriki's own pages: light until the visitor picks dark, then remembered. One value for the whole site. */
export function useSiteTheme(): [Theme, () => void] {
  const [theme, setTheme] = useState<Theme>(() => (siteTheme ??= siteInitial()));
  useEffect(() => { listeners.add(setTheme); return () => { listeners.delete(setTheme); }; }, []);
  const toggle = useCallback(() => {
    siteTheme = (siteTheme ?? siteInitial()) === 'dark' ? 'light' : 'dark';
    try { localStorage.setItem(SITE_KEY, siteTheme); } catch { /* storage blocked */ }
    listeners.forEach((l) => l(siteTheme!));
  }, []);
  return [theme, toggle];
}
