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

/** "29581.15" -> 2958115 kobo (a number, for the dashboard), or null. */
export function decimalKobo(v: unknown): number | null {
  const s = typeof v === 'number' ? v.toFixed(2) : typeof v === 'string' ? v.trim() : '';
  const m = /^(\d+)(?:\.(\d{1,2}))?$/.exec(s);
  return m ? Number(m[1]) * 100 + Number((m[2] ?? '').padEnd(2, '0')) : null;
}

/** 500000 kobo -> "5000.00" (Bachs takes decimal strings). */
export const koboDecimal = (kobo: number) => `${Math.floor(kobo / 100)}.${String(kobo % 100).padStart(2, '0')}`;

/** { id, usable } from a payout destination answer, wherever Bachs nests it. */
export function destinationOf(data: unknown): { id: string; usable: boolean } | null {
  const o = obj(data);
  const d = obj(o?.data) ?? obj(o?.destination) ?? o;
  const id = typeof d?.id === 'string' && d.id.startsWith('pd_') ? d.id : null;
  if (!id) return null;
  const st = typeof d?.status === 'string' ? d.status.toLowerCase() : '';
  return { id, usable: d?.is_usable === true || (d?.is_usable === undefined && ['active', 'approved', 'verified'].includes(st)) };
}

/** Where a Bachs payout is: processing, paid or failed, with its id and fee. Null if unreadable. */
export function payoutState(data: unknown): { status: 'processing' | 'paid' | 'failed'; id: string | null; fee_kobo: number | null; note: string | null } | null {
  const o = obj(data);
  const d = obj(o?.data) ?? o;
  const raw = typeof d?.status === 'string' ? d.status.toLowerCase() : '';
  if (!raw) return null;
  const status = ['completed', 'paid', 'succeeded'].includes(raw) ? 'paid' : ['failed', 'reversed', 'returned', 'cancelled', 'canceled'].includes(raw) ? 'failed' : 'processing';
  const id = typeof d?.id === 'string' ? d.id : typeof d?.withdrawal_id === 'string' ? d.withdrawal_id : null;
  const reason = typeof d?.failure_reason === 'string' ? d.failure_reason : null;
  return { status, id, fee_kobo: decimalKobo(d?.fee ?? d?.withdrawal_fee), note: status === 'failed' ? `${reason ?? 'The bank transfer did not go through.'} The money is back in your balance.` : null };
}

export type Verification = {
  mode: 'live' | 'sandbox';
  identity: 'passed' | 'pending' | 'failed' | 'missing';   // the owner's ID and selfie, checked by Bachs (Smile ID)
  bvn: 'ok' | 'due' | 'pending' | 'failed' | 'unknown';     // the BVN against the national register
  due: string[];                                            // what Bachs still needs, in plain words
  errors: string[];                                         // why something was refused, for the owner
};

const FIELD: [RegExp, string][] = [
  [/bvn/, 'Your BVN'], [/id_document/, 'A photo of your ID'], [/id_number/, 'Your NIN or ID number'], [/dob/, 'Your date of birth'],
  [/proof_of_address/, 'Proof of address'], [/\.name|first_name|last_name/, 'Your full name'], [/registration_number/, 'Your CAC number'],
  [/payout_destination/, 'A bank account'], [/company\./, 'Your business details'], [/business_profile/, 'About your business'],
];
const plain = (key: string) => FIELD.find(([r]) => r.test(key))?.[1] ?? 'More details';

/** The representative's full name as Bachs holds it, for matching the owner's own bank account. Server only. */
export function verifiedName(persons: unknown): string | null {
  const p = obj(persons);
  const people = (Array.isArray(p?.items) ? p!.items : Array.isArray(persons) ? persons : []).map((x) => obj(x)).filter(Boolean) as Record<string, unknown>[];
  const rep = people.find((x) => obj(x.relationship)?.representative === true) ?? people[0];
  if (!rep) return null;
  const parts = [rep.first_name, rep.middle_name, rep.last_name].filter((x): x is string => typeof x === 'string' && x.trim() !== '').map((x) => x.trim());
  const full = parts.length ? parts.join(' ') : typeof rep.name === 'string' ? rep.name.trim() : '';
  return full.length >= 2 ? full.slice(0, 160) : null;
}

/** The verification summary from GET /v1/accounts/{id} and its /persons. */
export function verificationOf(account: unknown, persons: unknown, mode: 'live' | 'sandbox'): Verification {
  const a = obj(account) ?? {};
  const req = obj(a.requirements) ?? {};
  const list = (k: string) => (Array.isArray(req[k]) ? (req[k] as unknown[]).filter((x): x is string => typeof x === 'string') : []);
  const outstanding = [...list('currently_due'), ...list('past_due')];
  const pending = list('pending_verification');
  const errs = (Array.isArray(req.errors) ? req.errors : []).map((e) => obj(e)).filter(Boolean) as Record<string, unknown>[];
  const p = obj(persons);
  const people = (Array.isArray(p?.items) ? p!.items : Array.isArray(persons) ? persons : []).map((x) => obj(x)).filter(Boolean) as Record<string, unknown>[];
  const rep = people.find((x) => obj(x.relationship)?.representative === true) ?? people[0];
  const st = typeof obj(rep?.verification)?.status === 'string' ? String(obj(rep!.verification)!.status) : '';
  const identity: Verification['identity'] = !rep ? 'missing' : st === 'passed' || st === 'verified' ? 'passed' : st === 'failed' ? 'failed' : 'pending';
  const bvnErr = errs.some((e) => typeof e.field === 'string' && /bvn/.test(e.field));
  const bvn: Verification['bvn'] = bvnErr ? 'failed' : outstanding.some((k) => /bvn/.test(k)) ? 'due' : pending.some((k) => /bvn/.test(k)) ? 'pending'
    : list('eventually_due').some((k) => /bvn/.test(k)) ? 'unknown' : 'ok';
  return {
    mode, identity, bvn,
    due: [...new Set(outstanding.map(plain))],
    errors: errs.map((e) => (typeof e.reason === 'string' ? e.reason : '')).filter(Boolean).slice(0, 5),
  };
}
