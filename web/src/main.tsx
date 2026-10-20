import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter, Route, Routes } from 'react-router-dom';
import './index.css';
import Landing from './pages/Landing';
import Dashboard from './pages/Dashboard';
import Login from './pages/Login';
import Me from './pages/Me';
import About from './pages/About';
import AppLayout from './pages/app/AppLayout';
import Start from './pages/app/Start';
import { Stock, Today } from './pages/app/Stock';
import Orders, { Wholesalers } from './pages/app/Orders';
import Products, { ProductEdit } from './pages/app/Products';
import WhatsAppOrder from './pages/app/WhatsAppOrder';
import Settings from './pages/app/Settings';
import Store from './pages/Store';
import Track from './pages/Track';
import Contact from './pages/Contact';
import Faq from './pages/Faq';
import Legal from './pages/Legal';
import Updates from './pages/Updates';
import CookieNotice from './components/CookieNotice';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <BrowserRouter>
      <div className="noise" aria-hidden />
      <Routes>
        <Route path="/" element={<Landing />} />
        <Route path="/app/demo" element={<Dashboard />} />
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
        </Route>
        <Route path="/login" element={<Login />} />
        <Route path="/me" element={<Me />} />
        <Route path="/about" element={<About />} />
        <Route path="/s/:slug" element={<Store />} />
        <Route path="/s/:slug/p/:productId" element={<Store />} />
        <Route path="/t/:token" element={<Track />} />
        <Route path="/contact" element={<Contact />} />
        <Route path="/faq" element={<Faq />} />
        <Route path="/terms" element={<Legal page="terms" />} />
        <Route path="/privacy" element={<Legal page="privacy" />} />
        <Route path="/cookies" element={<Legal page="cookies" />} />
        <Route path="/updates" element={<Updates />} />
      </Routes>
      <CookieNotice />
    </BrowserRouter>
  </StrictMode>,
);

// Offline app shell for the shop phone (production builds only).
if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => { navigator.serviceWorker.register('/sw.js').catch(() => {}); });
}
