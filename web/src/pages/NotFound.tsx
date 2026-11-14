import { Link } from 'react-router-dom';
import { ArrowRight } from 'lucide-react';
import PageShell from '../components/PageShell';

/** Any Woriki address that does not exist: say so, and offer the way back. */
export default function NotFound() {
  return (
    <PageShell title="Page not found." kicker="404">
      <div className="grid gap-8 max-w-[60ch]">
        <p className="text-lg leading-relaxed opacity-90">This page does not exist. The link may be old or mistyped.</p>
        <div className="flex flex-wrap gap-3">
          <Link to="/" className="bg-signal text-white px-7 py-4 font-bold uppercase hover:bg-black flex items-center gap-3">Go home <ArrowRight className="w-4 h-4" /></Link>
          <Link to="/track" className="border-beam px-7 py-4 font-bold uppercase hover:bg-black hover:text-white">Track an order</Link>
          <Link to="/track" className="border-beam px-7 py-4 font-bold uppercase hover:bg-black hover:text-white">Track an order</Link>
        </div>
      </div>
    </PageShell>
  );
}
