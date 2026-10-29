import { Facebook, Instagram, Linkedin, Youtube } from 'lucide-react';

// Woriki's own accounts (@woriki everywhere). YouTube holds the tutorials.
export const SOCIALS = [
  { name: 'Facebook', url: 'https://www.facebook.com/woriki' },
  { name: 'X', url: 'https://x.com/woriki' },
  { name: 'Instagram', url: 'https://www.instagram.com/woriki' },
  { name: 'LinkedIn', url: 'https://www.linkedin.com/company/woriki' },
  { name: 'YouTube', url: 'https://www.youtube.com/@woriki' },
] as const;

const XLogo = ({ className = '' }: { className?: string }) => (
  <svg viewBox="0 0 24 24" className={className} aria-hidden fill="currentColor"><path d="M18.2 2H21l-6.6 7.5L22 22h-6.1l-4.8-6.3L5.6 22H2.8l7-8L2 2h6.2l4.4 5.8L18.2 2Zm-1 18.2h1.7L7 3.7H5.2l12 16.5Z" /></svg>
);
const ICON: Record<string, (p: { className?: string }) => JSX.Element> = {
  Facebook: (p) => <Facebook {...p} aria-hidden />, X: XLogo, Instagram: (p) => <Instagram {...p} aria-hidden />,
  LinkedIn: (p) => <Linkedin {...p} aria-hidden />, YouTube: (p) => <Youtube {...p} aria-hidden />,
};

/** Woriki on social media: a row of icon links. */
export default function SocialLinks({ className = '' }: { className?: string }) {
  return (
    <ul className={`flex flex-wrap gap-2 ${className}`} aria-label="Woriki on social media">
      {SOCIALS.map((s) => {
        const Icon = ICON[s.name];
        return (
          <li key={s.name}>
            <a href={s.url} target="_blank" rel="noreferrer me" aria-label={`Woriki on ${s.name}${s.name === 'YouTube' ? ' (tutorials)' : ''}`} title={`@woriki on ${s.name}`}
              className="w-10 h-10 grid place-items-center border-2 border-current hover:bg-signal hover:border-signal hover:text-white"><Icon className="w-4 h-4" /></a>
          </li>
        );
      })}
    </ul>
  );
}
