const ngn = new Intl.NumberFormat('en-NG', { style: 'currency', currency: 'NGN', maximumFractionDigits: 0 });

const ngn2 = new Intl.NumberFormat('en-NG', { style: 'currency', currency: 'NGN', minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** Prices are stored in kobo. */
export const naira = (kobo: number) => ngn.format(kobo / 100);
/** Exact, for invoices: kobo shown when there are any (₦33,712.50), whole naira otherwise. */
export const nairaExact = (kobo: number) => (kobo % 100 === 0 ? ngn : ngn2).format(kobo / 100);

/** "₦4,500", "4500", "4,500.50" -> kobo. Null for anything else. Integer maths only. */
export function parseNaira(input: string): number | null {
  // "₦4,500", "NGN 4500" and the "4500.00 NGN" Facebook and Instagram catalogues use.
  const s = input.replace(/[₦\s,]/g, '').replace(/^NGN|NGN$/i, '');
  const m = /^(\d{1,11})(?:\.(\d{1,2}))?$/.exec(s);
  if (!m) return null;
  return Number(m[1]) * 100 + Number((m[2] ?? '').padEnd(2, '0'));
}

/** kobo -> "4500" or "4500.50" for an input field. */
export const koboToInput = (kobo: number) => (kobo % 100 === 0 ? String(kobo / 100) : (kobo / 100).toFixed(2));
