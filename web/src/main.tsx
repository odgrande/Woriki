import { siteLangReady } from './lib/siteLang';
import { protectImages } from './lib/protectImages';
import HashScroll from './components/HashScroll';
import { StrictMode, Suspense } from 'react';
import { lazyPage } from './lib/lazy';
import { soon } from './lib/flags';
import { RouteBoundary } from './components/ErrorBoundary';
import { createRoot } from 'react-dom/client';
import { BrowserRouter, Navigate, Route, Routes, useParams } from 'react-router-dom';
// The fonts come from woriki.app itself (no call to Google on any page); each weight downloads only when used.
import '@fontsource/inter/400.css';
import '@fontsource/inter/500.css';
import '@fontsource/inter/600.css';
import '@fontsource/inter/700.css';
import '@fontsource/inter/800.css';
import '@fontsource/space-mono/400.css';
import '@fontsource/space-mono/700.css';
import './index.css';
import Landing from './pages/Landing';
import CookieNotice from './components/CookieNotice';
import AuthReturn from './components/AuthReturn';
import PageViews from './components/PageViews';
import SeoMeta from './components/SeoMeta';
import InviteJoin from './components/InviteJoin';
import { SiteThemeRoot } from './components/ThemeToggle';
import TesterKit from './components/TesterKit';
import ScrollReveal from './components/ScrollReveal';
import { BOOT_OUT } from './lib/reveal';
import { isWorikiHost } from './lib/domain';
import { watchInstall } from './lib/install';

