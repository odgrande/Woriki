// Invite-only testers (J3). A tester's code lives on their device once they
// join, so the Feedback tab shows on every page until they stop or a
// founder switches the link off.

const KEY = 'woriki-tester';
export const TESTER_CHANGED = 'woriki-tester-changed';

/** "abcde-12345" or "ABCDE 12345" → "ABCDE12345". */
export const normCode = (s: string) => s.toUpperCase().replace(/[^A-Z0-9]/g, '');
/** Easier to read out on a call: ABCDE-12345. */
export const showCode = (c: string) => (c.length === 10 ? `${c.slice(0, 5)}-${c.slice(5)}` : c);
export const isCode = (c: string) => /^[A-Z0-9]{10}$/.test(c);
export const testerLink = (code: string, origin = 'https://woriki.app') => `${origin}/test/${code}`;

export function readTester(): string | null {
  try { const v = localStorage.getItem(KEY); return v && isCode(v) ? v : null; } catch { return null; }
}
export function saveTester(code: string) {
  try { localStorage.setItem(KEY, code); } catch { /* no storage: the tab just will not show */ }
  window.dispatchEvent(new Event(TESTER_CHANGED));
}
export function forgetTester() {
  try { localStorage.removeItem(KEY); } catch { /* fine */ }
  window.dispatchEvent(new Event(TESTER_CHANGED));
}

export const FELT = [
  ['easy', 'Easy'], ['okay', 'Okay'], ['confusing', 'Confusing'], ['broken', 'Something broke'],
] as const;
export type Felt = (typeof FELT)[number][0];

// Titles people are often written with: "Mr Adedeji" is greeted as Mr Adedeji, never just "Mr".
const TITLE = /^(mr|mrs|ms|miss|mx|dr|prof|engr|eng|chief|alhaji|alhaja|alh|pastor|pst|rev|madam|mama|baba|sir|hon|barr|arc|aunty|auntie|uncle|bro|sis|sister|brother|prince|princess|evang|deacon|deaconess|elder|otunba|capt|lady)\.?$/i;

/** How to greet someone from the name typed for them: the first name, or the title with the next word. */
export function greetName(name: string | null | undefined): string {
  const w = (name ?? '').trim().split(/\s+/).filter(Boolean);
  if (!w.length) return 'there';
  if (w.length > 1 && TITLE.test(w[0])) return `${w[0][0].toUpperCase()}${w[0].slice(1).toLowerCase()} ${w[1]}`;
  return w[0];
}

/** The invite message a founder sends, with a wa.me link when "how to reach" is a Nigerian phone. */
export function inviteMessage(name: string, code: string) {
  const first = greetName(name);
  return `Hi ${first}, here is your private link to test Woriki before everyone else: ${testerLink(code)}\nOpen it, tap Join, then use Woriki as you normally would. Tap Feedback on any page to tell us how it went.`;
}
export function whatsappTo(reach: string | null | undefined): string | null {
  const d = (reach ?? '').replace(/\D/g, '');
  if (/^0[789]\d{9}$/.test(d)) return `234${d.slice(1)}`;
  if (/^234[789]\d{9}$/.test(d)) return d;
  return null;
}
