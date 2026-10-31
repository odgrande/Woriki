import { ShieldAlert } from 'lucide-react';
import { Link } from 'react-router-dom';
import { useSiteLang } from '../lib/siteLang';

// "Beware of fraudsters": the same promise everywhere a code or money is involved.
// Woriki never asks for a code, never asks anyone to pay into an account, and
// never holds money. Words follow the site language.
export default function FraudWarning({ compact = false, className = '' }: { compact?: boolean; className?: string }) {
  const { t } = useSiteLang();
  if (compact) {
    return (
      <p className={`text-xs leading-relaxed border-l-4 border-signal pl-3 ${className}`}>
        <b>{t('Beware of fraudsters.')}</b> {t('Woriki will never ask for your sign-in code, authenticator code or payout code, by phone, WhatsApp or email, and never asks you to pay into any account.')}
      </p>
    );
  }
  return (
    <div className={`border-2 border-signal bg-paper text-rebar p-4 lg:p-5 grid gap-2 ${className}`} role="note">
      <p className="font-extrabold uppercase tracking-tight flex items-center gap-2 text-signal"><ShieldAlert className="w-5 h-5 shrink-0" /> {t('Beware of fraudsters')}</p>
      <ul className="grid gap-1 text-sm">
        <li>• {t('Woriki will never ask for your sign-in code, authenticator code or payout code: not by phone, WhatsApp, email or in person.')}</li>
        <li>• {t('Woriki never asks you to pay into any account. Your money never passes through us: buyers pay the store’s own account.')}</li>
        <li>• {t('Anyone who asks is a fraudster. Do not share the code or pay, and tell us.')} <Link to="/report" className="underline font-semibold">{t('Report it')}</Link></li>
      </ul>
    </div>
  );
}
