import { useCallback, useSyncExternalStore } from 'react';
import { APP_DICTS } from './appDict.ts';

// The dashboard's own language, chosen on this phone: English, Pidgin, Yoruba, Hausa or Igbo.
// Separate from the public site's language (which has no Pidgin): a trader can run their
// stall in Pidgin while their store shows buyers Yoruba. Words not translated yet show in English.

export type AppLang = 'en' | 'pcm' | 'yo' | 'ha' | 'ig';
export const APP_LANGS: { v: AppLang; label: string }[] = [
  { v: 'en', label: 'English' }, { v: 'pcm', label: 'Pidgin' }, { v: 'yo', label: 'Yorùbá' }, { v: 'ha', label: 'Hausa' }, { v: 'ig', label: 'Igbo' },
];
const KEY = 'woriki-app-lang';

function read(): AppLang {
  try {
    const v = localStorage.getItem(KEY);
    if (v && APP_LANGS.some((l) => l.v === v)) return v as AppLang;
    // First visit: start in the language already picked on the public site.
    const site = localStorage.getItem('woriki-site-lang');
    if (site === 'yo' || site === 'ha' || site === 'ig') return site;
  } catch { /* storage blocked */ }
  return 'en';
}

let current: AppLang = typeof window === 'undefined' ? 'en' : read();
const listeners = new Set<() => void>();
const subscribe = (fn: () => void) => { listeners.add(fn); return () => { listeners.delete(fn); }; };

export function setAppLang(l: AppLang) {
  current = l;
  try { localStorage.setItem(KEY, l); } catch { /* storage blocked */ }
  document.documentElement.lang = l === 'pcm' ? 'pcm' : l;
  listeners.forEach((fn) => fn());
}

/** Fills {name} placeholders. */
const fill = (s: string, vars?: Record<string, string | number>) =>
  vars ? s.replace(/\{(\w+)\}/g, (m, k) => (k in vars ? String(vars[k]) : m)) : s;

export function appTranslate(lang: AppLang, en: string, vars?: Record<string, string | number>) {
  return fill(lang === 'en' ? en : APP_DICTS[lang]?.[en] ?? en, vars);
}

/** t('Speak sale') in the trader's chosen language; English when a line is not translated yet. */
export function useAppT() {
  const lang = useSyncExternalStore(subscribe, () => current, () => 'en' as AppLang);
  const t = useCallback((en: string, vars?: Record<string, string | number>) => appTranslate(lang, en, vars), [lang]);
  return { t, lang };
}
