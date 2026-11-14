import IdleSignOut from '../../components/IdleSignOut';
import { useEffect, useState } from 'react';
import { Navigate, NavLink, Outlet, useLocation } from 'react-router-dom';
import {
  Activity, BarChart3, ClipboardList, History, LogOut, Megaphone, Menu as MenuIcon, Moon, ShieldCheck, SlidersHorizontal, Store, Sun, Users, X, BadgeCheck, Flag, Banknote, FlaskConical, UserPlus, Handshake, BadgePercent , Landmark } from 'lucide-react';
import { LogoA } from '../../components/Logo';
import { signOut, useSession } from '../../lib/auth';
import { api } from '../../lib/admin';
import { supabase } from '../../lib/supabase';
import { useTheme } from '../../lib/theme';
import NotFound from '../NotFound';

const NAV = [
  { to: '/admin', label: 'Overview', icon: Activity, end: true },
  { to: '/admin/traffic', label: 'Traffic', icon: BarChart3 },
  { to: '/admin/approvals', label: 'Approvals', icon: BadgeCheck },
  { to: '/admin/stores', label: 'Stores', icon: Store },
  { to: '/admin/users', label: 'Accounts', icon: Users },
  { to: '/admin/reports', label: 'Reports', icon: Flag },
  { to: '/admin/payouts', label: 'Payouts', icon: Banknote },
  { to: '/admin/bank-details', label: 'Bank details', icon: Landmark },
  { to: '/admin/orders', label: 'Orders', icon: ClipboardList },
  { to: '/admin/broadcast', label: 'Broadcast', icon: Megaphone },
  { to: '/admin/invites', label: 'Invite sellers', icon: UserPlus },
  { to: '/admin/partners', label: 'Partners', icon: Handshake },
  { to: '/admin/affiliates', label: 'Affiliates', icon: BadgePercent },
  { to: '/admin/testers', label: 'Testers', icon: FlaskConical },
  { to: '/admin/settings', label: 'Switches', icon: SlidersHorizontal },
  { to: '/admin/audit', label: 'Audit log', icon: History },
];

type Who = { is_admin: boolean; aal: string; label: string | null };

/** /admin: signed in, listed as an admin, and past the authenticator-app step. */
export default function AdminApp() {
  const session = useSession();
  const location = useLocation();
  const [who, setWho] = useState<Who | null | undefined>(undefined);
  useEffect(() => {
    document.title = 'Woriki Control';
    const robots = document.createElement('meta');
    robots.name = 'robots'; robots.content = 'noindex, nofollow';
    document.head.appendChild(robots);
    return () => robots.remove();
  }, []);
  const check = () => api.whoami().then(setWho, () => setWho(null));
  useEffect(() => { if (session) check(); }, [session?.access_token]); // eslint-disable-line react-hooks/exhaustive-deps

  if (session === undefined || (session && who === undefined)) return <Wait />;
  if (!session) return <Navigate to={`/login?next=${encodeURIComponent(location.pathname)}`} replace />;
  // Not an admin: the page simply does not exist.
  if (!who?.is_admin) return <NotFound />;
  if (who.aal !== 'aal2') return <SecondStep onDone={check} />;
  return <Shell label={who.label ?? 'Admin'} email={session.user.email ?? ''} />;
}

function Wait() {
  return <div className="min-h-screen grid place-items-center bg-concrete"><p className="font-tech text-xs uppercase">Checking…</p></div>;
}

/**
 * The second step: an authenticator app (Google Authenticator, Microsoft
 * Authenticator, 1Password…). First time: scan the code once. After that:
 * type the 6 digits the app shows.
 */
