import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter, Route, Routes } from 'react-router-dom';
import './index.css';
import Landing from './pages/Landing';
import Dashboard from './pages/Dashboard';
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
        <Route path="/app/*" element={<Dashboard />} />
        <Route path="/s/:slug" element={<Store />} />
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
