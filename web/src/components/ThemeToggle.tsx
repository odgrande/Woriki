import { useEffect } from 'react';
import { useLocation } from 'react-router-dom';
import { Moon, Sun } from 'lucide-react';
import { useSiteTheme } from '../lib/theme';

// Stores, tracking, invoices, the dashboard and Woriki Control keep their own looks.
const OWN_LOOK = /^\/(s|t|i|app|admin)(\/|$)/;

/** Puts the visitor's theme on Woriki's own pages (not stores, invoices or dashboards). */
export function SiteThemeRoot({ enabled }: { enabled: boolean }) {
  const { pathname } = useLocation();
  const [theme] = useSiteTheme();
  const on = enabled && !OWN_LOOK.test(pathname);
  useEffect(() => {
    const root = document.documentElement;
    if (on) root.setAttribute('data-theme', theme); else root.removeAttribute('data-theme');
    if (on) document.querySelector('meta[name="theme-color"]')?.setAttribute('content', theme === 'dark' ? '#111111' : '#E6E6E6');
  }, [on, theme]);
  return null;
}

/** The sun / moon switch in the site header. */
export default function ThemeToggle({ className = '' }: { className?: string }) {
  const [theme, toggle] = useSiteTheme();
  const dark = theme === 'dark';
  return (
    <button type="button" onClick={toggle} aria-pressed={dark} aria-label={dark ? 'Switch to light mode' : 'Switch to dark mode'} title={dark ? 'Light mode' : 'Dark mode'}
      className={`grid place-items-center hover:text-signal ${className}`}>
      {dark ? <Sun className="w-5 h-5" /> : <Moon className="w-5 h-5" />}
    </button>
  );
}
