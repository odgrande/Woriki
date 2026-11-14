import { useCallback, useEffect, useState, type FormEvent, type ReactNode } from 'react';
import { soon } from '../../lib/flags';
import { Link } from 'react-router-dom';
import { ImagePlus } from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { useMerchant } from '../../lib/merchant';
import { friendlyError, useSession } from '../../lib/auth';
import { PageHead } from './AppLayout';
import { photoUrl, uploadPhoto } from './ProductForm';
import { cleanHandle, SOCIALS, type Socials } from '../../components/Socials';
import { STATES } from '../store/ui';
import { Completion, LiveSwitch } from './GoingLive';
import DeleteStore from './DeleteStore';
import { NewsSetting } from '../../components/NewsConsent';
import BankDetails from '../../components/BankDetails';
import { SellerPhoneAlerts } from '../../components/PhoneAlerts';
import { NeedsAuthenticator, SignInSecurity } from '../../components/Authenticator';
import { useStrength } from '../../lib/security';
import BirthdayPicker from '../../components/BirthdayPicker';
import { ALL_PERMS, has, PRO_LIMITS, STAFF_PERMS, type StaffPerm } from '../../lib/plan';
import { isTestMode, usePublicSettings } from '../../lib/settings';
import OpeningHours from './OpeningHours';

