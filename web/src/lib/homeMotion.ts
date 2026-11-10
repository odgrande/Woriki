/**
 * The home page as an experience: smooth scrolling with a mouse or trackpad,
 * and every section answering the scroll. Photos wipe in and drift, the orange
 * labels decode like a till screen, the three steps light up in turn, phone
 * alerts land with a buzz, the waybill ticks itself and PAID stamps down, the
 * market ticker follows the speed and direction of the scroll, and the footer
 * wordmark rises at the end.
 *
 * The page only carries data-x marks; nothing here owns its words, so the page
 * reads perfectly if this never loads, and it never loads for people who turn
 * motion off (Landing checks before importing it).
 */
type Undo = () => void;

const DECODE = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789#/+';
const DIGITS = '0123456789';

export async function startHomeMotion(root: HTMLElement): Promise<Undo> {
  const [{ gsap }, { ScrollTrigger }] = await Promise.all([import('gsap'), import('gsap/ScrollTrigger')]);
  gsap.registerPlugin(ScrollTrigger);
  const fine = window.matchMedia('(hover: hover) and (pointer: fine)').matches;
  const undo: Undo[] = [];

  // Smooth scrolling, for mouse and trackpad only: phones keep their own feel.
  if (fine) {
    const { default: Lenis } = await import('lenis');
    const lenis = new Lenis({
      lerp: 0.11,
      // Menus, dialogs and anything scrollable inside scroll on their own.
      prevent: (node) => !!node.closest?.('[role="dialog"], [data-lenis-prevent], .overflow-y-auto, .overflow-auto'),
    });
    lenis.on('scroll', ScrollTrigger.update);
    const tick = (time: number) => lenis.raf(time * 1000);
    gsap.ticker.add(tick);
    gsap.ticker.lagSmoothing(0);
    undo.push(() => { gsap.ticker.remove(tick); gsap.ticker.lagSmoothing(500, 33); lenis.destroy(); });
  }

  const all = (sel: string) => Array.from(root.querySelectorAll<HTMLElement>(sel));
  const one = (sel: string) => root.querySelector<HTMLElement>(sel);
  // A photo wipes in only once it has arrived (slow networks): never an empty frame. Gives up waiting after a while.
  const arrived = (imgs: (HTMLImageElement | null)[], ms = 2500) => Promise.race([
    Promise.all(imgs.map((img) => (!img || img.complete ? null : new Promise((ok) => { img.addEventListener('load', ok, { once: true }); img.addEventListener('error', ok, { once: true }); })))),
    new Promise((ok) => window.setTimeout(ok, ms)),
  ]);
  // Images carry a CSS transition on transform (hover zoom); GSAP drives them directly while it moves them.
  const ownTransform = (img: HTMLElement | null) => { if (img) img.style.transition = 'filter .1s linear'; };

  const ctx = gsap.context(() => {
    const off: Undo[] = [];

    // A thin orange beam under the header shows how far down the page you are.
    const bar = one('[data-x="progress"]');
    if (bar) gsap.to(bar, { scaleX: 1, ease: 'none', scrollTrigger: { start: 0, end: 'max', scrub: 0.3 } });

    // Hero: the photo wipes up into place, then drifts as you scroll away; the price tag swings in on its string and keeps swaying.
    const heroPhoto = one('[data-x="hero-photo"]');
    if (heroPhoto) {
      const img = heroPhoto.querySelector('img');
      ownTransform(img);
      const tl = gsap.timeline({ paused: true });
      ScrollTrigger.create({ trigger: heroPhoto, start: 'top 92%', once: true, onEnter: () => { arrived([img]).then(() => tl.play()); } });
      tl.fromTo(heroPhoto, { clipPath: 'inset(100% 0% 0% 0%)' }, { clipPath: 'inset(0% 0% 0% 0%)', duration: 1.3, ease: 'expo.inOut' });
      if (img) {
        tl.fromTo(img, { scale: 1.3 }, { scale: 1.08, duration: 1.8, ease: 'expo.out' }, 0);
        gsap.to(img, { yPercent: 7, ease: 'none', scrollTrigger: { trigger: heroPhoto, start: 'top top', end: 'bottom top', scrub: true } });
      }
      const tag = one('[data-x="tag"]');
      if (tag) {
        gsap.set(tag, { transformOrigin: '22px 22px' });
        tl.from(tag, { rotation: -28, y: -40, autoAlpha: 0, duration: 1.7, ease: 'elastic.out(1, 0.4)' }, 0.85)
          .to(tag, { rotation: 1.6, duration: 2.6, ease: 'sine.inOut', yoyo: true, repeat: -1 });
        if (fine) {
          // The tag leans toward the mouse, like card stock catching a draught.
          gsap.set(tag.parentElement, { perspective: 900 });
          const rx = gsap.quickTo(tag, 'rotationX', { duration: 0.6, ease: 'power3.out' });
          const ry = gsap.quickTo(tag, 'rotationY', { duration: 0.6, ease: 'power3.out' });
          const move = (e: MouseEvent) => {
            const r = heroPhoto.getBoundingClientRect();
            ry(((e.clientX - r.left) / r.width - 0.5) * 18);
            rx(-((e.clientY - r.top) / r.height - 0.5) * 14);
          };
          const leave = () => { rx(0); ry(0); };
          heroPhoto.addEventListener('mousemove', move);
          heroPhoto.addEventListener('mouseleave', leave);
          off.push(() => { heroPhoto.removeEventListener('mousemove', move); heroPhoto.removeEventListener('mouseleave', leave); });
        }
      }
    }

    // The market ticker runs with the scroll: faster when you scroll fast, backwards when you scroll up, a little lean at speed.
    all('.ticker').forEach((list) => {
      const seconds = parseFloat(list.style.animationDuration) || 120;
      list.style.animation = 'none';
      const loop = gsap.to(list, { xPercent: -50, ease: 'none', duration: seconds, repeat: -1 });
      const lean = gsap.quickTo(list, 'skewX', { duration: 0.4, ease: 'power3.out' });
      let dir = 1;
      let hover = false;
      ScrollTrigger.create({
        start: 0, end: 'max',
        onUpdate: (self) => {
          const v = self.getVelocity();
          dir = self.direction;
          if (hover) return;
          gsap.to(loop, { timeScale: dir * Math.min(1 + Math.abs(v) / 220, 9), duration: 0.15, overwrite: true });
          gsap.to(loop, { timeScale: dir, duration: 1.4, delay: 0.25, ease: 'power2.out' });
          lean(gsap.utils.clamp(-7, 7, -v / 380));
          gsap.delayedCall(0.2, () => lean(0));
        },
      });
      const wrap = list.parentElement;
      if (wrap && fine) {
        const stop = () => { hover = true; gsap.to(loop, { timeScale: 0, duration: 0.5, overwrite: true }); };
        const go = () => { hover = false; gsap.to(loop, { timeScale: dir, duration: 0.8, overwrite: true }); };
        wrap.addEventListener('mouseenter', stop);
        wrap.addEventListener('mouseleave', go);
        off.push(() => { wrap.removeEventListener('mouseenter', stop); wrap.removeEventListener('mouseleave', go); });
      }
      off.push(() => { list.style.animation = ''; });
    });

    // Orange labels decode like a till screen as they arrive; step numbers roll like a counter.
    const decode = (el: HTMLElement, chars: string, duration: number) => {
      const nodes: Text[] = [];
      const walk = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
      while (walk.nextNode()) if ((walk.currentNode.nodeValue ?? '').trim()) nodes.push(walk.currentNode as Text);
      if (!nodes.length) return;
      ScrollTrigger.create({
        trigger: el, start: 'top 90%', once: true,
        onEnter: () => {
          const real = nodes.map((n) => n.nodeValue ?? '');
          const wrote = [...real];
          const state = { p: 0 };
          gsap.to(state, {
            p: 1, duration, ease: 'none',
            onUpdate: () => nodes.forEach((n, i) => {
              if (n.nodeValue !== wrote[i]) return;           // the page changed the words (language): leave them be
              const shown = Math.floor(state.p * real[i].length);
              const out = real[i].split('').map((c, k) => (k < shown || c === ' ' || c === '·' ? c : chars[(Math.random() * chars.length) | 0])).join('');
              n.nodeValue = out;
              wrote[i] = out;
            }),
            onComplete: () => nodes.forEach((n, i) => { if (n.nodeValue === wrote[i]) n.nodeValue = real[i]; }),
          });
        },
      });
    };
    all('main p.label.text-signal').forEach((el) => decode(el, DECODE, 0.9));
    all('[data-x="num"]').forEach((el) => decode(el, DIGITS, 0.7));

    // Photos in sections wipe up into their frames as they arrive.
    all('[data-x-img]').forEach((box) => {
      const img = box.querySelector<HTMLImageElement>('img');
      ownTransform(img);
      const tl = gsap.timeline({ paused: true });
      ScrollTrigger.create({ trigger: box, start: 'top 88%', once: true, onEnter: () => { arrived([img]).then(() => tl.play()); } });
      tl.fromTo(box, { clipPath: 'inset(100% 0% 0% 0%)' }, { clipPath: 'inset(0% 0% 0% 0%)', duration: 1.1, ease: 'expo.inOut', delay: Number(box.dataset.xImg) || 0 });
      if (img) tl.fromTo(img, { scale: 1.3 }, { scale: 1, duration: 1.6, ease: 'expo.out', clearProps: 'transform', onComplete: () => { img.style.transition = ''; } }, '<');
    });

    // Big photos drift slower than the page (depth), and the market photo slowly pulls back.
    all('[data-x-par]').forEach((img) => {
      ownTransform(img);
      gsap.fromTo(img, { yPercent: -7, scale: 1.16 }, { yPercent: 7, scale: 1.16, ease: 'none', scrollTrigger: { trigger: img.parentElement, start: 'top bottom', end: 'bottom top', scrub: true } });
    });
    all('[data-x="zoom"]').forEach((img) => {
      ownTransform(img);
      gsap.fromTo(img, { scale: 1.3, yPercent: -5 }, { scale: 1.02, yPercent: 4, ease: 'none', scrollTrigger: { trigger: img.parentElement, start: 'top bottom', end: 'bottom top', scrub: true } });
    });

    // Blocks rise into place; full-width strips wipe across.
    all('[data-x="rise"]').forEach((el) => {
      gsap.from(el, { y: 70, autoAlpha: 0, duration: 1.1, ease: 'expo.out', scrollTrigger: { trigger: el, start: 'top 88%', once: true } });
    });
    all('[data-x="wipe"]').forEach((el) => {
      gsap.fromTo(el, { clipPath: 'inset(0% 100% 0% 0%)' }, { clipPath: 'inset(0% 0% 0% 0%)', duration: 1.1, ease: 'expo.inOut', scrollTrigger: { trigger: el, start: 'top 90%', once: true } });
    });

    // Grid cards stay put (their black lines must not jump); what is inside each card rises, card after card. Ticks draw, icons pop.
    const items = all('[data-x-item]');
    items.forEach((it) => {
      gsap.set(Array.from(it.children), { y: 34, autoAlpha: 0 });
      it.querySelectorAll<SVGPathElement>('.tick path').forEach((p) => { p.style.animation = 'none'; p.style.strokeDashoffset = '40'; });
    });
    if (items.length) {
      ScrollTrigger.batch(items, {
        start: 'top 90%', once: true,
        onEnter: (batch) => {
          batch.forEach((it, i) => {
            const at = i * 0.09;
            gsap.to(Array.from((it as HTMLElement).children), { y: 0, autoAlpha: 1, duration: 0.9, ease: 'expo.out', stagger: 0.06, delay: at, clearProps: 'transform' });
            gsap.to((it as HTMLElement).querySelectorAll('.tick path'), { strokeDashoffset: 0, duration: 0.5, ease: 'power2.out', delay: at + 0.35 });
            gsap.from((it as HTMLElement).querySelectorAll('[data-x="pop"]'), { scale: 0, rotation: -40, duration: 0.8, ease: 'back.out(2.6)', delay: at + 0.15 });
          });
        },
      });
      off.push(() => items.forEach((it) => it.querySelectorAll<SVGPathElement>('.tick path').forEach((p) => { p.style.animation = ''; p.style.strokeDashoffset = ''; })));
    }

    // How it works: an orange beam runs across the three steps as you pass them.
    const beam = one('[data-x="how-beam"]');
    if (beam) gsap.fromTo(beam, { scaleX: 0 }, { scaleX: 1, ease: 'none', scrollTrigger: { trigger: beam.parentElement, start: 'top 80%', end: 'bottom 60%', scrub: 0.4 } });

    // Phone alerts: the phone rises, then each alert lands with a buzz.
    const alerts = one('[data-x="alerts"]');
    const phone = one('[data-x="phone"]');
    if (alerts && phone) {
      const notes = Array.from(phone.querySelectorAll<HTMLElement>('.reveal-alert'));
      notes.forEach((n) => { n.style.animation = 'none'; });
      const tl = gsap.timeline({ scrollTrigger: { trigger: phone, start: 'top 80%', once: true } });
      tl.from(phone, { y: 90, rotation: -5, autoAlpha: 0, duration: 1.2, ease: 'expo.out' });
      notes.forEach((n, i) => {
        tl.from(n, { y: -26, autoAlpha: 0, scale: 0.94, duration: 0.6, ease: 'back.out(1.8)' }, 0.7 + i * 0.75)
          .to(phone, { x: 3, duration: 0.05, repeat: 5, yoyo: true, ease: 'none' }, '<')
          .set(phone, { x: 0 });
      });
      off.push(() => notes.forEach((n) => { n.style.animation = ''; }));
    }

    // Three passes: each photo wipes up in turn. On phones (no hover) a pass turns orange as it crosses the middle of the screen.
    const passes = all('[data-x="pass"]');
    if (passes.length) {
      const wipe = gsap.fromTo(passes, { clipPath: 'inset(100% 0% 0% 0%)' }, { clipPath: 'inset(0% 0% 0% 0%)', duration: 1.1, ease: 'expo.inOut', stagger: 0.15, paused: true });
      ScrollTrigger.create({ trigger: passes[0], start: 'top 85%', once: true, onEnter: () => { arrived(passes.map((p) => p.querySelector('img'))).then(() => wipe.play()); } });
      if (!fine) passes.forEach((p) => ScrollTrigger.create({ trigger: p, start: 'top 55%', end: 'bottom 45%', toggleClass: 'is-active' }));
    }

    // Waybill: the steps light up as you scroll; PAID stamps down when payment lands.
    const wb = one('[data-x="wb"]');
    if (wb) {
      const rows = Array.from(wb.querySelectorAll<HTMLElement>('[data-x="wb-row"]'));
      const ink = getComputedStyle(wb).color;
      const tl = gsap.timeline({ scrollTrigger: { trigger: wb, start: 'top 78%', end: 'bottom 52%', scrub: 0.5 } });
      rows.forEach((r, i) => {
        tl.fromTo(r, { opacity: 0.25 }, { opacity: 1, duration: 1 }, i);
        const dot = r.querySelector<HTMLElement>('[data-x="wb-dot"]');
        if (dot && dot.dataset.done) tl.fromTo(dot, { backgroundColor: 'rgba(255,51,0,0)', borderColor: ink, scale: 0.6 }, { backgroundColor: '#FF3300', borderColor: '#FF3300', scale: 1, duration: 0.6 }, i + 0.3);
        const now = r.querySelector('[data-x="wb-now"]');
        if (now) tl.from(now, { scale: 0, duration: 0.4 }, i + 0.5);
      });
      const stamps = all('[data-x="wb-stamp"]');
      const paid = rows[1];
      if (stamps.length && paid) {
        gsap.set(stamps, { autoAlpha: 0 });
        ScrollTrigger.create({
          trigger: paid, start: 'top 62%',
          onEnter: () => {
            gsap.fromTo(stamps, { autoAlpha: 0, scale: 2.8, rotation: -34 }, { autoAlpha: 0.85, scale: 1, rotation: (i) => (i === 0 ? -8 : -14), duration: 0.45, ease: 'power4.in' });
            gsap.fromTo(wb, { x: 0 }, { x: 4, duration: 0.05, repeat: 3, yoyo: true, delay: 0.42, clearProps: 'transform' });
          },
          onLeaveBack: () => gsap.to(stamps, { autoAlpha: 0, duration: 0.2 }),
        });
      }
    }

    // Plain lines that fill in, word by word, as you read down them.
    all('[data-x="hl"]').forEach((el) => {
      gsap.fromTo(el, { '--hl': '0%' }, { '--hl': '100%', ease: 'none', scrollTrigger: { trigger: el, start: 'top 88%', end: 'bottom 55%', scrub: true } });
    });

    // The footer wordmark rises out of the floor as you reach the end.
    const mark = one('[data-x="wordmark"]');
    if (mark) gsap.fromTo(mark, { yPercent: 70 }, { yPercent: 0, ease: 'none', scrollTrigger: { trigger: mark.parentElement, start: 'top bottom', end: 'bottom bottom', scrub: 0.4 } });

    // Orange buttons lean toward the mouse and spring back when it leaves.
    if (fine) {
      all('a.bg-signal').forEach((el) => {
        const xTo = gsap.quickTo(el, 'x', { duration: 0.5, ease: 'power3.out' });
        const yTo = gsap.quickTo(el, 'y', { duration: 0.5, ease: 'power3.out' });
        const move = (e: MouseEvent) => {
          const r = el.getBoundingClientRect();
          xTo((e.clientX - (r.left + r.width / 2)) * 0.22);
          yTo((e.clientY - (r.top + r.height / 2)) * 0.32);
        };
        const leave = () => gsap.to(el, { x: 0, y: 0, duration: 0.9, ease: 'elastic.out(1, 0.35)' });
        el.addEventListener('mousemove', move);
        el.addEventListener('mouseleave', leave);
        off.push(() => { el.removeEventListener('mousemove', move); el.removeEventListener('mouseleave', leave); });
      });
    }

    // Parts that load later (the Market list) move everything below them: re-measure once things settle.
    let wait = 0;
    const ro = new ResizeObserver(() => { window.clearTimeout(wait); wait = window.setTimeout(() => ScrollTrigger.refresh(), 200); });
    ro.observe(root);
    off.push(() => { ro.disconnect(); window.clearTimeout(wait); });

    return () => off.forEach((u) => u());
  }, root);
  undo.push(() => ctx.revert());
  ScrollTrigger.refresh();
  return () => undo.reverse().forEach((u) => u());
}
