import { useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, Copy, HelpCircle, Mail, MessageCircle } from 'lucide-react';
import PageShell from '../components/PageShell';
import { COMPANY } from '../lib/company';

const reasons = [
  ['Early access for your store', 'Your business name, what you sell and which market you are in.'],
  ['A problem with an order', 'The order reference (it starts with WRK-) from your tracking link.'],
  ['A payment that went wrong', 'The order reference and the time you paid. Never send card numbers or PINs.'],
  ['Partnerships and press', 'Who you are and what you have in mind.'],
];

export default function Contact() {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try { await navigator.clipboard.writeText(COMPANY.email); setCopied(true); setTimeout(() => setCopied(false), 2000); } catch { /* user can select the text */ }
  };

  return (
    <PageShell title="Talk to us." kicker="Contact">
      <Link to="/faq" className="group max-w-5xl mb-8 border-beam bg-white hover:bg-black hover:text-white flex flex-col sm:flex-row sm:items-center justify-between gap-4 p-5 lg:p-6">
        <span className="flex items-start gap-4">
          <HelpCircle className="w-8 h-8 shrink-0 text-signal" />
          <span>
            <span className="block font-extrabold uppercase text-lg tracking-tight">Quick answers first?</span>
            <span className="block opacity-70 group-hover:opacity-90">How Woriki works, how wholesale prices work, how payment and delivery work, with real examples.</span>
          </span>
        </span>
        <span className="label flex items-center gap-2 shrink-0">Read the FAQ <ArrowRight className="w-4 h-4" /></span>
      </Link>
      <div className="grid lg:grid-cols-2 gap-0.5 bg-black border-beam max-w-5xl">
        <section className="bg-concrete p-6 lg:p-10 flex flex-col gap-6">
          <Mail className="w-8 h-8" />
          <div>
            <h2 className="label mb-2">Email</h2>
            <p className="text-2xl lg:text-3xl font-extrabold tracking-tight">Send us an email.</p>
            <p className="opacity-70 mt-2">Tap the button to open your email app, or copy our address.</p>
          </div>
          <div className="flex flex-wrap gap-2">
            <a href={`mailto:${COMPANY.email}`} className="bg-signal text-white px-5 py-3 label font-bold hover:bg-black">Write an email</a>
            <button onClick={copy} className="border-beam px-5 py-3 label hover:bg-black hover:text-white flex items-center gap-2">
              <Copy className="w-4 h-4" /> {copied ? 'Copied' : 'Copy address'}
            </button>
          </div>
        </section>
        <section className="bg-concrete p-6 lg:p-10 flex flex-col gap-6">
          <MessageCircle className="w-8 h-8" />
          <div>
            <h2 className="label mb-2">WhatsApp</h2>
            {COMPANY.whatsapp ? (
              <p className="text-2xl lg:text-3xl font-extrabold tracking-tight">{COMPANY.whatsapp}</p>
            ) : (
              <p className="text-lg font-semibold">Coming soon. Until then, email us and we will reply there.</p>
            )}
          </div>
        </section>
      </div>

      <section className="max-w-5xl mt-12">
        <h2 className="text-2xl font-extrabold uppercase tracking-tight mb-6">What to include</h2>
        <div className="border-beam-t">
          {reasons.map(([title, body]) => (
            <div key={title} className="grid md:grid-cols-[1fr_2fr] gap-2 py-4 border-b-2 border-black px-2">
              <p className="font-bold uppercase">{title}</p>
              <p className="opacity-80">{body}</p>
            </div>
          ))}
        </div>
        <p className="font-tech text-xs uppercase opacity-60 mt-6">
          Bought from a store on Woriki? The store itself handles your goods and delivery. Its details are on your tracking link.
        </p>
      </section>
    </PageShell>
  );
}
