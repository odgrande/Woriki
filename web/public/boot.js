// Runs before anything is drawn: decides whether the Woriki cover shows.
// Never on a store (/s/...) or a seller's own domain: those are the seller's
// brand. The app lifts the cover as soon as it has drawn the page.
(function () {
  var h = location.hostname, p = location.pathname, d = document.documentElement;
  // The home page photo starts loading at once, on the home page only.
  if (p === '/') { var l = document.createElement('link'); l.rel = 'preload'; l.as = 'image'; l.href = '/img/hero-trader.webp'; document.head.appendChild(l); }
  var ours = /(^|\.)woriki\.app$/.test(h) || /\.pages\.dev$/.test(h) || h === 'localhost' || h === '127.0.0.1';
  if (!ours || /^\/s\//.test(p) || /^\/app\/print/.test(p)) return;
  d.classList.add('boot');
  try {
    if (/^\/(app|admin)(\/|$)/.test(p) && localStorage.getItem('woriki-dashboard-theme') === 'dark') d.classList.add('boot-dark');
    // Once per visit: later pages in the same visit lift it at once.
    if (sessionStorage.getItem('woriki-boot')) d.classList.add('boot-quick');
    sessionStorage.setItem('woriki-boot', '1');
  } catch (e) { /* storage blocked: the cover still shows and lifts */ }
})();
