// The four languages, on their own: the site's language menu needs only these,
// not the store pages' word tables (lib/lang.ts), which load with the store pages.
export type Lang = 'en' | 'yo' | 'ha' | 'ig';
export const LANGS: { code: Lang; label: string; short: string }[] = [
  { code: 'en', label: 'English', short: 'EN' },
  { code: 'yo', label: 'Yorùbá', short: 'YO' },
  { code: 'ha', label: 'Hausa', short: 'HA' },
  { code: 'ig', label: 'Igbo', short: 'IG' },
];