export default function Settings() {
  const { current, reload } = useMerchant();
  const session = useSession();
  const [name, setName] = useState('');
  const [market, setMarket] = useState('');
  const [whatsapp, setWhatsapp] = useState('');
  const [city, setCity] = useState('');
  const [kind, setKind] = useState<'wholesale' | 'retail' | 'both'>('both');
  const [qtyUnlocks, setQtyUnlocks] = useState(true);
  const [hold, setHold] = useState('15');
  const [payNote, setPayNote] = useState('');
  const [bday, setBday] = useState({ day: '', month: '' });
  const [bdayMsg, setBdayMsg] = useState<string | null>(null);
  const [directHold, setDirectHold] = useState('24');
  const [logo, setLogo] = useState<string | null>(null);
  const [socials, setSocials] = useState<Socials>({});
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);

  useEffect(() => {
    if (!current || !supabase) return;
    setName(current.name); setMarket(current.market ?? ''); setWhatsapp(current.whatsapp_phone ?? ''); setCity(current.city ?? ''); setKind(current.kind);
    setQtyUnlocks(current.qty_unlocks_wholesale); setHold(String(current.hold_minutes));
    setPayNote(current.pay_note ?? ''); setDirectHold(String(current.direct_hold_hours ?? 24));
    supabase.from('seller_birthdays').select('birth_day, birth_month').maybeSingle().then(({ data }) => {
      const b = data as { birth_day: number; birth_month: number } | null;
      if (b) setBday({ day: String(b.birth_day), month: String(b.birth_month) });
    });
    // The store's own record: every saved account (the store page shows only one on Free).
    supabase.from('merchants').select('logo_path, socials').eq('id', current.id).maybeSingle().then(({ data }) => {
      const h = data as { logo_path: string | null; socials: Socials | null } | null;
      setLogo(h?.logo_path ?? null); setSocials(h?.socials ?? {});
    });
  }, [current?.id]); // eslint-disable-line react-hooks/exhaustive-deps -- a background refresh never wipes what is being typed

  if (!current) return null;
  const owner = current.role === 'owner';
  const pro = current.plan === 'pro' || current.enterprise;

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
      market: market.trim() || null, whatsapp_phone: whatsapp.replace(/[\s()-]/g, '') || null, city: city.trim() || null, kind,
      qty_unlocks_wholesale: qtyUnlocks, hold_minutes: h,
      pay_note: payNote.trim() || null, direct_hold_hours: Number(directHold) || 24,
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
      <div className="p-5 lg:p-8 pb-0 lg:pb-0 grid gap-8"><Completion /><LiveSwitch /></div>
      <form onSubmit={save} className="p-5 lg:p-8 grid gap-6">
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
        <div className="grid gap-1"><span className="label text-[10px]">Store name</span>
          <input disabled value={name} readOnly aria-label="Store name" className={`${input} opacity-60 cursor-not-allowed`} />
          {/* Fixed once the store is made: buyers, invoices and bank checks go by it. Woriki changes it on request. */}
          <span className="text-xs opacity-75">To change your store name, <a className="underline font-bold" href={`mailto:support@woriki.app?subject=${encodeURIComponent(`Change my store name: ${current.name}`)}&body=${encodeURIComponent(`Store link: woriki.app/s/${current.slug}\nNew name: \nWhy: `)}`}>email Woriki</a>. We check it and change it for you, usually within a working day.</span>
        </div>
        <div className="grid sm:grid-cols-3 gap-4">
          <label className="grid gap-1"><span className="label text-[10px]">Market</span><input disabled={!owner} value={market} onChange={(e) => setMarket(e.target.value)} placeholder="Balogun" className={input} /></label>
          <label className="grid gap-1"><span className="label text-[10px]">WhatsApp number</span><input disabled={!owner} inputMode="tel" value={whatsapp} onChange={(e) => setWhatsapp(e.target.value)} placeholder="+2348031234567" className={input} /></label>
          <label className="grid gap-1"><span className="label text-[10px]">Town or city you send from</span><input disabled={!owner} value={city} onChange={(e) => setCity(e.target.value)} maxLength={60} placeholder="Lagos Island" className={input} /></label>
        </div>
        <p className="text-xs opacity-70 -mt-2">Your WhatsApp number and town are needed to sell online: buyers and couriers use them.</p>
        <label className="grid gap-1"><span className="label text-[10px]">Who do you sell to?</span>
          <select disabled={!owner} value={kind} onChange={(e) => setKind(e.target.value as typeof kind)} className={input}>
            <option value="both">Wholesale and retail</option>
            <option value="wholesale">Wholesale only: buyers must reach each product's minimum</option>
            <option value="retail">Retail only</option>
          </select></label>
        <fieldset className="grid gap-3">
          <legend className="label text-[10px] mb-2">Social accounts (shown on your store){!pro && <span className="normal-case opacity-70"> · Free: WhatsApp + one. <a href="/app/grow#upgrade" className="underline">Pro</a> shows them all.</span>}</legend>
          <div className="grid sm:grid-cols-2 gap-3">
            {SOCIALS.map((so) => {
              // Free: WhatsApp + one account. Once one is filled, the others wait for Pro.
              const filled = Object.entries(socials).filter(([, v]) => (v ?? '').trim()).map(([k]) => k);
              const locked = !pro && filled.length >= 1 && !filled.includes(so.key);
              return (
              <label key={so.key} className="grid gap-1"><span className="font-tech text-[10px] uppercase opacity-70">{so.label}</span>
                <div className="flex border-beam bg-paper"><span className="px-3 py-3 font-tech text-xs opacity-60 border-r-2 border-ink">@</span>
                  <input disabled={!owner || locked} value={socials[so.key] ?? ''} onChange={(e) => setSocials({ ...socials, [so.key]: e.target.value })} placeholder={locked ? 'Pro' : so.placeholder}
                    className="px-3 py-3 font-tech text-sm w-full min-w-0 bg-paper disabled:opacity-60" /></div>
              </label>
            ); })}
          </div>
        </fieldset>
        <label className="flex items-start gap-3 border-beam bg-paper p-4">
          <input type="checkbox" disabled={!owner} checked={qtyUnlocks} onChange={(e) => setQtyUnlocks(e.target.checked)} className="mt-1 w-5 h-5 accent-[#FF3300]" />
          <span><span className="font-bold block">Anyone gets wholesale price at your minimum quantity</span>
            <span className="text-sm opacity-70">Approved wholesalers always get it, at any quantity. Untick to give wholesale prices to approved wholesalers only.</span></span>
        </label>
        <label className="grid gap-1 max-w-xs"><span className="label text-[10px]">Hold unpaid carts for (minutes)</span><input disabled={!owner} inputMode="numeric" value={hold} onChange={(e) => setHold(e.target.value.replace(/\D/g, ''))} className={input} /></label>
        <fieldset className="grid gap-2 border-beam bg-paper p-4">
          <legend className="label text-[10px] px-1">Your birthday (optional)</legend>
          <p className="text-sm opacity-75">Day and month only. Woriki sends you a birthday greeting on the day; it is used for nothing else, and only you see it.</p>
          <div className="flex flex-wrap items-center gap-2">
            <BirthdayPicker day={bday.day} month={bday.month} onChange={(day, month) => { setBday({ day, month }); setBdayMsg(null); }} className={input} />
            <button type="button" className="btn" onClick={async () => {
              const { error } = await supabase!.rpc('set_my_birthday', { p_day: bday.day && bday.month ? Number(bday.day) : null, p_month: bday.day && bday.month ? Number(bday.month) : null });
              setBdayMsg(error ? 'Could not save. Try again.' : bday.day && bday.month ? 'Saved.' : 'Removed.');
            }}>Save birthday</button>
            {bdayMsg && <span className="font-tech text-xs">{bdayMsg}</span>}
          </div>
        </fieldset>
        <fieldset id="pay-to" className="grid gap-3 border-beam bg-paper p-4 scroll-mt-24">
          <legend className="label text-[10px] px-1">Where buyers pay you</legend>
          <p className="text-sm opacity-75">Buyers pay you directly by bank transfer, into this account. It shows on every invoice, WhatsApp order and tracking page. Woriki never takes or holds your money.</p>
          <div className="grid gap-1"><span className="label text-[10px]">Where buyers pay you · added to your WhatsApp messages and invoices</span>
            <BankDetails disabled={!owner} value={payNote} onChange={setPayNote} input={input} merchantId={current.id} />
            {current.pay_note_pending
              ? <p className="text-sm border-l-4 border-signal pl-3 mt-2"><b>Waiting for Woriki to check your new details:</b> {current.pay_note_pending}. Buyers keep seeing the old ones until then (usually within a working day).</p>
              : current.pay_note && <p className="text-xs opacity-70 mt-2">Changing them needs your authenticator code, and Woriki checks the change before buyers see it. This keeps buyers’ money safe if someone gets into your account.</p>}
          </div>
          <label className="grid gap-1 max-w-xs"><span className="label text-[10px]">Hold their pieces for</span>
            <select disabled={!owner} value={directHold} onChange={(e) => setDirectHold(e.target.value)} className={input}>
              {[6, 12, 24, 48, 72].map((h) => <option key={h} value={h}>{h} hours</option>)}
            </select></label>
        </fieldset>
        {msg && <p role="status" className="font-tech text-xs">{msg}</p>}
        {owner && <button disabled={!!busy} className="justify-self-start bg-signal text-white px-8 py-3.5 font-bold uppercase hover:bg-ink hover:text-concrete disabled:opacity-60">{busy ?? 'Save settings'}</button>}
      </form>
      <OpeningHours merchantId={current.id} owner={owner} />
      <BusParks merchantId={current.id} owner={owner} />
      <Locations merchantId={current.id} owner={owner} pro={current.plan === 'pro'} />
      <Team merchantId={current.id} owner={owner} store={current.name} pro={has(current.plan, 'custom_domain') || current.enterprise} enterprise={current.enterprise} />
      <SignInSecurity />
      {supabase && session && <SellerPhoneAlerts client={supabase} userId={session.user.id} pro={has(current.plan, 'custom_domain') || current.enterprise} />}
      <section className="p-5 lg:p-8 grid gap-4 border-beam-t">
        <div>
          <h2 className="text-xl font-extrabold uppercase tracking-tight">Emails to you</h2>
          <p className="text-sm opacity-70">Just for you ({session?.user.email ?? 'this account'}), not your whole team.</p>
        </div>
        <NewsSetting client={supabase} source="seller_settings" />
      </section>
      {soon('couriers') && soon('cards') ? (
        <section id="advanced" className="p-5 lg:p-8 grid gap-2 border-beam-t">
          <h2 className="text-xl font-extrabold uppercase tracking-tight">Coming soon</h2>
          <p className="text-sm opacity-70">Card payments and courier booking are on their way. Today buyers pay into your own bank account, and goods go with the bus, courier or rider you already use.</p>
        </section>
      ) : (
        <Advanced>
          <Delivery merchantId={current.id} owner={owner} name={current.name} whatsapp={current.whatsapp_phone} />
        </Advanced>
      )}
      <DeleteStore />
    </>
  );
}

