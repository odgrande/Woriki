import { lazy, StrictMode, Suspense } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter, Route, Routes } from 'react-router-dom';
import './index.css';
import Landing from './pages/Landing';
import CookieNotice from './components/CookieNotice';
import AuthReturn from './components/AuthReturn';
import PageViews from './components/PageViews';
import InviteJoin from './components/InviteJoin';
import { isWorikiHost } from './lib/domain';

// Pages load on demand, so a buyer opening a store link never downloads the dashboard.
const Login = lazy(() => import('./pages/Login'));
const AuthConfirm = lazy(() => import('./pages/AuthConfirm'));
const Me = lazy(() => import('./pages/Me'));
const About = lazy(() => import('./pages/About'));
const AppLayout = lazy(() => import('./pages/app/AppLayout'));
const Start = lazy(() => import('./pages/app/Start'));
const Stock = lazy(() => import('./pages/app/Stock').then((m) => ({ default: m.Stock })));
const Today = lazy(() => import('./pages/app/Today'));
const Orders = lazy(() => import('./pages/app/Orders'));
const Wholesalers = lazy(() => import('./pages/app/Orders').then((m) => ({ default: m.Wholesalers })));
const Products = lazy(() => import('./pages/app/Products'));
const ProductEdit = lazy(() => import('./pages/app/Products').then((m) => ({ default: m.ProductEdit })));
const WhatsAppOrder = lazy(() => import('./pages/app/WhatsAppOrder'));
const Settings = lazy(() => import('./pages/app/Settings'));
const StoreRoute = lazy(() => import('./pages/store/routes'));
const StoreHome = lazy(() => import('./pages/store/StoreHome'));
const ProductPage = lazy(() => import('./pages/store/ProductPage'));
const StoreAccount = lazy(() => import('./pages/store/StoreAccount'));
const StoreWholesale = lazy(() => import('./pages/store/StoreWholesale'));
const StorePolicies = lazy(() => import('./pages/store/StorePolicies'));
const Checkout = lazy(() => import('./pages/store/Checkout'));
const TrackByToken = lazy(() => import('./pages/store/StoreTrack').then((m) => ({ default: m.TrackByToken })));
const TrackLookup = lazy(() => import('./pages/store/StoreTrack').then((m) => ({ default: m.TrackLookup })));
const PrintPage = lazy(() => import('./pages/app/Print'));
const Contact = lazy(() => import('./pages/Contact'));
const Faq = lazy(() => import('./pages/Faq'));
const Legal = lazy(() => import('./pages/Legal'));
const Updates = lazy(() => import('./pages/Updates'));
const Pricing = lazy(() => import('./pages/Pricing'));
const Design = lazy(() => import('./pages/app/Design'));
const Market = lazy(() => import('./pages/Market'));
const DomainStore = lazy(() => import('./pages/DomainStore'));
const Grow = lazy(() => import('./pages/app/Grow'));
const Payouts = lazy(() => import('./pages/app/Payouts'));
const Switch = lazy(() => import('./pages/app/Switch'));
const SwitchPage = lazy(() => import('./pages/Switch'));
const Security = lazy(() => import('./pages/Security'));
const Join = lazy(() => import('./pages/Join'));
const TrackPage = lazy(() => import('./pages/TrackPage'));
const NotFound = lazy(() => import('./pages/NotFound'));
const AdminApp = lazy(() => import('./pages/admin/AdminApp'));
const AdminOverview = lazy(() => import('./pages/admin/Overview'));
const AdminTraffic = lazy(() => import('./pages/admin/Traffic'));
const AdminStores = lazy(() => import('./pages/admin/Stores'));
const AdminUsers = lazy(() => import('./pages/admin/Users'));
const AdminOrders = lazy(() => import('./pages/admin/Orders'));
const AdminBroadcast = lazy(() => import('./pages/admin/Broadcast'));
const AdminSettings = lazy(() => import('./pages/admin/Settings'));
const AdminAudit = lazy(() => import('./pages/admin/Audit'));
const StoreNotFound = lazy(() => import('./pages/store/StoreNotFound'));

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
    <Route path="*" element={<StoreNotFound />} />
  </>
);

