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
import { createClient } from 'npm:@supabase/supabase-js@2';
import { render, undeliverable, type EmailData } from '../_shared/emails.ts';

const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });
const KEY = Deno.env.get('RESEND_API_KEY') ?? '';
const FROM = Deno.env.get('NOTIFY_FROM') ?? 'Woriki <onboarding@resend.dev>';
const DEMO_TO = Deno.env.get('NOTIFY_DEMO_TO') ?? '';
const REPLY_TO = Deno.env.get('NOTIFY_REPLY_TO') ?? 'support@woriki.app';
const ADMIN = Deno.env.get('NOTIFY_ADMIN') ?? DEMO_TO;
const SITE = (Deno.env.get('SITE_URL') ?? 'https://woriki.app').trim().replace(/\/+$/, '');

type Claimed = { id: number; kind: string; recipients: string[]; data: EmailData };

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

Deno.serve(async () => {
  const photos = await purgePhotos().catch((e) => { console.error('photo purge failed', e); return 0; });
  if (!KEY) return Response.json({ ok: true, photos, skipped: 'RESEND_API_KEY not set; queue kept' });

  const { data, error } = await admin.rpc('claim_notifications', { p_limit: 20 });
  if (error) return Response.json({ ok: false, error: error.message }, { status: 500 });

  let sent = 0, skipped = 0, failed = 0;
  for (const n of (data ?? []) as Claimed[]) {
    const real = n.kind === 'early_access' || n.kind === 'domain_request' ? (ADMIN ? [ADMIN] : []) : (n.recipients ?? []).filter((e) => e && !undeliverable(e));
    const email = render(n.kind, n.data, SITE, DEMO_TO ? real : undefined);
    if (!email || (!DEMO_TO && real.length === 0)) {
      await admin.rpc('finish_notification', { p_id: n.id, p_status: 'skipped', p_error: email ? 'no recipient' : 'nothing to send' });
      skipped++; continue;
    }
    try {
      const res = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: { Authorization: `Bearer ${KEY}`, 'Content-Type': 'application/json', 'Idempotency-Key': `woriki-notification-${n.id}` },
        body: JSON.stringify({ from: FROM, reply_to: REPLY_TO, to: DEMO_TO ? [DEMO_TO] : real, subject: email.subject, html: email.html, text: email.text }),
      });
      if (!res.ok) throw new Error(`${res.status} ${(await res.text()).slice(0, 300)}`);
      await admin.rpc('finish_notification', { p_id: n.id, p_status: 'sent' });
      sent++;
    } catch (e) {
      await admin.rpc('finish_notification', { p_id: n.id, p_status: 'failed', p_error: String(e).slice(0, 500) });
      failed++;
    }
  }
  return Response.json({ ok: true, sent, skipped, failed, photos, demo: !!DEMO_TO });
});