/**
 * Advanced (optional): extras most traders never need. Buyers already pay into
 * the store's own bank account (WhatsApp orders, invoices) and goods go with the courier or bus the store
 * already uses; courier booking (Shipbubble) and card payments (Bachs) are here
 * for the shops that want them. Opens by itself from a #advanced or #delivery link.
 */
function Advanced({ children }: { children: ReactNode }) {
  const [open, setOpen] = useState(() => ['#advanced', '#delivery'].includes(window.location.hash));
  return (
    <details id="advanced" open={open} onToggle={(e) => setOpen((e.target as HTMLDetailsElement).open)} className="border-beam-t">
      <summary className="p-5 lg:px-8 cursor-pointer select-none flex items-center justify-between gap-4 hover:bg-paper min-h-[64px]">
        <span className="grid gap-1">
          <span className="text-xl font-extrabold uppercase tracking-tight">Advanced · optional</span>
          <span className="text-sm opacity-70">Courier booking and card payments. Most shops never need these.</span>
        </span>
        <span className="label text-[10px] shrink-0">{open ? 'Close' : 'Open'}</span>
      </summary>
      <div id="delivery">{children}</div>
      <section className="p-5 lg:p-8 grid gap-3 border-beam-t">
        <h2 className="text-xl font-extrabold uppercase tracking-tight">Card payments</h2>
        <p className="text-sm opacity-70">Buyers can already pay by transfer straight into your own bank account, on WhatsApp orders and invoices. Want them to pay by card on your store too? Open a payment account with Bachs, Woriki's payment provider, working with licensed banks.</p>
        <Link to="/app/payouts" className="btn justify-self-start">Set up card payments</Link>
      </section>
    </details>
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
      setMsg(error.message.includes('location_limit') ? (pro ? 'You have reached your plan’s shops. Enterprise allows up to 50.' : 'The free plan has one shop location. More branches come with Pro.')
        : error.message.includes('phone') ? 'Enter the phone with 10 to 15 digits.' : 'Add a name and an area.');
      return;
    }
    setForm(blankLocation); setMsg('Added. It shows on your store page.'); load();
  }
  async function remove(id: string) { await supabase!.from('merchant_locations').delete().eq('id', id); load(); }

  const field = 'border-beam bg-paper px-3 py-2.5 font-tech text-sm w-full';
  const full = !pro && list.length >= 1;
  return (
    <section className="p-5 lg:p-8 grid gap-4 border-beam-t">
      <div>
        <h2 className="text-xl font-extrabold uppercase tracking-tight">Shops & pickup points</h2>
        <p className="text-sm opacity-70">Where buyers can find you or collect orders. Shown on your store with a map link. Free: one location. Pro: up to 5. Enterprise: up to 50.</p>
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

type Member = { user_id: string | null; email: string; role: 'owner' | 'staff'; pending: boolean; invited_at: string | null; permissions?: StaffPerm[] };

const INVITE_ERRORS: Record<string, string> = {
  invalid_email: 'Enter a valid email address, like ada@gmail.com.',
  invite_yourself: 'That is your own email. You are already the owner.',
  already_member: 'That person is already on your team.',
  invite_just_sent: 'An invite went to that email a few minutes ago. Wait 10 minutes before sending another, or send it on WhatsApp.',
  owner_only: 'Only the store owner can invite people.',
  pro_only_staff: 'Staff accounts come with Pro: you plus 2 staff. Try Pro free for 30 days in Market & Pro.',
  staff_limit: 'Pro has you plus 2 staff. Remove one first, or talk to us about Enterprise for more.',
  bad_permissions: 'Tick at least one thing this person may do.',
};

/** The invite as a WhatsApp message: works today, even before invite emails reach people. */
const inviteText = (store: string, email: string) =>
  `Hello! You are invited to help run ${store} on Woriki. Sign in with ${email} here and you join the store straight away: ${window.location.origin}/login?next=/app`;

function Team({ merchantId, owner, store, pro, enterprise }: { merchantId: string; owner: boolean; store: string; pro: boolean; enterprise: boolean }) {
  const [team, setTeam] = useState<Member[]>([]);
  const [email, setEmail] = useState('');
  const [perms, setPerms] = useState<StaffPerm[]>(['stock', 'orders']);
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const load = useCallback(async () => {
    const { data } = await supabase!.rpc('store_team', { p_merchant_id: merchantId });
    setTeam((data as Member[]) ?? []);
  }, [merchantId]);
  useEffect(() => { load(); }, [load]);

  async function send(to: string, chosen: StaffPerm[] = perms) {
    if (chosen.length === 0) { setMsg(INVITE_ERRORS.bad_permissions); return false; }
    setBusy(true); setMsg(null);
    let { error } = await supabase!.rpc('invite_staff', { p_merchant_id: merchantId, p_email: to, p_permissions: chosen });
    // Before the permissions update reaches the database, invite the old way.
    if (error && /function|schema cache/i.test(error.message)) ({ error } = await supabase!.rpc('invite_staff', { p_merchant_id: merchantId, p_email: to }));
    setBusy(false);
    if (error) { setMsg(INVITE_ERRORS[error.message] ?? (error.message.includes('needs_authenticator') ? friendlyError(error.message) : 'Could not send the invite. Try again.')); return false; }
    setMsg(`Invite sent to ${to.trim()}. They join your store as soon as they sign in to Woriki with that email. You can also send it on WhatsApp below.`);
    load(); return true;
  }
  async function invite(e: FormEvent) {
    e.preventDefault();
    if (await send(email)) setEmail('');
  }
  async function remove(m: Member) {
    const { error } = await supabase!.rpc('remove_staff', { p_merchant_id: merchantId, p_user_id: m.user_id, p_email: m.email });
    if (error) { setMsg(friendlyError(error.message)); return; }
    setMsg(m.pending ? `Invite to ${m.email} cancelled.` : `${m.email} removed from your team.`);
    load();
  }
  async function toggle(m: Member, p: StaffPerm) {
    const now = m.permissions ?? [];
    const next = now.includes(p) ? now.filter((x) => x !== p) : ALL_PERMS.filter((x) => x === p || now.includes(x));
    if (next.length === 0) { setMsg('Leave at least one thing ticked, or remove this person.'); return; }
    setTeam((t) => t.map((x) => (x.email === m.email ? { ...x, permissions: next } : x)));
    const { error } = await supabase!.rpc('set_staff_permissions', { p_merchant_id: merchantId, p_user_id: m.user_id, p_email: m.email, p_permissions: next });
    setMsg(error ? (error.message.includes('needs_authenticator') ? friendlyError(error.message) : 'Could not save that change. Try again.') : `Saved. ${m.email} can now: ${STAFF_PERMS.filter(([k]) => next.includes(k)).map(([, l]) => l.toLowerCase()).join(', ')}.`);
    if (error) load();
  }
  const staffCount = team.filter((m) => m.role === 'staff').length;
  const full = !enterprise && staffCount >= PRO_LIMITS.staff;

  return (
    <section className="p-5 lg:p-8 grid gap-4 border-beam-t">
      <div className="grid gap-1">
        <h2 className="text-xl font-extrabold uppercase tracking-tight">Team</h2>
        <p className="text-sm opacity-70">Free is you alone. Pro is you plus {PRO_LIMITS.staff} staff; Enterprise has as many as you need. Tick what each person may do. Money, payouts, your plan, design and store settings always stay with you.</p>
        {!pro && staffCount > 0 && <p className="text-sm text-signal">Your store is on Free, so your staff can see the store but cannot change anything until you are on Pro again.</p>}
      </div>
      {owner && <TeamStepUp />}
      <ul className="border-beam divide-y-2 divide-ink/10 bg-paper">
        {team.map((m) => (
          <li key={m.email} className="grid gap-2 px-4 py-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <span className="min-w-0"><span className="font-semibold break-all">{m.email}</span>
                <span className="font-tech text-[10px] uppercase opacity-60 ml-2">{m.role}{m.pending ? ' · invited, not joined yet' : ''}</span></span>
              {owner && m.role === 'staff' && <button onClick={() => remove(m)} className="label text-[10px] underline">{m.pending ? 'Cancel invite' : 'Remove'}</button>}
            </div>
            {m.role === 'staff' && m.permissions && (
              <div className="flex flex-wrap gap-1.5" role="group" aria-label={`What ${m.email} may do`}>
                {STAFF_PERMS.map(([k, l, hint]) => {
                  const on = m.permissions!.includes(k);
                  return owner
                    ? <button key={k} type="button" role="checkbox" aria-checked={on} title={hint} onClick={() => toggle(m, k)}
                        className={`px-2.5 py-1.5 border-2 label text-[10px] ${on ? 'bg-ink text-concrete border-ink' : 'border-ink/30 opacity-70 hover:opacity-100'}`}>{on ? '✓ ' : ''}{l}</button>
                    : on && <span key={k} className="px-2.5 py-1.5 border-2 border-ink label text-[10px]">{l}</span>;
                })}
              </div>
            )}
            {owner && m.pending && (
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-tech text-[10px] uppercase opacity-60">Invite sent {m.invited_at ? new Date(m.invited_at).toLocaleString('en-NG', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : ''}</span>
                <a href={`https://wa.me/?text=${encodeURIComponent(inviteText(store, m.email))}`} target="_blank" rel="noreferrer"
                  className="bg-[#25D366] text-black px-3 py-1.5 label text-[10px] hover:opacity-90">Send on WhatsApp</a>
                <button disabled={busy} onClick={() => send(m.email, m.permissions ?? perms)} className="border-2 border-ink px-3 py-1 label text-[10px] hover:bg-ink hover:text-concrete disabled:opacity-50">Resend email</button>
              </div>
            )}
          </li>
        ))}
      </ul>
      {owner && full && <p className="text-sm border-beam bg-paper p-4">You have {PRO_LIMITS.staff} staff, the most on Pro. Remove one to invite someone else, or talk to us about Enterprise for a bigger team.</p>}
      {owner && !full && (
        <form onSubmit={invite} className="grid gap-3 border-beam bg-paper p-4">
          <p className="label text-[11px]">Invite staff</p>
          <div className="flex flex-wrap gap-2">
            <input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} placeholder="staff@example.com" aria-label="Staff email"
              className="border-beam bg-paper px-4 py-3 font-tech text-sm flex-1 min-w-[200px]" />
            <button disabled={busy} className="bg-ink text-concrete px-5 py-3 label hover:bg-signal hover:text-white disabled:opacity-60">{busy ? 'Sending…' : 'Invite'}</button>
          </div>
          <fieldset className="grid gap-1.5">
            <legend className="font-tech text-[10px] uppercase opacity-60 mb-1">They may</legend>
            {STAFF_PERMS.map(([k, l, hint]) => (
              <label key={k} className="flex items-start gap-2 text-sm">
                <input type="checkbox" checked={perms.includes(k)} onChange={() => setPerms((p) => (p.includes(k) ? p.filter((x) => x !== k) : ALL_PERMS.filter((x) => x === k || p.includes(x))))} className="mt-1 w-4 h-4 accent-black shrink-0" />
                <span><b>{l}</b> <span className="opacity-70">· {hint}</span></span>
              </label>
            ))}
          </fieldset>
        </form>
      )}
      <p className="text-xs opacity-60">They must sign in with exactly the email you invite. If they use another email, invite that one instead. You can change what each person may do at any time.</p>
      {msg && <p role="status" className="font-tech text-xs">{msg}</p>}
    </section>
  );
}

