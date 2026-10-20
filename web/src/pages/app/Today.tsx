import { useMemo } from 'react';
import { Link } from 'react-router-dom';
import { ArrowUpRight, Plus } from 'lucide-react';
import { appPath } from '../../lib/demo';
import { useMerchant } from '../../lib/merchant';
import { naira } from '../../lib/money';
import { FREE_LIMITS } from '../../lib/plan';
import { channelSplit, dailySales, PAID, tierSplit, topProducts, weekOnWeek } from '../../lib/insights';
import { stockState } from '../../lib/listFilter';
import { DayBars, Donut, RankBars } from '../../components/Charts';
import { PageHead } from './AppLayout';
import { useCustomers, useOrders, useProducts } from './data';

export default function Today() {
  const { current } = useMerchant();
  const products = useProducts(current?.id);
  const orders = useOrders(current?.id);
  const customers = useCustomers(current?.id);
  const all = useMemo(() => orders.data ?? [], [orders.data]);
  const variants = (products.data ?? []).flatMap((p) => p.product_variants);

  const days = useMemo(() => dailySales(all), [all]);
  const tiers = useMemo(() => tierSplit(all), [all]);
  const top = useMemo(() => topProducts(all), [all]);
  const week = useMemo(() => weekOnWeek(all), [all]);
  const channels = useMemo(() => channelSplit(all), [all]);

  const toPack = all.filter((o) => o.status === 'paid').length;
  const awaiting = all.filter((o) => o.status === 'pending_payment').length;
  const requests = (customers.data ?? []).filter((c) => c.wholesale_status === 'pending').length;
  const low = variants.filter((v) => ['low', 'out', 'recount'].includes(stockState(v))).length;
  const today = days.at(-1)?.kobo ?? 0;
  const change = week.lastWeek ? Math.round(((week.thisWeek - week.lastWeek) / week.lastWeek) * 100) : null;

  if (products.data && products.data.length === 0) {
    return (
      <>
        <PageHead title="Today" />
        <div className="px-5 lg:px-8 pb-10 max-w-xl grid gap-4">
          <p className="text-xl font-bold">Add your first product to start selling.</p>
          <Link to={appPath('/app/products/new')} className="btn btn-accent justify-self-start"><Plus className="w-4 h-4" /> Add a product</Link>
        </div>
      </>
    );
  }

  const thisMonth = all.filter((o) => PAID.includes(o.status) && new Date(o.created_at).getMonth() === new Date().getMonth() && new Date(o.created_at).getFullYear() === new Date().getFullYear()).length;
  return (
    <>
      <PageHead title="Today" sub={`${naira(today)} paid today`} />
      <div className="px-5 lg:px-8 pb-10 grid gap-6">
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <Stat label="To pack" value={toPack} to="/app/orders" hot={toPack > 0} />
          <Stat label="Waiting for payment" value={awaiting} to="/app/orders" />
          <Stat label="Wholesaler requests" value={requests} to="/app/wholesalers" hot={requests > 0} />
          <Stat label="Low or sold out" value={low} to="/app/stock?stock=low" />
        </div>

        <div className="grid xl:grid-cols-[1.6fr_1fr] gap-3">
          <Card title="Sales, last 14 days" note={change === null ? undefined : `${change >= 0 ? '+' : ''}${change}% on last week`}>
            <DayBars days={days} />
          </Card>
          <Card title="Who buys from you" note="Last 30 days">
            <Donut parts={[
              { label: 'Wholesale buyers', value: tiers.wholesale, color: '#FF3300' },
              { label: 'Retail buyers', value: tiers.retail, color: 'rgb(var(--c-ink))' },
            ]} />
          </Card>
        </div>

        <div className="grid xl:grid-cols-2 gap-3">
          <Card title="Top sellers" note="Last 30 days" action={{ to: '/app/products', label: 'Products' }}>
            {top.length ? <RankBars rows={top} /> : <p className="muted">Your best sellers show here after your first paid orders.</p>}
          </Card>
          <Card title="Where orders come from" note="Last 30 days">
            <Meter label="Website" used={channels.web.orders} max={Math.max(channels.web.orders + channels.whatsapp.orders, 1)} unit={naira(channels.web.kobo)} />
            <Meter label="WhatsApp" used={channels.whatsapp.orders} max={Math.max(channels.web.orders + channels.whatsapp.orders, 1)} unit={naira(channels.whatsapp.kobo)} />
            <p className="muted">Stall sales come off the same stock count on the Stock page.</p>
          </Card>
        </div>

        {current?.plan !== 'pro' && (
          <Card title="Free plan" action={{ to: '/pricing', label: 'Plans', external: true }}>
            <div className="grid sm:grid-cols-2 gap-4">
              <Meter label="Products" used={(products.data ?? []).length} max={FREE_LIMITS.products} />
              <Meter label="Paid orders this month" used={thisMonth} max={FREE_LIMITS.ordersPerMonth} />
            </div>
            <p className="muted">Free while in early access. Limits come with 30 days' notice.</p>
          </Card>
        )}
      </div>
    </>
  );
}

function Stat({ label, value, to, hot = false }: { label: string; value: number; to: string; hot?: boolean }) {
  return (
    <Link to={appPath(to)} className="panel p-4 grid gap-3 hover:border-ink/40 transition-colors">
      <span className="text-xs opacity-60">{label}</span>
      <span className={`text-3xl font-bold tabular-nums ${hot && value > 0 ? 'text-signal' : ''}`}>{value}</span>
    </Link>
  );
}

function Card({ title, note, action, children }: { title: string; note?: string; action?: { to: string; label: string; external?: boolean }; children: React.ReactNode }) {
  return (
    <section className="panel p-5 grid gap-4 content-start min-w-0">
      <div className="flex items-baseline justify-between gap-3">
        <h2 className="font-semibold">{title}</h2>
        {action
          ? <Link to={action.external ? action.to : appPath(action.to)} className="text-xs opacity-60 hover:opacity-100 inline-flex items-center gap-1">{action.label} <ArrowUpRight className="w-3 h-3" /></Link>
          : note && <span className="muted">{note}</span>}
      </div>
      {children}
    </section>
  );
}

function Meter({ label, used, max, unit }: { label: string; used: number; max: number; unit?: string }) {
  const pct = Math.min(100, Math.round((used / max) * 100));
  return (
    <div className="grid gap-1.5">
      <div className="flex justify-between text-sm"><span>{label}</span><span className="tabular-nums opacity-70">{unit ? `${used} orders · ${unit}` : `${used} / ${max}`}</span></div>
      <div className="h-1.5 bg-ink/10"><div className={`h-full ${pct >= 90 ? 'bg-signal' : 'bg-ink'}`} style={{ width: `${pct}%` }} /></div>
    </div>
  );
}
