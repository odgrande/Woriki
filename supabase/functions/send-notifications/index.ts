// Sends queued email notifications through Resend. Called every minute by
// pg_cron (and safe to call any time: it only sends what is queued).
//
// Secrets / settings (Supabase > Edge Functions > Secrets):
//   RESEND_API_KEY   required to send. Without it nothing is claimed, so the
//                    queue waits until email is set up.
//   NOTIFY_FROM      "Woriki <hello@woriki.app>" (woriki.app is verified in Resend).
//                    Default: Resend's test sender.
//   NOTIFY_DEMO_TO   demo mode: every email goes to this address instead,
//                    with a banner naming who would really receive it.
//   NOTIFY_ADMIN     where early-access sign-ups are reported.
//   VAPID_PRIVATE_KEY phone alerts (web push): the private key as a JWK. Without it
//                    no alerts go out; emails are unaffected. Alerts go out with the
//                    email batch, so they also need RESEND_API_KEY.
import { createClient } from 'npm:@supabase/supabase-js@2';
import { render, undeliverable, type EmailData } from '../_shared/emails.ts';
import { pushMessage, sendPush, type Vapid } from '../_shared/push.ts';
import { recordsCsv, toBase64, type RecordRow } from '../_shared/records.ts';

const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });
const KEY = Deno.env.get('RESEND_API_KEY') ?? '';
const FROM = Deno.env.get('NOTIFY_FROM') ?? 'Woriki <onboarding@resend.dev>';
const DEMO_TO = Deno.env.get('NOTIFY_DEMO_TO') ?? '';
const REPLY_TO = Deno.env.get('NOTIFY_REPLY_TO') ?? 'support@woriki.app';
const ADMIN = Deno.env.get('NOTIFY_ADMIN') ?? DEMO_TO;
const SITE = (Deno.env.get('SITE_URL') ?? 'https://woriki.app').trim().replace(/\/+$/, '');

const VAPID: Vapid | null = (() => {
  try { const k = Deno.env.get('VAPID_PRIVATE_KEY'); return k ? { jwk: JSON.parse(k), subject: 'mailto:support@woriki.app' } : null; } catch { return null; }
})();

type Claimed = { id: number; kind: string; recipients: string[]; data: EmailData };

// The phone alert for this notification, once (push_targets claims it), to every phone that asked.
async function pushFor(n: Claimed) {
  const msg = VAPID && pushMessage(n.kind, n.data, SITE);
  if (!msg) return 0;
  const { data } = await admin.rpc('push_targets', { p_notification: n.id });
  let sent = 0;
  for (const sub of (data ?? []) as { endpoint: string; p256dh: string; auth: string }[]) {
    try {
      const r = await sendPush(sub, msg, VAPID!);
      if (r.ok) sent++;
      else if (r.gone) await admin.rpc('push_gone', { p_endpoint: sub.endpoint });
      else console.error('push refused', r.status, new URL(sub.endpoint).host);
    } catch (e) { console.error('push failed', String(e).slice(0, 200)); }
  }
  return sent;
}

// A deleted store's photos: every file in its folder, through the storage service.
async function purgePhotos() {
  const { data } = await admin.rpc('claim_storage_purges', { p_limit: 5 });
  let removed = 0;
  for (const p of (data ?? []) as { id: number; bucket: string; prefix: string }[]) {
    let err = '', done = false;
    for (let round = 0; round < 50; round++) {
      const { data: files, error } = await admin.storage.from(p.bucket).list(p.prefix, { limit: 100 });
      if (error) { err = error.message; break; }
      if (!files?.length) { done = true; break; }
      const { error: rm } = await admin.storage.from(p.bucket).remove(files.map((f) => `${p.prefix}/${f.name}`));
      if (rm) { err = rm.message; break; }
      removed += files.length;
    }
    await admin.rpc('finish_storage_purge', { p_id: p.id, p_done: done, p_error: err || null });
  }
  return removed;
}

// WhatsApp orders whose 15-minute safety window has passed: the courier service books them.
async function couriersDue() {
  const { count } = await admin.from('orders').select('id', { count: 'exact', head: true })
    .not('auto_book_at', 'is', null).lte('auto_book_at', new Date().toISOString());
  if (!count) return 0;
  const res = await fetch(`${Deno.env.get('SUPABASE_URL')}/functions/v1/shipping`, {
    method: 'POST', headers: { Authorization: `Bearer ${Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')}`, 'Content-Type': 'application/json' }, body: '{"action":"due"}', signal: AbortSignal.timeout(25_000),
  });
  const out = await res.json().catch(() => ({})) as { booked?: number };
  return out.booked ?? 0;
}