type ShipStatus = { connected: boolean; sender: { name?: string; phone?: string; address?: string } | null; auto_book?: boolean; charge_buyer?: boolean; ask_above_kobo?: number | null };
type WorikiStatus = { live: boolean; offered: boolean; pickup: { sender: { address?: string; name?: string; phone?: string }; updated_at: string } | null };

/**
 * Woriki Delivery (plan 2): when Woriki has switched it on for this store,
 * the owner only saves the pickup address. Buyers pick and pay for a courier
 * at checkout; Woriki books it after payment. No courier account, no key, no wallet.
 */
function WorikiDelivery({ merchantId, owner, name, whatsapp, onOffered }: { merchantId: string; owner: boolean; name: string; whatsapp: string | null; onOffered: (on: boolean) => void }) {
  const [st, setSt] = useState<WorikiStatus | null>(null);
  const [edit, setEdit] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const load = useCallback(async () => {
    const { data, error } = await supabase!.functions.invoke('woriki-delivery', { body: { action: 'status', merchant_id: merchantId } });
    const v = error ? null : (data as WorikiStatus);
    setSt(v); onOffered(!!v?.offered);
  }, [merchantId]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { load(); }, [load]);
  if (!st?.offered) return null;

  async function save(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const d = new FormData(e.currentTarget);
    setBusy(true); setMsg(null);
    const { data, error } = await supabase!.functions.invoke('woriki-delivery', { body: {
      action: 'pickup', merchant_id: merchantId, name: String(d.get('name') ?? ''), phone: String(d.get('phone') ?? ''), address: String(d.get('address') ?? ''),
      city: String(d.get('city') ?? ''), state: String(d.get('state') ?? ''),
    } });
    setBusy(false);
    if (error) {
      let m = 'Could not save the pickup address. Try again.';
      try { const b = await (error as { context?: Response }).context?.json(); if (b?.error) m = b.error; } catch { /* keep */ }
      setMsg(m); return;
    }
    setMsg(`Saved. Couriers pick up from: ${data.address}`); setEdit(false); load();
  }

  return (
    <div className="border-2 border-signal bg-paper p-4 grid gap-3 text-sm">
      <p className="label text-[10px] text-signal">Woriki Delivery</p>
      <p>Buyers choose a courier and pay for it at checkout. When they pay, Woriki books the courier for you, and the waybill and tracking follow. You do not need a courier account or a wallet: just pack the order.</p>
      {st.pickup && !edit ? (
        <>
          <p><b>Pickup address:</b> {st.pickup.sender.address}</p>
          {st.live ? <p className="label text-[10px] text-emerald-600">On · buyers see courier prices at checkout</p> : null}
          {owner && <button onClick={() => setEdit(true)} className="justify-self-start label text-[10px] underline">Change pickup address</button>}
        </>
      ) : owner ? (
        <form onSubmit={save} className="grid gap-3">
          <p className="opacity-80">{st.pickup ? 'New pickup address:' : 'One last step: where do couriers collect your orders from?'}</p>
          <div className="grid sm:grid-cols-2 gap-3">
            <input name="name" required defaultValue={st.pickup?.sender.name ?? name} placeholder="Name on the parcels" aria-label="Sender name" className="field" />
            <input name="phone" required defaultValue={st.pickup?.sender.phone ?? whatsapp ?? ''} inputMode="tel" placeholder="Phone the courier calls" aria-label="Sender phone" className="field" />
          </div>
          <input name="address" required placeholder="Street and landmark, e.g. Shop 12, Balogun Market, Breadfruit Street" aria-label="Pickup street address" className="field" />
          <div className="grid grid-cols-2 gap-3">
            <input name="city" required placeholder="City or area, e.g. Lagos Island" aria-label="City or area" className="field" />
            <select name="state" defaultValue="Lagos" aria-label="State" className="field">{STATES.map((x) => <option key={x}>{x}</option>)}</select>
          </div>
          <div className="flex gap-2">
            <button disabled={busy} className="bg-ink text-concrete px-5 py-3 label hover:bg-signal hover:text-white disabled:opacity-60">{busy ? 'Checking the address…' : 'Save pickup address'}</button>
            {st.pickup && <button type="button" onClick={() => setEdit(false)} className="btn">Cancel</button>}
          </div>
        </form>
      ) : <p className="opacity-70">The store owner sets the pickup address.</p>}
      {msg && <p role="status" className="font-tech text-xs">{msg}</p>}
    </div>
  );
}

