import { useMemo } from 'react';
import { soon } from '../../lib/flags';
import { Link } from 'react-router-dom';
import { ArrowUpRight, Plus } from 'lucide-react';
import { useMerchant } from '../../lib/merchant';
import { naira } from '../../lib/money';
import { channelSplit, dailySales, PAID, tierSplit, topProducts, weekOnWeek } from '../../lib/insights';
import BuyerMap from './BuyerMap';
import MoneyAndStock from './MoneyAndStock';
import { stockState } from '../../lib/listFilter';
import { DayBars, Donut, RankBars } from '../../components/Charts';
import { PageHead } from './AppLayout';
import { useCustomers, useOrders, useProducts, useStallSales } from './data';
import { Completion } from './GoingLive';
import HomeButtons from './HomeButtons';
import OwesToday from './OwesToday';
import TodaySoFar from './TodaySoFar';
import { useAppT } from '../../lib/appLang';
import AppLangPicker from '../../components/AppLangPicker';

export default function Today() {
  const { current } = useMerchant();
  const { t } = useAppT();
  const products = useProducts(current?.id);
  const orders = useOrders(current?.id);
  const customers = useCustomers(current?.id);
  const stall = useStallSales(current?.id);
  // Online orders for the to-do counts; sales charts also count the money taken at the stall.
  const all = useMemo(() => orders.data ?? [], [orders.data]);
  const sales = useMemo(() => [...all, ...((stall.data ?? []) as unknown as typeof all)], [all, stall.data]);
  const variants = (products.data ?? []).flatMap((p) => p.product_variants);

  const days = useMemo(() => dailySales(sales), [sales]);
  const tiers = useMemo(() => tierSplit(all), [all]);
  const top = useMemo(() => topProducts(all), [all]);
  const week = useMemo(() => weekOnWeek(sales), [sales]);
  const channels = useMemo(() => channelSplit(sales), [sales]);

  const toPack = all.filter((o) => o.status === 'paid').length;
  // The same orders Snap waybill lists: paid, going by courier, bus or rider, not booked through Shipbubble.
  const toSend = all.filter((o) => ['paid', 'packaged'].includes(o.status) && !o.test && o.delivery?.method !== 'pickup' && !o.courier_order_id).length;
  const awaiting = all.filter((o) => o.status === 'pending_payment').length;
  const awaitingDirect = all.filter((o) => o.status === 'pending_payment' && o.pay_route === 'direct').length;
  const requests = (customers.data ?? []).filter((c) => c.wholesale_status === 'pending').length;
  const low = variants.filter((v) => ['low', 'out', 'recount'].includes(stockState(v))).length;
  const today = days.at(-1)?.kobo ?? 0;
  const change = week.lastWeek ? Math.round(((week.thisWeek - week.lastWeek) / week.lastWeek) * 100) : null;

  if (products.data && products.data.length === 0) {
    return (
      <>
        <PageHead title={t('Today')} guide="home-buttons" />
        <div className="p-5 lg:p-8 grid gap-4">
          <p className="text-2xl font-extrabold uppercase tracking-tight">{t('Add your first product to start selling.')}</p>
          <Link to={'/app/products/new'} className="btn btn-accent justify-self-start"><Plus className="w-4 h-4" /> {t('Add a product')}</Link>
        </div>
      </>
    );
  }

  const thisMonth = all.filter((o) => PAID.includes(o.status) && new Date(o.created_at).getMonth() === new Date().getMonth() && new Date(o.created_at).getFullYear() === new Date().getFullYear()).length;
  return (
    <>
      <PageHead title={t('Today')} guide="home-buttons" sub={t('{amount} paid today', { amount: naira(today) })}><AppLangPicker /></PageHead>
      <HomeButtons toSend={toSend} low={low} />
      {(
        <Link to="/app/alert" className="flex items-center justify-between gap-3 px-5 lg:px-8 py-4 bg-paper border-beam-b hover:bg-ink hover:text-concrete min-h-[56px]">
          <span className="grid"><span className="font-extrabold uppercase">{t('Check bank alert')}</span><span className="font-tech text-[11px] uppercase opacity-70">{awaitingDirect === 0 ? t('Money came in? Find who paid') : awaitingDirect === 1 ? t('1 order waiting for your payment') : t('{n} orders waiting for your payment', { n: awaitingDirect })}</span></span>
          <ArrowUpRight className="w-5 h-5 shrink-0" aria-hidden />
        </Link>
      )}
      {requests > 0 && (
        <Link to="/app/wholesalers" className="flex items-center justify-between gap-3 px-5 lg:px-8 py-4 bg-ink text-concrete border-beam-b hover:bg-signal hover:text-white min-h-[56px]">
          <span className="font-extrabold uppercase">{requests === 1 ? t('1 wholesaler request waiting') : t('{n} wholesaler requests waiting', { n: requests })}</span>
          <ArrowUpRight className="w-5 h-5 shrink-0" aria-hidden />
        </Link>
      )}
      {current && <OwesToday merchant={current} />}
      {current && <TodaySoFar merchant={current} refreshKey={orders.data} />}
      <Completion compact />
      {/* Everything else, for the days the owner wants the full picture. */}
      <details className="group/more border-beam-b">
        <summary className="px-5 lg:px-8 py-4 min-h-[56px] cursor-pointer select-none flex items-center justify-between gap-3 hover:bg-paper">
          <span className="label text-[11px]">{t('More numbers · profit, sales, buyers, top sellers')}</span>
          <span className="label text-[10px] group-open/more:hidden">{t('Open')}</span><span className="label text-[10px] hidden group-open/more:inline">{t('Close')}</span>
        </summary>
      {current && <MoneyAndStock merchant={current} />}
      {/* Beamed cells, like the rest of Woriki: one 2px grid, no floating cards. */}
      <div className="grid grid-cols-2 xl:grid-cols-4 gap-0.5 bg-ink border-beam-t border-beam-b">
        <Stat label="Orders to pack" value={toPack} to="/app/orders" hot={toPack > 0} />
        <Stat label="Waiting for payment" value={awaiting} to="/app/orders" />
        <Stat label="Wholesaler requests" value={requests} to="/app/wholesalers" hot={requests > 0} />
        <Stat label="Low or sold out" value={low} to="/app/stock?stock=low" />
      </div>
      {soon('analytics') ? <p className="px-5 lg:px-8 py-4 text-sm opacity-70 border-beam-b">{t('Charts of your sales, buyers and top sellers are coming soon.')}</p> : <>
      <div className="grid xl:grid-cols-[1.6fr_1fr] gap-0.5 bg-ink border-beam-b">
        <Card title="Sales · last 14 days" note={change === null ? undefined : `${change >= 0 ? '+' : ''}${change}% on last week`}>
          <DayBars days={days} />
        </Card>
        <Card title="Who buys from you" note="30 days">
          <Donut parts={[
            { label: 'Wholesale', value: tiers.wholesale, color: '#FF3300' },
            { label: 'Retail', value: tiers.retail, color: 'rgb(var(--c-ink))' },
          ]} />
        </Card>
      </div>
      <div className="grid xl:grid-cols-2 gap-0.5 bg-ink border-beam-b">
        <Card title="Top sellers" note="30 days" action={{ to: '/app/products', label: 'Products' }}>
          {top.length ? <RankBars rows={top} /> : <p className="muted">Best sellers show here after your first paid orders.</p>}
        </Card>
        <Card title="Where orders come from" note="30 days">
          <Meter label="Website" used={channels.web.orders} max={Math.max(channels.web.orders + channels.whatsapp.orders + channels.stall.orders, 1)} unit={naira(channels.web.kobo)} />
          <Meter label="WhatsApp" used={channels.whatsapp.orders} max={Math.max(channels.web.orders + channels.whatsapp.orders + channels.stall.orders, 1)} unit={naira(channels.whatsapp.kobo)} />
          <Meter label="Stall" used={channels.stall.orders} max={Math.max(channels.web.orders + channels.whatsapp.orders + channels.stall.orders, 1)} unit={naira(channels.stall.kobo)} />
          <p className="muted">Stall sales you record in Stock (with the money received) count here and come off the same stock count.</p>
        </Card>
      </div>
      <div><BuyerMap orders={orders.data ?? []} home={[current?.market, current?.city]} /></div>
      </>}
      </details>
      {current?.plan !== 'pro' && (
        <div className="border-beam-b">
          <Card title="Free plan" action={{ to: '/pricing', label: 'See plans', external: true }}>
            <div className="grid sm:grid-cols-2 gap-6">
              <Meter label="Products on sale · no limit" used={(products.data ?? []).filter((p) => p.is_active).length} max={Math.max((products.data ?? []).filter((p) => p.is_active).length, 1)} />
              <p className="muted">{thisMonth} paid orders this month · orders are never limited.</p>
            </div>
            <p className="muted">Free forever · 30 days' notice before any limit changes</p>
          </Card>
        </div>
      )}
    </>
  );
}

