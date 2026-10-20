import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter, Route, Routes } from 'react-router-dom';
import './index.css';
import Landing from './pages/Landing';
import Dashboard from './pages/Dashboard';
import Store from './pages/Store';
import Track from './pages/Track';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <BrowserRouter>
      <div className="noise" aria-hidden />
      <Routes>
        <Route path="/" element={<Landing />} />
        <Route path="/app/*" element={<Dashboard />} />
        <Route path="/s/:slug" element={<Store />} />
        <Route path="/t/:token" element={<Track />} />
      </Routes>
    </BrowserRouter>
  </StrictMode>,
);
