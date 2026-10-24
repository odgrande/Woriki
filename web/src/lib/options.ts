import { guessHex } from './importers.ts';

// Colours × sizes for the product form's quick builder.
export const listOf = (s: string) => [...new Set(s.split(/\s*[,\n/]\s*/).map((x) => x.trim()).filter(Boolean))];

/** Every colour × size, or just colours, or just sizes. */
export function combine(colours: string[], sizes: string[]): { label: string; swatch: string }[] {
  if (!colours.length) return sizes.map((s) => ({ label: s, swatch: '#D4D4D4' }));
  if (!sizes.length) return colours.map((c) => ({ label: c, swatch: guessHex(c) }));
  return colours.flatMap((c) => sizes.map((s) => ({ label: `${c} / ${s}`, swatch: guessHex(c) })));
}
