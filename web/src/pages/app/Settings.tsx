import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { ImagePlus } from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { useMerchant } from '../../lib/merchant';
import { friendlyError } from '../../lib/auth';
import { PageHead } from './AppLayout';
import { photoUrl, uploadPhoto } from './ProductForm';
import { cleanHandle, SOCIALS, type Socials } from '../../components/Socials';

export default function Settings() {
  const { current, reload } = useMerchant();
  const [name, setName] = useState('');
  const [market, setMarket] = useState('');
  const [whatsapp, setWhatsapp] = useState('');
  const [qtyUnlocks, setQtyUnlocks] = useState(true);
  const [hold, setHold] = useState('15');
  const [logo, setLogo] = useState<string | null>(null);
  const [socials, setSocials] = useState<Socials>({});
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);

  useEffect(() => {
    if (!current || !supabase) return;
    setName(current.name); setMarket(current.market ?? ''); setWhatsapp(current.whatsapp_phone ?? '');
    setQtyUnlocks(current.qty_unlocks_wholesale); setHold(String(current.hold_minutes));
    supabase.rpc('storefront_merchant', { p_merchant_slug: current.slug }).then(({ data }) => {
      const h = (data as { logo_path: string | null; socials: Socials | null }[])?.[0];
      setLogo(h?.logo_path ?? null); setSocials(h?.socials ?? {});
    });
  }, [current]);

  if (!current) return null;
  const owner = current.role === 'owner';

  async function pickLogo(file: File | undefined) {
    if (!file || !supabase || !current) return;
    setBusy('Uploading logo…'); setMsg(null);
    try {
      const path = await uploadPhoto(current.id, file);
      const { error } = await supabase.from('merchants').update({ logo_path: path }).eq('id', current.id);
      if (error) throw error;
      setLogo(path); setMsg('Logo updated. It shows at the top of your store.');
    } catch { setMsg('That logo could not be uploaded. Try a square JPG or PNG under 5 MB.'); }
    finally { setBusy(null); }
  }

  async function save(e: FormEvent) {
    e.preventDefault();
    if (!supabase || !current) return;
    const h = Number(hold);
    if (!Number.isInteger(h) || h < 5 || h > 120) { setMsg('Hold time must be between 5 and 120 minutes.'); return; }
    setBusy('Saving…'); setMsg(null);
    const { error } = await supabase.from('merchants').update({
      name: name.trim(), market: market.trim() || null, whatsapp_phone: whatsapp.replace(/[\s()-]/g, '') || null,
      qty_unlocks_wholesale: qtyUnlocks, hold_minutes: h,
      socials: Object.fromEntries(Object.entries(socials).map(([k, v]) => [k, cleanHandle(v ?? '')]).filter(([, v]) => v)),
    }).eq('id', current.id);
    setBusy(null);
    if (error) setMsg(error.message.includes('whatsapp') ? 'Enter the WhatsApp number with 10 to 15 digits.' : friendlyError(error.message));
    else { setMsg('Saved.'); reload(); }
  }

  const input = 'border-beam bg-paper px-4 py-3 font-tech text-sm w-full disabled:opacity-60';
  const logoSrc = photoUrl(logo);
  return (
    <>
      <PageHead title="Store settings" sub={owner ? 'What buyers see, and how your wholesale prices work.' : 'Only the store owner can change these.'} />
      <form onSubmit={save} className="p-5 lg:p-8 max-w-2xl grid gap-6">
        <div className="flex items-center gap-5">
          <label className={`relative w-24 h-24 border-beam bg-paper grid place-items-center overflow-hidden ${owner ? 'cursor-pointer' : ''}`}>
            {logoSrc ? <img src={logoSrc} alt="Store logo" className="absolute inset-0 w-full h-full object-cover" /> : <ImagePlus className="w-6 h-6 opacity-60" />}
            {owner && <input type="file" accept="image/*" className="sr-only" onChange={(e) => pickLogo(e.target.files?.[0])} />}
            <span className="sr-only">Store logo</span>
          </label>
          <div>
            <p className="font-bold uppercase">Your logo</p>
            <p className="text-sm opacity-70">Square works best. It shows at the top of your store page and on product links.</p>
          </div>
        </div>
        <label className="grid gap-1"><span className="label text-[10px]">Store name</span><input disabled={!owner} value={name} onChange={(e) => setName(e.target.value)} className={input} /></label>
        <div className="grid sm:grid-cols-2 gap-4">
          <label className="grid gap-1"><span className="label text-[10px]">Market</span><input disabled={!owner} value={market} onChange={(e) => setMarket(e.target.value)} placeholder="Balogun" className={input} /></label>
          <label className="grid gap-1"><span className="label text-[10px]">WhatsApp number</span><input disabled={!owner} inputMode="tel" value={whatsapp} onChange={(e) => setWhatsapp(e.target.value)} placeholder="+2348031234567" className={input} /></label>
        </div>
        <fieldset className="grid gap-3">
          <legend className="label text-[10px] mb-2">Social accounts (shown on your store)</legend>
          <div className="grid sm:grid-cols-2 gap-3">
            {SOCIALS.map((so) => (
              <label key={so.key} className="grid gap-1"><span className="font-tech text-[10px] uppercase opacity-70">{so.label}</span>
                <div className="flex border-beam bg-paper"><span className="px-3 py-3 font-tech text-xs opacity-60 border-r-2 border-ink">@</span>
                  <input disabled={!owner} value={socials[so.key] ?? ''} onChange={(e) => setSocials({ ...socials, [so.key]: e.target.value })} placeholder={so.placeholder}
                    className="px-3 py-3 font-tech text-sm w-full min-w-0 bg-paper disabled:opacity-60" /></div>
              </label>
            ))}
          </div>
        </fieldset>
        <label className="flex items-start gap-3 border-beam bg-paper p-4">
          <input type="checkbox" disabled={!owner} checked={qtyUnlocks} onChange={(e) => setQtyUnlocks(e.target.checked)} className="mt-1 w-5 h-5 accent-[#FF3300]" />
          <span><span className="font-bold block">Anyone gets wholesale price at your minimum quantity</span>
            <span className="text-sm opacity-70">Approved wholesalers always get it, at any quantity. Untick to give wholesale prices to approved wholesalers only.</span></span>
        </label>
        <label className="grid gap-1 max-w-xs"><span className="label text-[10px]">Hold unpaid carts for (minutes)</span><input disabled={!owner} inputMode="numeric" value={hold} onChange={(e) => setHold(e.target.value.replace(/\D/g, ''))} className={input} /></label>
        {msg && <p role="status" className="font-tech text-xs">{msg}</p>}
        {owner && <button disabled={!!busy} className="justify-self-start bg-signal text-white px-8 py-3.5 font-bold uppercase hover:bg-ink hover:text-concrete disabled:opacity-60">{busy ?? 'Save settings'}</button>}
      </form>
      <Locations merchantId={current.id} owner={owner} pro={current.plan === 'pro'} />
      <Team merchantId={current.id} owner={owner} />
    </>
  );
}

