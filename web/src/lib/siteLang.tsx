import { useSyncExternalStore } from 'react';
import type { Lang } from './langs';

// Woriki's own pages in Yoruba, Hausa and Igbo. A language shows to everyone
// once it is in CHECKED (a native speaker has read it); until then only in
// preview: ?lang=yo&preview=1 (or ha, ig). ?lang=en&preview=0 goes back to normal.
// English text is the key; anything not translated stays in English. The translation
// table is large, so it loads only when a visitor picks Yoruba, Hausa or Igbo: English
// visitors never download it, and a translated page shows in English for a moment first.

const LANG_KEY = 'woriki-site-lang';
const PREVIEW_KEY = 'woriki-site-lang-preview';
/** Languages a native speaker has checked: these show to everyone. All three since 31 Oct 2026. */
export const CHECKED: Lang[] = ['yo', 'ha', 'ig'];

type State = { lang: Lang; preview: boolean; v?: number };
const listeners = new Set<() => void>();
const read = (k: string) => { try { return localStorage.getItem(k); } catch { return null; } };
const write = (k: string, v: string | null) => { try { if (v === null) localStorage.removeItem(k); else localStorage.setItem(k, v); } catch { /* storage blocked */ } };
const isLang = (v: unknown): v is Lang => v === 'en' || v === 'yo' || v === 'ha' || v === 'ig';

function initial(): State {
  if (typeof window !== 'undefined') {
    const q = new URLSearchParams(window.location.search);
    const p = q.get('preview'), l = q.get('lang');
    if (p === '1') write(PREVIEW_KEY, '1');
    if (p === '0') { write(PREVIEW_KEY, null); write(LANG_KEY, null); }
    if (isLang(l)) write(LANG_KEY, l);
  }
  const preview = read(PREVIEW_KEY) === '1';
  const saved = read(LANG_KEY);
  const lang = isLang(saved) && (preview || CHECKED.includes(saved)) ? saved : 'en';
  return { lang, preview };
}
let state: State = typeof window === 'undefined' ? { lang: 'en', preview: false } : initial();

type Dicts = Partial<Record<Lang, Record<string, string>>>;
let dicts: Dicts | null = null;
let loading: Promise<void> | null = null;
function loadDicts(): Promise<void> {
  if (dicts) return Promise.resolve();
  if (loading) return loading;
  loading = import('./siteDict').then((m) => {
    dicts = m.SITE_DICTS;
    state = { ...state, v: (state.v ?? 0) + 1 }; // a new snapshot (and version), so every translated page redraws
    listeners.forEach((f) => f());
  }, () => { loading = null; /* offline: try again on the next language change */ });
  return loading ?? Promise.resolve();
}
/** Resolves once the chosen language's words are here (at once for English). The app waits for it before its first draw. */
export const siteLangReady = (): Promise<void> => (state.lang === 'en' ? Promise.resolve() : loadDicts().catch(() => {}));
if (state.lang !== 'en') loadDicts();

export function setSiteLang(lang: Lang) {
  if (lang !== 'en') loadDicts();
  state = { ...state, lang };
  write(LANG_KEY, lang);
  if (typeof document !== 'undefined') document.documentElement.lang = lang === 'en' ? 'en-NG' : lang;
  listeners.forEach((f) => f());
}
export function leavePreview() {
  write(PREVIEW_KEY, null);
  state = { lang: 'en', preview: false };
  write(LANG_KEY, null);
  if (typeof document !== 'undefined') document.documentElement.lang = 'en-NG';
  listeners.forEach((f) => f());
}

const subscribe = (f: () => void) => { listeners.add(f); return () => listeners.delete(f); };
const snapshot = () => state;

/** Translate Woriki's own page text; {name} placeholders are filled from vars. */
export function siteTranslate(lang: Lang, text: string, vars?: Record<string, string | number>) {
  if (lang !== 'en' && !dicts) loadDicts();
  const out = lang === 'en' || !dicts ? text : dicts[lang]?.[text] ?? text;
  return vars ? out.replace(/\{(\w+)\}/g, (m, k) => (k in vars ? String(vars[k]) : m)) : out;
}

/** The site language now, for text built outside a component; the component still calls useSiteLang() so it redraws. */
export const getSiteLang = (): Lang => state.lang;
export const st = (text: string, vars?: Record<string, string | number>) => siteTranslate(state.lang, text, vars);

export function useSiteLang() {
  const s = useSyncExternalStore(subscribe, snapshot, snapshot);
  return { lang: s.lang, preview: s.preview, v: s.v ?? 0, t: (text: string, vars?: Record<string, string | number>) => siteTranslate(s.lang, text, vars) };
}
