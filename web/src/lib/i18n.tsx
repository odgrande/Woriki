import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from 'react';
import { DICTS, LANG_KEY, translate, type Lang } from './lang';

export { LANGS, translate, type Lang } from './lang';

type Ctx = { lang: Lang; setLang: (l: Lang) => void; t: (text: string, vars?: Record<string, string | number>) => string };
const LangContext = createContext<Ctx>({ lang: 'en', setLang: () => {}, t: (text, vars) => translate('en', text, vars) });

export function LangProvider({ children }: { children: ReactNode }) {
  const [lang, setLangState] = useState<Lang>(() => {
    try { const v = localStorage.getItem(LANG_KEY) as Lang | null; return v && v in DICTS ? v : 'en'; } catch { return 'en'; }
  });
  const setLang = useCallback((l: Lang) => {
    setLangState(l);
    try { localStorage.setItem(LANG_KEY, l); } catch { /* this visit only */ }
    document.documentElement.lang = l;
  }, []);
  const value = useMemo<Ctx>(() => ({ lang, setLang, t: (text, vars) => translate(lang, text, vars) }), [lang, setLang]);
  return <LangContext.Provider value={value}>{children}</LangContext.Provider>;
}

/** Store text in the buyer's chosen language; English anywhere outside a store. */
export const useT = () => useContext(LangContext);