/**
 * Delivery: connect the store's own Shipbubble account once. After that,
 * "Book courier" on an order shows live prices from GIG, Kwik, DHL and
 * others, and the courier's updates move the order and the buyer's
 * tracking map by themselves.
 */
function Delivery({ merchantId, owner, name, whatsapp }: { merchantId: string; owner: boolean; name: string; whatsapp: string | null }) {
  const [status, setStatus] = useState<ShipStatus | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [woriki, setWoriki] = useState(false);
  const [limit, setLimit] = useState('');
  const testing = isTestMode(usePublicSettings());
  const load = useCallback(async () => {
    const { data } = await supabase!.rpc('shipping_status', { p_merchant: merchantId });
    const row = (data as ShipStatus[] | null)?.[0];
    setStatus(row ?? { connected: false, sender: null });
    setLimit(row?.ask_above_kobo == null ? '' : String(Math.round(row.ask_above_kobo / 100)));
  }, [merchantId]);
  // Buyers pay the courier at checkout, and the most Woriki books by itself (empty: no limit).
  async function saveRules(chargeBuyer: boolean, limitNaira: string) {
    const n = limitNaira.trim() === '' ? null : Number(limitNaira.replace(/[^\d]/g, ''));
    if (n !== null && (!Number.isFinite(n) || n > 1_000_000)) { setMsg('Type an amount in naira, up to ₦1,000,000, or leave it empty for no limit.'); return; }
    setBusy(true); setMsg(null);
    const { error } = await supabase!.rpc('set_courier_rules', { p_merchant: merchantId, p_charge_buyer: chargeBuyer, p_ask_above_kobo: n === null ? null : n * 100 });
    setBusy(false);
    if (error) setMsg('Could not save. Try again.');
    else { setMsg('Saved.'); load(); }
  }
  useEffect(() => { load(); }, [load]);

  async function call(body: Record<string, unknown>) {
    setBusy(true); setMsg(null);
    const { data, error } = await supabase!.functions.invoke('shipping', { body: { merchant_id: merchantId, ...body } });
    setBusy(false);
    if (error) {
      let m = 'Could not reach the courier service. Try again.';
      try { const b = await (error as { context?: Response }).context?.json(); if (b?.error) m = b.error; } catch { /* keep */ }
      setMsg(m); return null;
    }
    return data;
  }
  async function connect(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const d = new FormData(e.currentTarget);
    const r = await call({ action: 'connect', api_key: String(d.get('key') ?? ''), name: String(d.get('name') ?? ''), phone: String(d.get('phone') ?? ''), address: String(d.get('address') ?? ''), city: String(d.get('city') ?? ''), state: String(d.get('state') ?? '') });
    if (r?.ok) { setMsg(`Connected. Pickup address: ${r.address}.`); (e.target as HTMLFormElement).reset(); load(); }
  }

  const field = 'field';
  return (
    <section className="p-5 lg:p-8 grid gap-4 border-beam-t">
      <div>
        <h2 className="text-xl font-extrabold uppercase tracking-tight">Delivery</h2>
        <p className="text-sm opacity-70">Book couriers from your orders and let them update the order and the buyer's tracking map by themselves. No more typing waybills.</p>
      </div>
      <WorikiDelivery merchantId={merchantId} owner={owner} name={name} whatsapp={whatsapp} onOffered={setWoriki} />
      {woriki ? null : status?.connected ? (
        <div className="border-beam bg-paper p-4 grid gap-2 text-sm">
          <p className="label text-[10px] text-signal">Shipbubble connected</p>
          <p>Pickup: {status.sender?.address}</p>
          <label className="flex items-start gap-3 border-2 border-ink p-3 my-1">
            <input type="checkbox" disabled={!owner || busy} checked={!!status.auto_book} className="mt-0.5 w-5 h-5 accent-[#FF3300]"
              onChange={async (e) => { const on = e.target.checked; setBusy(true); const { error } = await supabase!.rpc('set_auto_book', { p_merchant: merchantId, p_on: on }); setBusy(false); if (error) setMsg('Could not save. Try again.'); else { setMsg(on ? 'On: every paid delivery order gets its courier booked by itself.' : 'Off: book couriers from Orders.'); load(); } }} />
            <span><b className="block">Book couriers by themselves</b><span className="opacity-70">When an order is paid, Woriki books the courier the buyer paid for (or the cheapest, within your limit below), and the waybill and tracking follow. Thousands of orders, no typing.</span></span>
          </label>
          <label className="flex items-start gap-3 border-2 border-ink p-3 my-1">
            <input type="checkbox" disabled={!owner || busy} checked={status.charge_buyer !== false} className="mt-0.5 w-5 h-5 accent-[#FF3300]"
              onChange={(e) => saveRules(e.target.checked, limit)} />
            <span><b className="block">Buyers pay the courier at checkout</b><span className="opacity-70">Buyers see live courier prices when they type their address, pick one, and pay its exact price with their order, to you. Your Shipbubble wallet pays the courier as usual, so a Lagos to Ekiti delivery never comes out of your profit.</span></span>
          </label>
          <form onSubmit={(e) => { e.preventDefault(); saveRules(status.charge_buyer !== false, limit); }} className="border-2 border-ink p-3 grid gap-2">
            <b>Book by itself only up to</b>
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-bold">₦</span>
              <input disabled={!owner || busy} inputMode="numeric" value={limit} onChange={(e) => setLimit(e.target.value.replace(/[^\d]/g, ''))} placeholder="No limit" aria-label="Most Woriki books by itself, in naira" className={`${field} max-w-[10rem]`} />
              {owner && <button disabled={busy} className="btn">Save</button>}
            </div>
            <span className="text-xs opacity-70">When the buyer did not pay for the courier (say, a WhatsApp order), a dearer courier waits for you, with a note on the order. A courier the buyer paid for is always booked. Leave it empty for no limit.</span>
          </form>
          <p className="opacity-70">Set this webhook in Shipbubble (Settings, Webhooks) so updates arrive live:</p>
          <code className="font-tech text-xs break-all bg-concrete px-2 py-1">{(import.meta.env.VITE_SUPABASE_URL as string) + '/functions/v1/shipbubble-webhook'}</code>
          {owner && <button disabled={busy} onClick={async () => { if ((await call({ action: 'disconnect' }))?.ok) load(); }} className="justify-self-start label text-[10px] underline mt-1">Disconnect</button>}
        </div>
      ) : owner ? (
        <form onSubmit={connect} className="grid gap-3">
          {testing && <p role="note" className="border-2 border-signal bg-paper p-3 text-sm"><b className="text-signal">Test mode:</b> use your Shipbubble <b>test</b> key (it starts with sb_sandbox_). Bookings are practice runs: no rider comes and your wallet is not charged.</p>}
          <ol className="text-sm grid gap-1 list-decimal pl-5 opacity-80">
            <li>{testing ? 'Create a free account at shipbubble.com.' : 'Create a free account at shipbubble.com and fund the wallet you pay couriers from.'}</li>
            <li>{testing ? 'In Shipbubble: Settings, API keys. Copy the test key (it starts with sb_sandbox_).' : 'In Shipbubble: Settings, API keys. Copy the key (it starts with sb_).'}</li>
            <li>Paste it here with the address couriers pick up from.</li>
          </ol>
          <input name="key" required autoComplete="off" spellCheck={false} placeholder={testing ? 'sb_sandbox_…' : 'sb_prod_…'} aria-label="Shipbubble API key" className={`${field} font-tech`} />
          <div className="grid sm:grid-cols-2 gap-3">
            <input name="name" required defaultValue={name} placeholder="Sender name" aria-label="Sender name" className={field} />
            <input name="phone" required defaultValue={whatsapp ?? ''} inputMode="tel" placeholder="Sender phone" aria-label="Sender phone" className={field} />
          </div>
          <input name="address" required placeholder="Street and landmark, e.g. 14 Martins Street" aria-label="Pickup street address" className={field} />
          <div className="grid grid-cols-2 gap-3">
            <input name="city" required placeholder="City or area, e.g. Lagos Island" aria-label="City or area" className={field} />
            <select name="state" defaultValue="Lagos" aria-label="State" className={field}>{STATES.map((x) => <option key={x}>{x}</option>)}</select>
          </div>
          <button disabled={busy} className="justify-self-start bg-ink text-concrete px-5 py-3 label hover:bg-signal hover:text-white disabled:opacity-60">{busy ? 'Checking…' : 'Connect Shipbubble'}</button>
          <p className="text-xs opacity-60">Your key is sent once and kept on the server. Nobody, including your staff, can see it again.</p>
        </form>
      ) : <p className="text-sm opacity-70">The store owner connects the courier account.</p>}
      {msg && <p role="status" className="font-tech text-xs">{msg}</p>}
    </section>
  );
}

