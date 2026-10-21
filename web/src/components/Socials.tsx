import { MessageCircle } from 'lucide-react';

export type Socials = { instagram?: string; tiktok?: string; facebook?: string; x?: string; youtube?: string; snapchat?: string; threads?: string };

export const SOCIALS: { key: keyof Socials; label: string; url: (h: string) => string; placeholder: string }[] = [
  { key: 'instagram', label: 'Instagram', url: (h) => `https://instagram.com/${h}`, placeholder: 'adasbeads' },
  { key: 'tiktok', label: 'TikTok', url: (h) => `https://tiktok.com/@${h}`, placeholder: 'adasbeads' },
  { key: 'facebook', label: 'Facebook', url: (h) => `https://facebook.com/${h}`, placeholder: 'adasbeadhouse' },
  { key: 'x', label: 'X', url: (h) => `https://x.com/${h}`, placeholder: 'adasbeads' },
  { key: 'youtube', label: 'YouTube', url: (h) => `https://youtube.com/@${h}`, placeholder: 'adasbeads' },
  { key: 'snapchat', label: 'Snapchat', url: (h) => `https://snapchat.com/add/${h}`, placeholder: 'adasbeads' },
  { key: 'threads', label: 'Threads', url: (h) => `https://threads.net/@${h}`, placeholder: 'adasbeads' },
];

export { cleanHandle } from '../lib/handle';

const waNumber = (p: string) => p.replace(/[^\d]/g, '').replace(/^0/, '234');

export function SocialLinks({ socials, whatsapp, storeName }: { socials: Socials | null; whatsapp: string | null; storeName: string }) {
  const links = SOCIALS.filter((s) => socials?.[s.key]);
  if (!links.length && !whatsapp) return null;
  return (
    <section aria-label={`${storeName} elsewhere`} className="border-beam-b px-4 lg:px-6 py-5 flex flex-wrap items-center gap-2">
      <span className="font-tech text-[10px] uppercase opacity-60 mr-2">Find {storeName}</span>
      {whatsapp && (
        <a href={`https://wa.me/${waNumber(whatsapp)}?text=${encodeURIComponent(`Hello ${storeName}, I saw your store on Woriki.`)}`} target="_blank" rel="noreferrer"
          className="bg-[#25D366] text-black px-3 py-2 font-tech text-[10px] uppercase font-bold flex items-center gap-1.5"><MessageCircle className="w-3.5 h-3.5" /> WhatsApp</a>
      )}
      {links.map((s) => (
        <a key={s.key} href={s.url(socials![s.key]!)} target="_blank" rel="noreferrer"
          className="border-2 border-black px-3 py-2 font-tech text-[10px] uppercase hover:bg-black hover:text-white">{s.label} @{socials![s.key]}</a>
      ))}
    </section>
  );
}
