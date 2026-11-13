import { Languages } from 'lucide-react';
import { APP_LANGS, setAppLang, useAppT, type AppLang } from '../lib/appLang';

/** The dashboard's language on this phone: English, Pidgin, Yorùbá, Hausa or Igbo. */
export default function AppLangPicker({ className = '' }: { className?: string }) {
  const { lang, t } = useAppT();
  return (
    <label className={`flex items-center gap-2 ${className}`}>
      <Languages className="w-4 h-4 shrink-0" aria-hidden />
      <span className="sr-only">{t('Language')}</span>
      <select value={lang} onChange={(e) => setAppLang(e.target.value as AppLang)} className="field h-10 py-1 w-auto text-sm" aria-label={t('Language')}>
        {APP_LANGS.map((l) => <option key={l.v} value={l.v}>{l.label}</option>)}
      </select>
    </label>
  );
}