function Stat({ label, value, to, hot = false }: { label: string; value: number; to: string; hot?: boolean }) {
  return (
    <Link to={to} className={`group p-5 flex flex-col gap-6 bg-concrete ${hot ? 'hover:bg-signal hover:text-white' : 'hover:bg-paper'}`}>
      <span className="label text-[10px]">{label}</span>
      <span className={`text-5xl font-extrabold tracking-tightest tabular-nums ${hot && value > 0 ? 'text-signal group-hover:text-white' : ''}`}>{value}</span>
    </Link>
  );
}

function Card({ title, note, action, children }: { title: string; note?: string; action?: { to: string; label: string; external?: boolean }; children: React.ReactNode }) {
  return (
    <section className="bg-concrete p-5 lg:p-6 grid gap-5 content-start min-w-0">
      <div className="flex items-baseline justify-between gap-3">
        <h2 className="label text-[11px]">{title}</h2>
        {action
          ? <Link to={action.external ? action.to : action.to} className="label text-[10px] opacity-60 hover:opacity-100 hover:text-signal inline-flex items-center gap-1">{action.label} <ArrowUpRight className="w-3 h-3" /></Link>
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
      <div className="flex justify-between gap-3 font-tech text-[11px] uppercase"><span>{label}</span><span className="tabular-nums opacity-70">{unit ? `${used} orders · ${unit}` : `${used} of ${max}`}</span></div>
      <div className="h-2 bg-ink/15"><div className={`h-full ${pct >= 90 ? 'bg-signal' : 'bg-ink'}`} style={{ width: `${pct}%` }} /></div>
    </div>
  );
}