type Location = { id: string; name: string; area: string; address: string | null; phone: string | null; hours: string | null; pickup: boolean };
const blankLocation = { name: '', area: '', address: '', phone: '', hours: '', pickup: true };

function Locations({ merchantId, owner, pro }: { merchantId: string; owner: boolean; pro: boolean }) {
  const [list, setList] = useState<Location[]>([]);
  const [form, setForm] = useState(blankLocation);
  const [msg, setMsg] = useState<string | null>(null);
  const load = useCallback(async () => {
    const { data } = await supabase!.from('merchant_locations').select('id, name, area, address, phone, hours, pickup')
      .eq('merchant_id', merchantId).order('sort_order').order('created_at');
    setList((data as Location[]) ?? []);
  }, [merchantId]);
  useEffect(() => { load(); }, [load]);

  async function add(e: FormEvent) {
    e.preventDefault();
    const phone = form.phone.replace(/[\s()-]/g, '');
    const { error } = await supabase!.from('merchant_locations').insert({
      merchant_id: merchantId, name: form.name.trim(), area: form.area.trim(), address: form.address.trim() || null,
      phone: phone || null, hours: form.hours.trim() || null, pickup: form.pickup, sort_order: list.length,
    });
    if (error) {
      setMsg(error.message.includes('location_limit') ? (pro ? 'You have reached 20 branches.' : 'The free plan has one shop location. More branches come with Pro.')
        : error.message.includes('phone') ? 'Enter the phone with 10 to 15 digits.' : 'Add a name and an area.');
      return;
    }
    setForm(blankLocation); setMsg('Added. It shows on your store page.'); load();
  }
  async function remove(id: string) { await supabase!.from('merchant_locations').delete().eq('id', id); load(); }

  const field = 'border-beam bg-paper px-3 py-2.5 font-tech text-sm w-full';
  const full = !pro && list.length >= 1;
  return (
    <section className="p-5 lg:p-8 max-w-2xl grid gap-4 border-beam-t">
      <div>
        <h2 className="text-xl font-extrabold uppercase tracking-tight">Shops & pickup points</h2>
        <p className="text-sm opacity-70">Where buyers can find you or collect orders. Shown on your store with a map link. Free: one location. Pro: up to 20 branches.</p>
      </div>
      {list.length > 0 && (
        <ul className="border-beam divide-y-2 divide-ink/10 bg-paper">
          {list.map((l) => (
            <li key={l.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
              <span className="min-w-0"><span className="font-semibold">{l.name}</span> <span className="text-sm opacity-70">· {l.area}{l.hours ? ` · ${l.hours}` : ''}</span>
                {l.pickup && <span className="font-tech text-[10px] uppercase ml-2 text-signal">Pickup</span>}</span>
              {owner && <button onClick={() => remove(l.id)} className="label text-[10px] underline">Remove</button>}
            </li>
          ))}
        </ul>
      )}
      {owner && !full && (
        <form onSubmit={add} className="grid sm:grid-cols-2 gap-3">
          <input required value={form.name} maxLength={60} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="Name (Balogun shop)" aria-label="Location name" className={field} />
          <input required value={form.area} maxLength={60} onChange={(e) => setForm({ ...form, area: e.target.value })} placeholder="Area (Balogun, Lagos Island)" aria-label="Area" className={field} />
          <input value={form.address} maxLength={200} onChange={(e) => setForm({ ...form, address: e.target.value })} placeholder="Address or landmark (optional)" aria-label="Address" className={`${field} sm:col-span-2`} />
          <input value={form.hours} maxLength={80} onChange={(e) => setForm({ ...form, hours: e.target.value })} placeholder="Hours (Mon–Sat 8am–6pm)" aria-label="Opening hours" className={field} />
          <input value={form.phone} inputMode="tel" onChange={(e) => setForm({ ...form, phone: e.target.value })} placeholder="Phone (optional)" aria-label="Phone" className={field} />
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={form.pickup} onChange={(e) => setForm({ ...form, pickup: e.target.checked })} className="w-5 h-5 accent-[#FF3300]" /> Buyers can collect orders here</label>
          <button className="justify-self-start bg-ink text-concrete px-5 py-3 label hover:bg-signal hover:text-white">Add location</button>
        </form>
      )}
      {owner && full && <p className="text-sm opacity-70">More branches come with Pro. See Market & Pro.</p>}
      {msg && <p role="status" className="font-tech text-xs">{msg}</p>}
    </section>
  );
}

type Member = { user_id: string | null; email: string; role: 'owner' | 'staff'; pending: boolean };

function Team({ merchantId, owner }: { merchantId: string; owner: boolean }) {
  const [team, setTeam] = useState<Member[]>([]);
  const [email, setEmail] = useState('');
  const [msg, setMsg] = useState<string | null>(null);
  const load = useCallback(async () => {
    const { data } = await supabase!.rpc('store_team', { p_merchant_id: merchantId });
    setTeam((data as Member[]) ?? []);
  }, [merchantId]);
  useEffect(() => { load(); }, [load]);

  async function invite(e: FormEvent) {
    e.preventDefault();
    const { error } = await supabase!.rpc('invite_staff', { p_merchant_id: merchantId, p_email: email });
    if (error) setMsg('Enter a valid email address.');
    else { setMsg(`Invited. When ${email.trim()} signs in to Woriki with that email, they join your store.`); setEmail(''); load(); }
  }
  async function remove(m: Member) {
    await supabase!.rpc('remove_staff', { p_merchant_id: merchantId, p_user_id: m.user_id, p_email: m.email });
    load();
  }

  return (
    <section className="p-5 lg:p-8 max-w-2xl grid gap-4 border-beam-t">
      <div>
        <h2 className="text-xl font-extrabold uppercase tracking-tight">Team</h2>
        <p className="text-sm opacity-70">Staff can record stall sales, log WhatsApp orders and tick delivery steps. Only you change settings.</p>
      </div>
      <ul className="border-beam divide-y-2 divide-ink/10 bg-paper">
        {team.map((m) => (
          <li key={m.email} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
            <span className="min-w-0"><span className="font-semibold break-all">{m.email}</span>
              <span className="font-tech text-[10px] uppercase opacity-60 ml-2">{m.role}{m.pending ? ' · invited' : ''}</span></span>
            {owner && m.role === 'staff' && <button onClick={() => remove(m)} className="label text-[10px] underline">Remove</button>}
          </li>
        ))}
      </ul>
      {owner && (
        <form onSubmit={invite} className="flex flex-wrap gap-2">
          <input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} placeholder="staff@example.com" aria-label="Staff email"
            className="border-beam bg-paper px-4 py-3 font-tech text-sm flex-1 min-w-[200px]" />
          <button className="bg-ink text-concrete px-5 py-3 label hover:bg-signal hover:text-white">Invite</button>
        </form>
      )}
      {msg && <p role="status" className="font-tech text-xs">{msg}</p>}
    </section>
  );
}
