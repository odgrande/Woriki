import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Copy, MessageCircle } from 'lucide-react';
import { api, when, type SellerInvite } from '../../lib/admin';
import { waLink } from '../../lib/whatsapp';
import { Empty, Err, Head, Pager, Panel, Pill, useFlash, useLoad } from './ui';

const PILL: Record<SellerInvite['status'], string> = { waiting: 'pending', joined: 'active', expired: 'suspended', cancelled: 'banned' };
const message = (i: { business_name: string; link: string }) =>
  `Hello, your Woriki store for ${i.business_name} is ready to open. Tap this link, confirm your email with the code we send, and it opens with your details: ${i.link}\n\nFree forever, no card. Your money goes straight to you.`;

/**
 * Invite a seller: their details go in once, Woriki emails them a personal
 * link, and the store set-up is filled in when they open it. They sign in with
 * their own email and are the real owner. Every invite is in the audit log.
 */
export default function Invites() {
  const [offset, setOffset] = useState(0);
  const [size, setSize] = useState(50);
  const list = useLoad(() => api.sellerInvites(size, offset), [size, offset]);
  const [flash, say] = useFlash();
  const blank = { business: '', market: '', city: '', whatsapp: '', email: '', note: '' };
  const [f, setF] = useState(blank);
  const [busy, setBusy] = useState(false);
  const [made, setMade] = useState<{ business_name: string; link: string; whatsapp: string } | null>(null);
  const rows = list.data?.rows ?? [];
  const set = (k: keyof typeof blank) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });

  async function invite() {
    setBusy(true);
    try {
      const r = await api.inviteSeller(f);
      setMade({ business_name: f.business.trim(), link: r.link, whatsapp: f.whatsapp });
      setF(blank); list.reload(); say('Invite sent by email. It is in the audit log.');
    } catch (e) { say((e as Error).message); }
    setBusy(false);
  }
  async function act(id: string, action: 'resend' | 'cancel') {
    try { await api.sellerInviteAction(id, action); list.reload(); say(action === 'resend' ? 'Sent again; the link works for another 30 days.' : 'Cancelled: the link no longer works.'); }
    catch (e) { say((e as Error).message); }
  }

  return (
    <>
      <Head title="Invite sellers" sub="Type a seller’s details once. Woriki emails them a personal link; when they open it and confirm their email, their store is already set up and approved. They are the real owner. Or send them woriki.app/start: both work." />
      <div className="grid xl:grid-cols-[1fr_1.3fr] gap-0.5 bg-ink border-beam-b">
        <Panel title="Invite a seller">
          <input value={f.business} onChange={set('business')} maxLength={80} placeholder="Business name, e.g. Funke Fabrics" className="field" />
          <div className="grid sm:grid-cols-2 gap-2">
            <input value={f.market} onChange={set('market')} maxLength={80} placeholder="Market, e.g. Balogun" className="field" />
            <input value={f.city} onChange={set('city')} maxLength={80} placeholder="Town or city, e.g. Lagos" className="field" />
          </div>
          <div className="grid sm:grid-cols-2 gap-2">
            <input value={f.whatsapp} onChange={set('whatsapp')} inputMode="tel" placeholder="WhatsApp number" className="field" />
            <input value={f.email} onChange={set('email')} type="email" placeholder="Their email (they sign in with it)" className="field" />
          </div>
          <input value={f.note} onChange={set('note')} maxLength={300} placeholder="Note for the team (optional, only Woriki sees it)" className="field" />
          <button className="btn btn-accent justify-self-start" disabled={busy || f.business.trim().length < 2 || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(f.email.trim())} onClick={invite}>
            {busy ? 'Sending…' : 'Send the invite'}
          </button>
          {made && (
            <div className="border-beam bg-paper p-4 grid gap-2">
              <p className="text-sm">Emailed. To send it on WhatsApp too:</p>
              <p className="font-tech text-xs [overflow-wrap:anywhere]">{made.link}</p>
              <div className="flex flex-wrap gap-2">
                <button className="btn py-1.5 px-2.5 text-[10px]" onClick={async () => { try { await navigator.clipboard.writeText(message(made)); say('Message copied.'); } catch { /* manual */ } }}><Copy className="w-3.5 h-3.5" /> Copy message</button>
                {made.whatsapp && <a className="btn py-1.5 px-2.5 text-[10px]" href={waLink(made.whatsapp, message(made))} target="_blank" rel="noreferrer"><MessageCircle className="w-3.5 h-3.5" /> Open WhatsApp</a>}
              </div>
            </div>
          )}
        </Panel>
        <Panel title="Invites" note={list.data ? `${list.data.total} in all` : undefined}>
          {list.error && <Err>{list.error}</Err>}
          {list.data && rows.length === 0 && <Empty>No invites yet.</Empty>}
          <ul className="grid gap-2">
            {rows.map((i) => (
              <li key={i.id} className="border-beam bg-paper p-3 grid gap-1.5">
                <div className="flex flex-wrap items-center gap-2">
                  <Pill v={PILL[i.status]}>{i.status}</Pill>
                  <b>{i.business_name}</b>
                  <span className="muted text-xs">{[i.market, i.city].filter(Boolean).join(', ')}</span>
                  <span className="muted ml-auto text-xs">{when(i.created_at)}</span>
                </div>
                <p className="font-tech text-xs">{i.email}{i.whatsapp ? ` · ${i.whatsapp}` : ''}</p>
                {i.note && <p className="text-xs muted">{i.note}</p>}
                {i.status === 'joined' && i.slug && <p className="text-sm">Joined {i.used_at ? when(i.used_at) : ''} · <Link to={`/admin/stores?id=${i.merchant_id}`} className="underline">{i.store}</Link></p>}
                {i.status === 'waiting' && <p className="text-xs muted">Link works until {when(i.expires_at)}</p>}
                {i.status !== 'joined' && (
                  <div className="flex flex-wrap gap-1.5">
                    <button className="btn py-1 px-2 text-[10px]" onClick={() => act(i.id, 'resend')}>{i.status === 'waiting' ? 'Send again' : 'Send a new link'}</button>
                    {i.status === 'waiting' && <button className="btn py-1 px-2 text-[10px]" onClick={async () => { try { await navigator.clipboard.writeText(message(i)); say('Message copied.'); } catch { /* manual */ } }}><Copy className="w-3 h-3" /> Copy message</button>}
                    {i.status === 'waiting' && i.whatsapp && <a className="btn py-1 px-2 text-[10px]" href={waLink(i.whatsapp, message(i))} target="_blank" rel="noreferrer"><MessageCircle className="w-3 h-3" /> WhatsApp</a>}
                    {i.status === 'waiting' && <button className="btn py-1 px-2 text-[10px] text-signal" onClick={() => act(i.id, 'cancel')}>Cancel</button>}
                  </div>
                )}
              </li>
            ))}
          </ul>
          <Pager offset={offset} total={list.data?.total ?? 0} size={size} onPage={setOffset} onSize={setSize} />
        </Panel>
      </div>
      {flash}
    </>
  );
}