// Pages load on demand, so a buyer opening a store link never downloads the dashboard.
const Login = lazyPage(() => import('./pages/Login'));
const AuthConfirm = lazyPage(() => import('./pages/AuthConfirm'));
const Me = lazyPage(() => import('./pages/Me'));
const About = lazyPage(() => import('./pages/About'));
const AppLayout = lazyPage(() => import('./pages/app/AppLayout'));
const Start = lazyPage(() => import('./pages/app/Start'));
const Stock = lazyPage(() => import('./pages/app/Stock').then((m) => ({ default: m.Stock })));
const Today = lazyPage(() => import('./pages/app/Today'));
const Orders = lazyPage(() => import('./pages/app/Orders'));
const BankAlert = lazyPage(() => import('./pages/app/BankAlert'));
const SendGoods = lazyPage(() => import('./pages/app/SendGoods'));
const Invoices = lazyPage(() => import('./pages/app/Invoices'));
const PriceList = lazyPage(() => import('./pages/app/PriceList'));
const InvoiceEdit = lazyPage(() => import('./pages/app/Invoices').then((m) => ({ default: m.InvoiceEdit })));
const InvoiceView = lazyPage(() => import('./pages/app/Invoices').then((m) => ({ default: m.InvoiceView })));
const InvoicePage = lazyPage(() => import('./pages/InvoicePage'));
const Wholesalers = lazyPage(() => import('./pages/app/Orders').then((m) => ({ default: m.Wholesalers })));
const Products = lazyPage(() => import('./pages/app/Products'));
const ProductEdit = lazyPage(() => import('./pages/app/Products').then((m) => ({ default: m.ProductEdit })));
const WhatsAppOrder = lazyPage(() => import('./pages/app/WhatsAppOrder'));
const Bundles = lazyPage(() => import('./pages/app/Bundles'));
const Settings = lazyPage(() => import('./pages/app/Settings'));
const StoreRoute = lazyPage(() => import('./pages/store/routes'));
const StoreHome = lazyPage(() => import('./pages/store/StoreHome'));
const ProductPage = lazyPage(() => import('./pages/store/ProductPage'));
const StoreAccount = lazyPage(() => import('./pages/store/StoreAccount'));
const StoreWholesale = lazyPage(() => import('./pages/store/StoreWholesale'));
const StorePolicies = lazyPage(() => import('./pages/store/StorePolicies'));
const Checkout = lazyPage(() => import('./pages/store/Checkout'));
const TrackByToken = lazyPage(() => import('./pages/store/StoreTrack').then((m) => ({ default: m.TrackByToken })));
const TrackLookup = lazyPage(() => import('./pages/store/StoreTrack').then((m) => ({ default: m.TrackLookup })));
const PrintPage = lazyPage(() => import('./pages/app/Print'));
const Contact = lazyPage(() => import('./pages/Contact'));
const Faq = lazyPage(() => import('./pages/Faq'));
const Legal = lazyPage(() => import('./pages/Legal'));
const Updates = lazyPage(() => import('./pages/Updates'));
const Status = lazyPage(() => import('./pages/Status'));
const Docs = lazyPage(() => import('./pages/Docs'));
const Pricing = lazyPage(() => import('./pages/Pricing'));
const Design = lazyPage(() => import('./pages/app/Design'));
const Market = lazyPage(() => import('./pages/Market'));
const DomainStore = lazyPage(() => import('./pages/DomainStore'));
const Grow = lazyPage(() => import('./pages/app/Grow'));
const Payouts = lazyPage(() => import('./pages/app/Payouts'));
const Messages = lazyPage(() => import('./pages/app/Messages'));
const StartStore = lazyPage(() => import('./pages/StartStore'));
const Unsubscribe = lazyPage(() => import('./pages/Unsubscribe'));
const Switch = lazyPage(() => import('./pages/app/Switch'));
const SwitchPage = lazyPage(() => import('./pages/Switch'));
const FoundersPage = lazyPage(() => import('./pages/Founders'));
const FeaturesPage = lazyPage(() => import('./pages/Features'));
const AffiliatePage = lazyPage(() => import('./pages/Affiliate'));
const AffiliateLink = lazyPage(() => import('./pages/Affiliate').then((m) => ({ default: m.AffiliateLink })));
const AdminAffiliates = lazyPage(() => import('./pages/admin/Affiliates'));
const PartnerPage = lazyPage(() => import('./pages/Partner'));
const AdminPartners = lazyPage(() => import('./pages/admin/Partners'));
const Security = lazyPage(() => import('./pages/Security'));
const Download = lazyPage(() => import('./pages/Download'));
const Join = lazyPage(() => import('./pages/Join'));
const TrackPage = lazyPage(() => import('./pages/TrackPage'));
const NotFound = lazyPage(() => import('./pages/NotFound'));
const AdminApp = lazyPage(() => import('./pages/admin/AdminApp'));
const AdminOverview = lazyPage(() => import('./pages/admin/Overview'));
const AdminTraffic = lazyPage(() => import('./pages/admin/Traffic'));
const AdminStores = lazyPage(() => import('./pages/admin/Stores'));
const AdminApprovals = lazyPage(() => import('./pages/admin/Approvals'));
const AdminBankChecks = lazyPage(() => import('./pages/admin/BankChecks'));
const AdminReports = lazyPage(() => import('./pages/admin/Reports'));
const AdminPayouts = lazyPage(() => import('./pages/admin/Payouts'));
const Report = lazyPage(() => import('./pages/Report'));
const AdminUsers = lazyPage(() => import('./pages/admin/Users'));
const AdminOrders = lazyPage(() => import('./pages/admin/Orders'));
const AdminBroadcast = lazyPage(() => import('./pages/admin/Broadcast'));
const AdminSettings = lazyPage(() => import('./pages/admin/Settings'));
const AdminAudit = lazyPage(() => import('./pages/admin/Audit'));
const AdminTesters = lazyPage(() => import('./pages/admin/Testers'));
const AdminInvites = lazyPage(() => import('./pages/admin/Invites'));
const JoinInvite = lazyPage(() => import('./pages/JoinInvite'));
// /join/CODE: a seller's referral link (6 characters) or a Woriki invite (32), told apart by the code.
function JoinRoute() {
  const { code = '' } = useParams();
  return /^[0-9a-f]{32}$/i.test(code) ? <JoinInvite /> : <Join />;
}
const Tester = lazyPage(() => import('./pages/Tester'));
const StoreNotFound = lazyPage(() => import('./pages/store/StoreNotFound'));

const ownHost = isWorikiHost(window.location.hostname);