function SecondStep({ onDone }: { onDone: () => void }) {
  const [factor, setFactor] = useState<{ id: string; qr?: string; secret?: string; since?: string } | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    (async () => {
      if (!supabase) return;
      const { data } = await supabase.auth.mfa.listFactors();
      const ready = data?.totp?.find((f) => f.status === 'verified');
      if (ready) { setFactor({ id: ready.id, since: ready.created_at }); setLoading(false); return; }
      // A half-finished set-up from before: start it again cleanly.
      for (const f of data?.all ?? []) if (f.factor_type === 'totp' && f.status !== 'verified') await supabase.auth.mfa.unenroll({ factorId: f.id });
      const { data: e, error } = await supabase.auth.mfa.enroll({ factorType: 'totp', friendlyName: `Woriki Control ${new Date().toISOString().slice(0, 10)}` });
      if (error || !e) setErr('Could not start the authenticator set-up. Try again in a moment.');
      else setFactor({ id: e.id, qr: e.totp.qr_code, secret: e.totp.secret });
      setLoading(false);
    })();
  }, [attempt]);

  async function verify(e: React.FormEvent) {
    e.preventDefault();
    if (!supabase || !factor) return;
    setBusy(true); setErr(null);
    const { error } = await supabase.auth.mfa.challengeAndVerify({ factorId: factor.id, code: code.replace(/\D/g, '') });
    if (error) { setErr('That code did not work. Codes change every 30 seconds: type the one showing now.'); setBusy(false); setCode(''); return; }
    await supabase.auth.refreshSession();
    onDone();
  }

  return (
    <div data-theme="dark" className="min-h-screen grid place-items-center bg-concrete text-rebar p-5">
      <div className="w-full max-w-md border-beam shadow-[6px_6px_0_#FF3300] grid">
        <div className="border-beam-b px-5 py-4 flex items-center justify-between">
          <span className="font-extrabold uppercase tracking-tight">Woriki Control</span>
          <span className="label text-[10px] flex items-center gap-1.5 text-signal"><ShieldCheck className="w-3.5 h-3.5" /> Second step</span>
        </div>
        <form onSubmit={verify} className="p-5 grid gap-5">
          {loading ? <p className="font-tech text-xs uppercase">Preparing…</p> : factor?.qr ? (
            <>
              <p className="text-sm opacity-80">Admin needs a code from an authenticator app on your phone, as well as your email. Do this once:</p>
              <ol className="grid gap-2 text-sm list-decimal pl-5">
                <li>Open Google Authenticator, Microsoft Authenticator or 1Password.</li>
                <li>Add an account and scan this code.</li>
                <li>Type the 6 digits it shows.</li>
              </ol>
              <div className="bg-white p-3 justify-self-center border-2 border-ink"><img src={factor.qr} alt="Code to scan with your authenticator app" className="w-48 h-48" /></div>
              <details className="text-xs opacity-70"><summary className="cursor-pointer">Cannot scan? Type this key instead</summary><code className="block mt-2 break-all font-tech">{factor.secret}</code></details>
            </>
          ) : factor ? (
            <div className="grid gap-1 text-sm">
              <p className="opacity-80">Your authenticator is already set up{factor.since ? ` (since ${new Date(factor.since).toLocaleDateString('en-NG', { day: 'numeric', month: 'short', year: 'numeric' })})` : ''}. Open the app on your phone and type the 6 digits shown for Woriki.</p>
              <p className="text-xs opacity-60">No Woriki entry in your app (new phone, deleted)? Ask the other founder to reset your authenticator, then come back here to scan a new code.</p>
            </div>
          ) : (
            <div className="grid gap-3">
              <p className="text-sm text-signal font-bold">{err ?? 'Could not start the authenticator set-up.'}</p>
              <button type="button" onClick={() => { setErr(null); setLoading(true); setAttempt((n) => n + 1); }} className="btn justify-center">Try again</button>
            </div>
          )}
          {factor && <>
          <input value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))} inputMode="numeric" autoComplete="one-time-code"
            placeholder="000000" aria-label="6-digit code" className="field text-center text-2xl tracking-[0.5em]" autoFocus />
          {err && <p className="text-sm text-signal font-bold">{err}</p>}
          <button disabled={busy || code.length !== 6} className="btn btn-accent justify-center">{busy ? 'Checking…' : 'Open Control'}</button>
          </>}
          <button type="button" onClick={() => signOut()} className="label text-[10px] opacity-60 hover:opacity-100 justify-self-center">Sign out</button>
        </form>
      </div>
    </div>
  );
}