const SERVICE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
const GAP_SECONDS = 5;
const mayRun = async () => {
  const { data, error } = await admin.rpc('job_may_run', { p_job: 'send-notifications', p_seconds: GAP_SECONDS });
  return !!error || data !== false;
};

/** Monthly records (Pro): last month's sales as a spreadsheet attached to the email. */
async function attachmentsFor(n: Claimed): Promise<{ attachments?: { filename: string; content: string }[] }> {
  if (n.kind !== 'monthly_records') return {};
  const d = n.data as { merchant_id?: string; month?: string; store_name?: string };
  if (!d.merchant_id || !d.month) return {};
  const { data, error } = await admin.rpc('monthly_records_rows', { p_merchant: d.merchant_id, p_month: d.month });
  if (error) throw new Error(`monthly records: ${error.message}`);   // the email is retried, never sent without its file
  const slug = (d.store_name ?? 'store').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'store';
  return { attachments: [{ filename: `woriki-${slug}-${d.month}.csv`, content: toBase64(recordsCsv((data ?? []) as RecordRow[])) }] };
}

Deno.serve(async (req) => {
  // Woriki's own servers (payout and bank codes) send at once. Anyone else with the public key
  // gets one run every few seconds (it only ever sends what is queued). A call that lands just
  // after a run waits out the gap and tries once more, so a code queued a moment ago is sent now,
  // not at the next minute. Sending twice is harmless: emails carry a one-time key, alerts are marked once.
  if (!SERVICE_KEY || req.headers.get('Authorization') !== `Bearer ${SERVICE_KEY}`) {
    let may = await mayRun();
    if (!may) { await new Promise((r) => setTimeout(r, GAP_SECONDS * 1000)); may = await mayRun(); }
    if (!may) return Response.json({ ok: true, skipped: 'ran moments ago' });
  }
  // Tell the database which payment key the servers hold: the live key ends test mode.
  const bachsKey = Deno.env.get('BACHS_API_KEY') ?? '';
  if (bachsKey) await admin.rpc('sync_payments_mode', { p_live: bachsKey.startsWith('sk_live_') }).then(({ error }) => { if (error) console.error('sync_payments_mode', error.message); });
  const photos = await purgePhotos().catch((e) => { console.error('photo purge failed', e); return 0; });
  await couriersDue().catch((e) => console.error('courier booking failed', e));
  if (!KEY) return Response.json({ ok: true, photos, skipped: 'RESEND_API_KEY not set; queue kept' });

  const { data, error } = await admin.rpc('claim_notifications', { p_limit: 20 });
  if (error) { console.error('claim_notifications failed', error.message); return Response.json({ ok: false }, { status: 500 }); }

  let sent = 0, skipped = 0, failed = 0, alerts = 0;
  for (const n of (data ?? []) as Claimed[]) {
    alerts += await pushFor(n).catch((e) => { console.error('push', e); return 0; });
    try {
      // Inside the try: one notification with odd data is marked failed, the rest still go.
      const real = n.kind === 'early_access' || n.kind === 'domain_request' ? (ADMIN ? [ADMIN] : []) : (n.recipients ?? []).filter((e) => e && !undeliverable(e));
      const email = render(n.kind, n.data, SITE, DEMO_TO ? real : undefined);
      if (!email || (!DEMO_TO && real.length === 0)) {
        await admin.rpc('finish_notification', { p_id: n.id, p_status: 'skipped', p_error: email ? 'no recipient' : 'nothing to send' });
        skipped++; continue;
      }
      const res = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: { Authorization: `Bearer ${KEY}`, 'Content-Type': 'application/json', 'Idempotency-Key': `woriki-notification-${n.id}` },
        body: JSON.stringify({ from: FROM, reply_to: REPLY_TO, to: DEMO_TO ? [DEMO_TO] : real, subject: email.subject, html: email.html, text: email.text, ...(await attachmentsFor(n)) }),
        signal: AbortSignal.timeout(15_000),
      });
      if (!res.ok) throw new Error(`${res.status} ${(await res.text()).slice(0, 300)}`);
      await admin.rpc('finish_notification', { p_id: n.id, p_status: 'sent' });
      sent++;
    } catch (e) {
      await admin.rpc('finish_notification', { p_id: n.id, p_status: 'failed', p_error: String(e).slice(0, 500) });
      failed++;
    }
  }
  return Response.json({ ok: true, sent, skipped, failed, alerts, photos, demo: !!DEMO_TO });
});