const Loading = () => <div className="min-h-screen grid place-items-center font-tech text-xs uppercase">Loading…</div>;

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <BrowserRouter>
      <AuthReturn />
      <PageViews />
      <InviteJoin />
      <div className="noise" aria-hidden />
      <Suspense fallback={<Loading />}>
      <Routes>
        {ownHost
          ? <Route path="/" element={<Landing />} />
          : <Route path="/" element={<DomainStore />}>{storePages}</Route>}
        <Route path="/market" element={<Market />} />
        <Route path="/app" element={<AppLayout />}>
          <Route index element={<Today />} />
          <Route path="start" element={<Start />} />
          <Route path="stock" element={<Stock />} />
          <Route path="orders" element={<Orders />} />
          <Route path="products" element={<Products />} />
          <Route path="products/new" element={<ProductEdit />} />
          <Route path="products/:id" element={<ProductEdit />} />
          <Route path="wholesalers" element={<Wholesalers />} />
          <Route path="whatsapp" element={<WhatsAppOrder />} />
          <Route path="settings" element={<Settings />} />
          <Route path="design" element={<Design />} />
          <Route path="grow" element={<Grow />} />
          <Route path="switch" element={<Switch />} />
          <Route path="payouts" element={<Payouts />} />
        </Route>
        <Route path="/login" element={<Login />} />
        <Route path="/auth/confirm" element={<AuthConfirm />} />
        <Route path="/me" element={<Me />} />
        <Route path="/about" element={<About />} />
        <Route path="/s/:slug" element={<StoreRoute />}>{storePages}</Route>
        <Route path="/pricing" element={<Pricing />} />
        {/* Woriki-only pages; on a store's own domain these paths belong to the store. */}
        {ownHost && <Route path="/switch" element={<SwitchPage />} />}
        {ownHost && <Route path="/security" element={<Security />} />}
        {ownHost && <Route path="/join/:code" element={<Join />} />}
        {ownHost && <Route path="/track" element={<TrackPage />} />}
        {/* Woriki Control: the owners' admin. Not linked anywhere; useless without an admin account and its authenticator app. */}
        {ownHost && (
          <Route path="/admin" element={<AdminApp />}>
            <Route index element={<AdminOverview />} />
            <Route path="traffic" element={<AdminTraffic />} />
            <Route path="stores" element={<AdminStores />} />
            <Route path="users" element={<AdminUsers />} />
            <Route path="orders" element={<AdminOrders />} />
            <Route path="broadcast" element={<AdminBroadcast />} />
            <Route path="settings" element={<AdminSettings />} />
            <Route path="audit" element={<AdminAudit />} />
          </Route>
        )}
        <Route path="/t/:token" element={<TrackByToken />} />
        <Route path="/app/print" element={<PrintPage />} />
        <Route path="/contact" element={<Contact />} />
        <Route path="/faq" element={<Faq />} />
        <Route path="/terms" element={<Legal page="terms" />} />
        <Route path="/privacy" element={<Legal page="privacy" />} />
        <Route path="/cookies" element={<Legal page="cookies" />} />
        <Route path="/shipping" element={<Legal page="shipping" />} />
        <Route path="/refunds" element={<Legal page="refunds" />} />
        <Route path="/updates" element={<Updates />} />
        {ownHost && <Route path="*" element={<NotFound />} />}
      </Routes>
      </Suspense>
      <CookieNotice />
    </BrowserRouter>
  </StrictMode>,
);

// Offline app shell for the shop phone (production builds only).
if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => { navigator.serviceWorker.register('/sw.js').catch(() => {}); });
}
