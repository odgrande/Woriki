import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { X } from 'lucide-react';
import { useSession } from '../lib/auth';
import { supabase } from '../lib/supabase';

/**
 * Someone invited to a store team joins the moment they sign in, wherever
 * they sign in (a store, their orders page, the dashboard), and is told so.
 */
export default function InviteJoin() {
  const session = useSession();
  const [joined, setJoined] = useState<{ name: string; slug: string }[]>([]);
  const userId = session?.user.id;
  useEffect(() => {
    if (!userId || !supabase) return;
    let live = true;
    supabase.rpc('accept_my_invites').then(({ data }) => { if (live && Array.isArray(data) && data.length) setJoined(data as { name: string; slug: string }[]); });
    return () => { live = false; };
  }, [userId]);
  if (joined.length === 0) return null;
  const names = joined.map((j) => j.name).join(', ');
  return (
    <div role="status" className="fixed z-[90] bottom-4 left-4 right-4 sm:left-auto sm:right-4 sm:max-w-sm bg-black text-white border-2 border-black shadow-[6px_6px_0_#FF3300] p-4 grid gap-3">
      <div className="flex items-start justify-between gap-3">
        <p className="text-sm leading-snug">You have joined the team of <b>{names}</b>. You can now record sales, log WhatsApp orders and update deliveries.</p>
        <button onClick={() => setJoined([])} aria-label="Close" className="opacity-70 hover:opacity-100"><X className="w-4 h-4" /></button>
      </div>
      <Link to="/app" onClick={() => setJoined([])} className="justify-self-start bg-[#FF3300] text-white px-4 py-2 font-bold uppercase text-xs">Open the dashboard</Link>
    </div>
  );
}