/**
 * Bus parks: wholesale buyers in other states often collect from a motor park.
 * The buyer names the park; the seller puts the goods on a bus and snaps the
 * waybill. The bus fee can differ by where the buyer is: zones of states, each
 * with its own fee, and one fee for everywhere else. Empty means the buyer pays at the park.
 */
type Zone = { name: string; states: string[]; fee_kobo: number };
const ZONE_STARTERS: Zone[] = [
  { name: 'Lagos & South-West', states: ['Lagos', 'Ogun', 'Oyo', 'Osun', 'Ondo', 'Ekiti'], fee_kobo: 0 },
  { name: 'South-East', states: ['Abia', 'Anambra', 'Ebonyi', 'Enugu', 'Imo'], fee_kobo: 0 },
  { name: 'South-South', states: ['Akwa Ibom', 'Bayelsa', 'Cross River', 'Delta', 'Edo', 'Rivers'], fee_kobo: 0 },
  { name: 'North', states: ['Abuja (FCT)', 'Adamawa', 'Bauchi', 'Benue', 'Borno', 'Gombe', 'Jigawa', 'Kaduna', 'Kano', 'Katsina', 'Kebbi', 'Kogi', 'Kwara', 'Nasarawa', 'Niger', 'Plateau', 'Sokoto', 'Taraba', 'Yobe', 'Zamfara'], fee_kobo: 0 },
];
function BusParks({ merchantId, owner }: { merchantId: string; owner: boolean }) {
  const [on, setOn] = useState(true);
  const [fee, setFee] = useState('');
  const [zones, setZones] = useState<Zone[]>([]);
  const [openZone, setOpenZone] = useState<number | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    supabase?.from('merchants').select('park_sending, park_fee_kobo, park_zones').eq('id', merchantId).maybeSingle().then(({ data }) => {
      const row = data as { park_sending?: boolean; park_fee_kobo?: number; park_zones?: Zone[] } | null;
      if (!row) return;
      setOn(row.park_sending !== false);
      setFee(row.park_fee_kobo ? String(Math.round(row.park_fee_kobo / 100)) : '');
      setZones(Array.isArray(row.park_zones) ? row.park_zones : []);
    });
  }, [merchantId]);
  async function save(nextOn: boolean, nextFee: string, nextZones: Zone[]) {
    const n = nextFee.trim() === '' ? 0 : Number(nextFee);
    if (!Number.isFinite(n) || n < 0 || n > 100_000) { setMsg('Type the bus fee in naira, up to ₦100,000, or leave it empty.'); return; }
    if (nextZones.some((z) => z.fee_kobo > 10_000_000 || !z.name.trim() || z.states.length === 0)) { setMsg('Each zone needs a name, at least one state, and a fee up to ₦100,000.'); return; }
    setBusy(true); setMsg(null);
    const { data, error } = await supabase!.from('merchants').update({ park_sending: nextOn, park_fee_kobo: Math.round(n) * 100, park_zones: nextZones }).eq('id', merchantId).select('id');
    setBusy(false);
    // No row changed means this account may not change it (only the owner can).
    setMsg(error ? 'Could not save. Try again.' : !data?.length ? 'Not saved. Only the store owner can change this, while the store is open for business.' : nextOn ? 'Saved. Buyers see the bus fee for their state at checkout.' : 'Saved. Bus parks are off at checkout.');
  }
  const setZone = (i: number, patch: Partial<Zone>) => setZones(zones.map((z, j) => (j === i ? { ...z, ...patch } : z)));
  const taken = (i: number) => new Set(zones.flatMap((z, j) => (j === i ? [] : z.states)));
  return (
    <section className="p-5 lg:p-8 grid gap-4 border-beam-t">
      <div>
        <h2 className="text-xl font-extrabold uppercase tracking-tight">Bus parks</h2>
        <p className="text-sm opacity-70">For buyers in other states who collect from a motor park, like a trader in Ado-Ekiti buying from your Lagos shop. They name the park and the bus company they like; you put the goods on the bus and snap the waybill. They get every step, up to "Ready at the park".</p>
      </div>
      <label className="flex items-start gap-3 border-2 border-ink p-3">
        <input type="checkbox" disabled={!owner || busy} checked={on} className="mt-0.5 w-5 h-5 accent-[#FF3300]" onChange={(e) => { setOn(e.target.checked); save(e.target.checked, fee, zones); }} />
        <span><b className="block">Offer "Send to a bus park" at checkout</b><span className="opacity-70 text-sm">Next to delivery and pickup.</span></span>
      </label>
      {on && (
        <form onSubmit={(e) => { e.preventDefault(); save(on, fee, zones); }} className="border-2 border-ink p-3 grid gap-4">
          <div className="grid gap-1">
            <b>Bus fee by where the buyer is</b>
            <span className="text-xs opacity-70">The buyer picks their state at checkout and sees the fee for it, added to their order and paid to you. A fee left at 0 means they pay at the park.</span>
          </div>
          {zones.length === 0 && owner && (
            <button type="button" onClick={() => { setZones(ZONE_STARTERS); setOpenZone(0); }} className="btn justify-self-start">Set fees by zone (Lagos, South-East, North…)</button>
          )}
          <ul className="grid lg:grid-cols-2 gap-3">
            {zones.map((z, i) => (
              <li key={i} className="border-2 border-ink bg-paper p-3 grid gap-2">
                <div className="grid grid-cols-[minmax(0,1fr)_8rem] gap-2">
                  <input disabled={!owner} value={z.name} maxLength={40} onChange={(e) => setZone(i, { name: e.target.value })} aria-label="Zone name" className="field h-12 font-bold min-w-0" />
                  <span className="flex items-center border-beam bg-concrete"><span className="px-2 font-bold">₦</span>
                    <input disabled={!owner} inputMode="numeric" value={z.fee_kobo ? String(z.fee_kobo / 100) : ''} placeholder="0" onChange={(e) => setZone(i, { fee_kobo: Number(e.target.value.replace(/\D/g, '') || 0) * 100 })} aria-label={`Bus fee for ${z.name}`} className="h-12 w-full min-w-0 bg-transparent outline-none font-bold tabular-nums" /></span>
                </div>
                <button type="button" onClick={() => setOpenZone(openZone === i ? null : i)} className="text-left text-sm underline">{z.states.length} states: {z.states.slice(0, 4).join(', ')}{z.states.length > 4 ? '…' : ''} · {openZone === i ? 'done' : 'change'}</button>
                {openZone === i && (
                  <div className="flex flex-wrap gap-1.5">
                    {STATES.filter((st) => !taken(i).has(st)).map((st) => (
                      <button key={st} type="button" disabled={!owner} aria-pressed={z.states.includes(st)} onClick={() => setZone(i, { states: z.states.includes(st) ? z.states.filter((x) => x !== st) : [...z.states, st] })}
                        className={`h-9 px-2 border-2 border-ink text-xs ${z.states.includes(st) ? 'bg-ink text-concrete' : 'bg-concrete'}`}>{st}</button>
                    ))}
                  </div>
                )}
                {owner && <button type="button" onClick={() => setZones(zones.filter((_, j) => j !== i))} className="justify-self-end label text-[10px] text-signal underline">Remove zone</button>}
              </li>
            ))}
          </ul>
          {owner && zones.length > 0 && zones.length < 12 && <button type="button" onClick={() => { setZones([...zones, { name: 'My zone', states: [], fee_kobo: 0 }]); setOpenZone(zones.length); }} className="btn justify-self-start">Add a zone (a state or city of your own)</button>}
          <label className="grid gap-1">
            <span className="text-sm font-bold">{zones.length ? 'Everywhere else' : 'Bus fee for every state'}</span>
            <span className="flex flex-wrap items-center gap-2"><span className="font-bold">₦</span>
              <input disabled={!owner || busy} inputMode="numeric" value={fee} onChange={(e) => setFee(e.target.value.replace(/[^\d]/g, ''))} placeholder="0" aria-label="Bus fee in naira" className="field max-w-[10rem]" /></span>
          </label>
          {owner && <button disabled={busy} className="btn btn-dark justify-self-start">{busy ? 'Saving…' : 'Save bus fees'}</button>}
        </form>
      )}
      {msg && <p role="status" className="font-tech text-xs">{msg}</p>}
    </section>
  );
}

function TeamStepUp() {
  const { s, refresh } = useStrength();
  return <NeedsAuthenticator s={s} refresh={refresh} what="Adding staff and changing what they may do" />;
}
