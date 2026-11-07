// POST /functions/v1/copy-photos   (Woriki's job, every two minutes)
//
// Photos imported from another store (Shopify, WooCommerce, a spreadsheet's image
// links) still live on that store's website, so they would vanish when it closes.
// This copies the next few into Woriki's own photo storage, in the store's own
// folder, and points every product and bundle that used the old link at the copy.
// It only works through the queue the database keeps, so calling it is harmless.
import { createClient } from 'npm:@supabase/supabase-js@2';
import { fetchPhoto, photoPath } from '../_shared/photos.ts';

const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

Deno.serve(async (req) => {
  if (req.method !== 'POST') return json(405, { error: 'Use POST.' });
  const { data: jobs, error } = await admin.rpc('claim_photo_copies', { p_limit: 8 });
  if (error) { console.error('claim_photo_copies failed', error.message); return json(500, { error: 'Could not read the queue.' }); }
  // All at once, so a few slow old websites cannot hold the rest past the function's time limit.
  const results = await Promise.allSettled(((jobs ?? []) as { id: number; merchant_id: string; src: string }[]).map(async (job) => {
    const photo = await fetchPhoto(job.src);
    if (!photo.ok) { await admin.rpc('photo_copy_failed', { p_id: job.id, p_error: photo.error }); return false; }
    const path = await photoPath(job.merchant_id, job.src, photo.ext);
    const { error: upError } = await admin.storage.from('products').upload(path, photo.bytes, { contentType: photo.type, upsert: true });
    if (upError) { await admin.rpc('photo_copy_failed', { p_id: job.id, p_error: `Saving the copy: ${upError.message}` }); return false; }
    const { error: doneError } = await admin.rpc('photo_copied', { p_id: job.id, p_path: path });
    if (doneError) { console.error('photo_copied failed', job.id, doneError.message); return false; }
    return true;
  }));
  const copied = results.filter((r) => r.status === 'fulfilled' && r.value).length;
  return json(200, { ok: true, copied, failed: results.length - copied });
});
