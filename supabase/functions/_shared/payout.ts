// Reading Bachs's bank list and name-enquiry answers. Kept apart so it can be
// tested: the answers are read defensively, wherever the name sits.

export type Bank = { code: string; name: string };

const obj = (v: unknown): Record<string, unknown> | null => (v && typeof v === 'object' && !Array.isArray(v) ? v as Record<string, unknown> : null);

/** [{ code, name }] from GET /v1/reference/banks, sorted by name, without duplicates. */
export function bankList(data: unknown): Bank[] {
  const o = obj(data);
  const raw = Array.isArray(data) ? data : Array.isArray(o?.data) ? o!.data : Array.isArray(o?.banks) ? o!.banks : Array.isArray(obj(o?.data)?.banks) ? obj(o?.data)!.banks : [];
  const seen = new Set<string>();
  const out: Bank[] = [];
  for (const b of raw as unknown[]) {
    const x = obj(b);
    const code = typeof x?.code === 'string' ? x.code : typeof x?.bank_code === 'string' ? x.bank_code : null;
    const name = typeof x?.name === 'string' ? x.name : typeof x?.bank_name === 'string' ? x.bank_name : null;
    if (!code || !name || seen.has(code) || !/^[0-9A-Za-z]{2,12}$/.test(code)) continue;
    seen.add(code);
    out.push({ code, name: name.trim() });
  }
  return out.sort((a, b) => a.name.localeCompare(b.name));
}

/** The account holder's name from POST /v1/misc/bank-accounts/resolve, or null. */
export function resolvedName(data: unknown): string | null {
  const o = obj(data);
  const d = obj(o?.data) ?? o;
  const name = [d?.account_name, d?.accountName, d?.name, obj(d?.account)?.name].find((v) => typeof v === 'string' && v.trim().length >= 2) as string | undefined;
  return name ? name.trim().replace(/\s+/g, ' ').slice(0, 100) : null;
}

/** Bachs's processing fee on a collection, in kobo, or null when it is not known yet. */
export function feeFromEvent(data: Record<string, unknown> | undefined): bigint | null {
  const fee = data?.processing_fee;
  const currency = data?.processing_fee_currency;
  if (typeof fee !== 'string' || currency !== 'NGN' || !/^\d+(\.\d{1,2})?$/.test(fee)) return null;
  const [n, k = ''] = fee.split('.');
  return BigInt(n) * 100n + BigInt(k.padEnd(2, '0'));
}