// A store's pages, the same on Woriki (/s/<store>/...) and on the store's own domain.
const storePages = (
  <>
    <Route index element={<StoreHome />} />
    <Route path="p/:productId" element={<ProductPage />} />
    <Route path="account" element={<StoreAccount />} />
    <Route path="wholesale" element={<StoreWholesale />} />
    <Route path="track" element={<TrackLookup />} />
    <Route path="policies" element={<StorePolicies />} />
    <Route path="checkout" element={<Checkout />} />
    <Route path="cart" element={<Navigate to="../checkout" replace />} />
    <Route path="*" element={<StoreNotFound />} />
  </>
);

const Loading = () => <div className="min-h-screen grid place-items-center font-tech text-xs uppercase">Loading…</div>;

// A visitor who chose Yoruba, Hausa or Igbo sees the page in their language from the first draw.
protectImages();
siteLangReady().finally(() => createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <BrowserRouter>
      <HashScroll />
      <AuthReturn />
      <PageViews />
      <SeoMeta />
      <InviteJoin />
      <div className="noise" aria-hidden />
      <RouteBoundary>
      <Suspense fallback={<Loading />}>
      <Routes>
        {ownHost
          ? <Route path="/" element={<Landing />} />
          : <Route path="/" element={<DomainStore />}>{storePages}</Route>}
        <Route path="/market" element={soon('market') ? <Navigate to="/" replace /> : <Market />} />
        <Route path="/app" element={<AppLayout />}>
          <Route index element={<Today />} />
          <Route path="start" element={<Start />} />
          <Route path="stock" element={<Stock />} />
          <Route path="orders" element={<Orders />} />
          <Route path="alert" element={<BankAlert />} />
          <Route path="send" element={<SendGoods />} />
          <Route path="invoices" element={<Invoices />} />
          <Route path="price-list" element={<PriceList />} />
          <Route path="invoices/new" element={<InvoiceEdit />} />
          <Route path="invoices/:id" element={<InvoiceView />} />
          <Route path="invoices/:id/edit" element={<InvoiceEdit />} />
          <Route path="products" element={<Products />} />
          <Route path="bundles" element={soon('bundles') ? <Navigate to="/app/products" replace /> : <Bundles />} />
          <Route path="products/new" element={<ProductEdit />} />
          <Route path="products/:id" element={<ProductEdit />} />
          <Route path="wholesalers" element={<Wholesalers />} />
          <Route path="whatsapp" element={<WhatsAppOrder />} />
          <Route path="settings" element={<Settings />} />
          <Route path="design" element={<Design />} />
          <Route path="grow" element={<Grow />} />
          <Route path="switch" element={<Switch />} />
          <Route path="payouts" element={<Payouts />} />
          <Route path="messages" element={<Messages />} />
        </Route>
        <Route path="/login" element={<Login />} />
        <Route path="/auth/confirm" element={<AuthConfirm />} />
        <Route path="/me" element={<Me />} />
        <Route path="/about" element={<About />} />
        <Route path="/founders" element={<FoundersPage />} />
        <Route path="/features" element={<FeaturesPage />} />
        {ownHost && <Route path="/affiliate" element={<AffiliatePage />} />}
        {ownHost && <Route path="/a/:code" element={<AffiliateLink />} />}
        <Route path="/s/:slug" element={<StoreRoute />}>{storePages}</Route>
        <Route path="/pricing" element={<Pricing />} />
        {/* Woriki-only pages; on a store's own domain these paths belong to the store. */}
        {ownHost && <Route path="/switch" element={<SwitchPage />} />}
        {ownHost && <Route path="/partner" element={<PartnerPage />} />}
        {ownHost && <Route path="/security" element={<Security />} />}
        {ownHost && <Route path="/download" element={<Download />} />}
        {ownHost && <Route path="/join/:code" element={<JoinRoute />} />}
        {ownHost && <Route path="/join" element={<Navigate to="/start" replace />} />}
        {ownHost && <Route path="/i/:token" element={<InvoicePage />} />}
        {ownHost && <Route path="/start" element={<StartStore />} />}
        {ownHost && <Route path="/unsubscribe" element={<Unsubscribe />} />}
        {ownHost && <Route path="/test" element={<Tester />} />}
        {ownHost && <Route path="/test/:code" element={<Tester />} />}
        {ownHost && <Route path="/track" element={<TrackPage />} />}
        {/* Woriki Control: the owners' admin. Not linked anywhere; useless without an admin account and its authenticator app. */}
        {ownHost && (
          <Route path="/admin" element={<AdminApp />}>
            <Route index element={<AdminOverview />} />
            <Route path="traffic" element={<AdminTraffic />} />
            <Route path="approvals" element={<AdminApprovals />} />
            <Route path="bank-details" element={<AdminBankChecks />} />
            <Route path="stores" element={<AdminStores />} />
            <Route path="users" element={<AdminUsers />} />
            <Route path="reports" element={<AdminReports />} />
            <Route path="payouts" element={<AdminPayouts />} />
            <Route path="orders" element={<AdminOrders />} />
            <Route path="broadcast" element={<AdminBroadcast />} />
            <Route path="settings" element={<AdminSettings />} />
            <Route path="audit" element={<AdminAudit />} />
            <Route path="testers" element={<AdminTesters />} />
            <Route path="invites" element={<AdminInvites />} />
            <Route path="partners" element={<AdminPartners />} />
            <Route path="affiliates" element={<AdminAffiliates />} />
          </Route>
        )}
        <Route path="/t/:token" element={<TrackByToken />} />
        <Route path="/app/print" element={<PrintPage />} />
        <Route path="/contact" element={<Contact />} />
        <Route path="/report" element={<Report />} />
        <Route path="/faq" element={<Faq />} />
        <Route path="/terms" element={<Legal page="terms" />} />
        <Route path="/privacy" element={<Legal page="privacy" />} />
        <Route path="/cookies" element={<Legal page="cookies" />} />
        <Route path="/shipping" element={<Legal page="shipping" />} />
        <Route path="/refunds" element={<Legal page="refunds" />} />
        <Route path="/updates" element={<Updates />} />
        <Route path="/status" element={<Status />} />
        <Route path="/docs" element={<Docs />} />
        <Route path="/help" element={<Navigate to="/docs" replace />} />
        {ownHost && <Route path="*" element={<NotFound />} />}
      </Routes>
      </Suspense>
      </RouteBoundary>
      <CookieNotice />
      <TesterKit />
      <SiteThemeRoot enabled={ownHost} />
      <ScrollReveal enabled={ownHost} />
    </BrowserRouter>
  </StrictMode>,
));

