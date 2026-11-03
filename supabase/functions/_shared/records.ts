// Monthly records (Pro): last month's sales as a spreadsheet attached to the email on the 1st.
// No dependencies, so the Node tests can load it.

export type RecordRow = {
  day: string; kind: string; reference: string | null; buyer: string | null; items: string | null;
  amount_kobo: number | string | null; cost_kobo: number | string | null; profit_kobo: number | string | null; note: string | null;
};

const naira = (k: number | string | null) => (k === null || k === undefined || k === '' ? '' : (Number(k) / 100).toFixed(2));

/** One CSV cell: quoted when needed, and never run as a formula by a spreadsheet. */
function cell(v: string | number | null | undefined): string {
  let s = String(v ?? '');
  if (typeof v === 'string' && /^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

/** The month as a CSV (with a total line), ready for Excel or Google Sheets. */
export function recordsCsv(rows: RecordRow[]): string {
  const head = ['Date', 'Type', 'Reference', 'Buyer', 'Items', 'Amount (₦)', 'Cost (₦)', 'Profit (₦)', 'Note'];
  const body = rows.map((r) => [r.day, r.kind, r.reference, r.buyer, r.items, naira(r.amount_kobo), naira(r.cost_kobo), naira(r.profit_kobo), r.note]);
  // Invoice payments are money in for goods already listed as an order once paid in full: not added again.
  const sales = rows.filter((r) => r.kind !== 'Invoice payment').reduce((t, r) => t + Number(r.amount_kobo ?? 0), 0);
  const profit = rows.reduce((t, r) => t + Number(r.profit_kobo ?? 0), 0);
  body.push(['', 'Total sales', '', '', '', naira(sales), '', naira(profit), 'Profit counts only items with a cost price']);
  return '﻿' + [head, ...body].map((r) => r.map(cell).join(',')).join('\r\n') + '\r\n';
}

/** Base64 for an email attachment (UTF-8 safe). */
export function toBase64(text: string): string {
  const bytes = new TextEncoder().encode(text);
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}
