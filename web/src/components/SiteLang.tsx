import { LANGS } from '../lib/langs';
import { CHECKED, leavePreview, setSiteLang, useSiteLang } from '../lib/siteLang';

/** The language picker in the site header; shown only in language preview (or once a language is checked). */
export function SiteLangPicker({ className = '' }: { className?: string }) {
  const { lang, preview, t } = useSiteLang();
  const shown = LANGS.filter((l) => preview || l.code === 'en' || CHECKED.includes(l.code));
  return (
    <label className={`flex items-center ${className}`}>
      <span className="sr-only">{t('Language')}</span>
      <select value={lang} onChange={(e) => setSiteLang(e.target.value as typeof lang)} className="bg-transparent label text-[11px] cursor-pointer outline-none">
        {shown.map((l) => <option key={l.code} value={l.code}>{l.short}</option>)}
      </select>
    </label>
  );
}

/** A thin strip under the header while a language is in preview: honest that it has not been checked yet. */
export function SiteLangNote() {
  const { preview, lang, t } = useSiteLang();
  if (!preview || lang === 'en' || CHECKED.includes(lang)) return null;
  return (
    <div className="bg-amber-300 text-black px-4 py-1.5 flex flex-wrap items-center justify-center gap-x-3 gap-y-1 font-tech text-[10px] uppercase border-t-2 border-black">
      <b>{t('Language preview')} · {LANGS.find((l) => l.code === lang)?.label}</b>
      <span>{t('Not yet checked by a native speaker. Some words may be wrong.')}</span>
      <button type="button" onClick={leavePreview} className="underline font-bold">{t('Back to English')}</button>
    </div>
  );
}