// Install as an app: keep the browser's install offer for the Install buttons.
watchInstall();

// Offline app shell for the shop phone (production builds only).
if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => { navigator.serviceWorker.register('/sw.js').catch(() => {}); });
}

// Lift the Woriki cover (index.html, shown by boot.js) once a real page has
// drawn, not the loading placeholder. First visit: at least 0.7s so the mark
// is seen; later pages in the visit, or reduced motion: at once. Never more than 4s.
(() => {
  const el = document.getElementById('boot');
  const html = document.documentElement;
  if (!el) return;
  if (!html.classList.contains('boot')) { el.remove(); return; }
  const quick = html.classList.contains('boot-quick') || window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const root = document.getElementById('root')!;
  let done = false;
  const lift = () => {
    if (done) return;
    done = true;
    observer.disconnect();
    window.setTimeout(() => {
      el.classList.add('out');
      window.dispatchEvent(new Event(BOOT_OUT));
      window.setTimeout(() => { el.remove(); html.classList.remove('boot', 'boot-dark', 'boot-quick'); }, quick ? 0 : 650);
    }, quick ? 0 : Math.max(0, 700 - performance.now()));
  };
  const ready = () => root.querySelector('header, main, nav, aside, [role="main"]') !== null;
  const observer = new MutationObserver(() => { if (ready()) lift(); });
  observer.observe(root, { childList: true, subtree: true });
  if (ready()) lift();
  window.setTimeout(lift, 4000);
})();
