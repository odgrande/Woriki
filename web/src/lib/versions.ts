// Woriki's version numbers on /updates (and the RSS feed): each release day is one version,
// counted from the first: 1.0, 1.1, 1.2… Old versions never change when new ones are added.

/** Version for each release date, e.g. { '2026-10-20': '1.0', '2026-11-03': '1.9' }. */
export function versions(dates: string[]): Record<string, string> {
  const days = [...new Set(dates)].sort();
  return Object.fromEntries(days.map((d, i) => [d, `1.${i}`]));
}