function Shell({ label, email }: { label: string; email: string }) {
  // Finished stores waiting for approval: the number on the Approvals item.
  const [waiting, setWaiting] = useState(0);
  // Open reports: the number on the Reports item.
  const [reports, setReports] = useState(0);
  // Withdrawals to send: the number on the Payouts item.
  const [payouts, setPayouts] = useState(0);
  useEffect(() => {
    const load = () => {
      api.approvals('pending', true, '', 1, 0).then((a) => setWaiting(Number(a.counts.pending_finished))).catch(() => {});
      api.reports('open', null, 1, 0).then((r) => setReports(Number(r.counts.open ?? 0))).catch(() => {});
      api.payouts().then((p) => setPayouts(p.requests.filter((r) => r.status === 'requested').length + p.banks.length)).catch(() => {});
    };
    load();
    const id = window.setInterval(load, 3 * 60_000);
    return () => window.clearInterval(id);
  }, []);
  const [theme, toggleTheme] = useTheme();
  const [drawer, setDrawer] = useState(false);
  const location = useLocation();
  useEffect(() => { setDrawer(false); }, [location.pathname]);

  const side = (
    <div className="flex flex-col h-full">
      <div className="p-4 border-b-2 border-ink grid gap-2">
        <LogoA className="w-24 text-[11px]" />
        <span className="label text-[10px] text-signal flex items-center gap-1.5"><ShieldCheck className="w-3.5 h-3.5" /> Co-founder · {label}</span>
      </div>
      <nav aria-label="Admin">
        {NAV.map(({ to, label: l, icon: Icon, end }) => (
          <NavLink key={to} to={to} end={end}
            className={({ isActive }) => `flex items-center gap-3 px-5 py-3.5 border-b-2 border-ink label text-[11px] ${isActive ? 'bg-ink text-concrete' : 'hover:bg-paper'}`}>
            <Icon className="w-4 h-4" /> {l}
            {to === '/admin/approvals' && waiting > 0 && <span className="ml-auto bg-signal text-white min-w-6 h-6 px-1.5 grid place-items-center text-[10px] tabular-nums" aria-label={`${waiting} finished stores waiting`}>{waiting > 99 ? '99+' : waiting}</span>}
            {to === '/admin/payouts' && payouts > 0 && <span className="ml-auto bg-signal text-white min-w-6 h-6 px-1.5 grid place-items-center text-[10px] tabular-nums" aria-label={`${payouts} withdrawals to send or bank accounts to check`}>{payouts}</span>}
            {to === '/admin/reports' && reports > 0 && <span className="ml-auto bg-signal text-white min-w-6 h-6 px-1.5 grid place-items-center text-[10px] tabular-nums" aria-label={`${reports} open reports`}>{reports > 99 ? '99+' : reports}</span>}
          </NavLink>
        ))}
      </nav>
      <div className="mt-auto border-t-2 border-ink label text-[11px]">
        <button onClick={toggleTheme} className="w-full flex items-center gap-3 px-5 py-3.5 border-b-2 border-ink hover:bg-paper text-left">
          {theme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />} {theme === 'dark' ? 'Light mode' : 'Dark mode'}
        </button>
        <button onClick={() => signOut()} title={email} className="w-full flex items-center gap-3 px-5 py-3.5 hover:bg-paper text-left"><LogOut className="w-4 h-4" /> Sign out</button>
      </div>
    </div>
  );

  return (
    <div data-theme={theme} className="min-h-screen bg-concrete text-rebar lg:grid lg:grid-cols-[232px_1fr]">
      <IdleSignOut minutes={20} />
      <aside className="hidden lg:block sticky top-0 h-screen border-r-2 border-ink overflow-y-auto">{side}</aside>
      <header className="lg:hidden sticky top-0 z-30 bg-concrete border-b-2 border-ink flex items-center justify-between gap-3 px-4 py-3">
        <span className="font-extrabold uppercase tracking-tight">Woriki <span className="text-signal">Control</span></span>
        <button onClick={() => setDrawer(true)} className="icon-btn" aria-label="Menu"><MenuIcon className="w-4 h-4" /></button>
      </header>
      {drawer && (
        <div className="lg:hidden fixed inset-0 z-50 bg-black/50" onClick={() => setDrawer(false)}>
          <div className="absolute right-0 top-0 h-full w-[270px] max-w-[85vw] bg-concrete border-l-2 border-ink overflow-y-auto" onClick={(e) => e.stopPropagation()}>
            <button onClick={() => setDrawer(false)} className="icon-btn absolute right-3 top-4 bg-concrete" aria-label="Close menu"><X className="w-4 h-4" /></button>
            {side}
          </div>
        </div>
      )}
      <main className="min-w-0">
        <div className="px-5 py-2 label text-[10px] bg-signal text-white flex justify-between gap-3">
          <span>Admin mode · every change is logged</span><span className="hidden sm:inline">Co-founder · {label}</span>
        </div>
        <Outlet />
      </main>
    </div>
  );
}
