import { useEffect } from 'react';
import { Link } from 'react-router-dom';
import { useStore } from './context';
import { useT } from '../../lib/i18n';

/** A store address that does not exist: stay in the store, point back to the shop. */
export default function StoreNotFound() {
  const { head, base } = useStore();
  const { t } = useT();
  useEffect(() => { document.title = `${t('Page not found')} · ${head?.name ?? ''}`; }, [head?.name, t]);
  return (
    <section className="border-b-2 border-black px-4 lg:px-6 py-20 lg:py-28 grid gap-5 justify-items-start">
      <p className="label text-[var(--accent)]">404</p>
      <h1 className="text-4xl lg:text-6xl font-extrabold uppercase tracking-tightest leading-[0.9]">{t('Page not found')}</h1>
      <p className="opacity-80 max-w-[50ch]">{t('This page does not exist. The link may be old or mistyped.')}</p>
      <Link to={base || '/'} className="bg-[var(--accent)] text-white px-7 py-4 font-bold uppercase hover:bg-black">{t('Back to the shop')}</Link>
    </section>
  );
}
