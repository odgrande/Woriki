// The demo dashboard (/app/demo): the real dashboard screens running on
// sample data held in this browser tab. Nothing is sent anywhere, and every
// change is gone when the page reloads.

export const DEMO_PREFIX = '/app/demo';
export const isDemo = () => typeof window !== 'undefined' && window.location.pathname.startsWith(DEMO_PREFIX);
/** '/app/orders' -> '/app/demo/orders' while in the demo. */
export const appPath = (path: string) => (isDemo() ? path.replace(/^\/app(?=\/|$)/, DEMO_PREFIX) : path);

type Row = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

// ---------------------------------------------------------------------------
// Sample data: one Balogun jewellery and accessories store
// ---------------------------------------------------------------------------
const IMG = ['/img/gold-hoops.webp', '/img/stall-turquoise.webp', '/img/jewellery-tray.webp', '/img/buyer-beads.webp', '/img/buyer-gold.webp'];
const ITEMS: [string, number, number][] = [ // name, retail ₦, MOQ
  ['Twisted hoop earrings', 4500, 12], ['Layered bead necklace', 12500, 6], ['Charm bracelet set', 9800, 10], ['Stud earrings', 2500, 24],
  ['Chunky chain necklace', 15000, 6], ['Waist beads', 3000, 20], ['Anklet', 2000, 24], ['Cuff bangle', 6500, 12],
  ['Pearl drop earrings', 5500, 12], ['Coral bead set', 35000, 3], ['Cowrie bracelet', 2800, 20], ['Stackable rings', 1800, 36],
  ['Hair cuffs', 1500, 50], ['Brooch', 4000, 12], ['Pendant necklace', 8500, 10], ['Toe rings', 1200, 50],
];
const COLOURS: [string, string][] = [['Gold', '#D4AF37'], ['Silver', '#C9CCD1'], ['Rose gold', '#C98B8B'], ['Turquoise', '#30B5A8'], ['Coral', '#E8584A'], ['Black', '#1A1A1A']];
const FIRST = ['Bola', 'Tunde', 'Chioma', 'Musa', 'Ada', 'Ifeoma', 'Kemi', 'Emeka', 'Zainab', 'Segun', 'Ngozi', 'Femi'];
const LAST = ['Adeyemi', 'Okafor', 'Eze', 'Bello', 'Obi', 'Nwosu', 'Balogun', 'Okeke', 'Yusuf', 'Ade'];
const PLACES = ['Onitsha', 'Aba', 'Ibadan', 'Abuja', 'Kano', 'Port Harcourt', 'Lekki', 'Ikeja'];

let seed = 7;
const rand = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
const pick = <T,>(a: T[]) => a[Math.floor(rand() * a.length)];
const id = (p: string, n: number) => `${p}-${String(n).padStart(4, '0')}-demo`;
const MID = 'merchant-demo';

function build() {
  seed = 7;
  const merchant: Row = {
    id: MID, slug: 'woriki-demo', name: 'Ada Beads (demo)', whatsapp_phone: '+2348030000000', market: 'Balogun',
    qty_unlocks_wholesale: true, hold_minutes: 15, plan: 'pro', listed: true, kind: 'both', category: 'Jewellery', city: 'Lagos',
    tagline: 'Beads and hoops by the dozen, sent nationwide', custom_domain: null, domain_status: 'none',
    alerts: { low_stock: true, low_stock_at: 3, daily_summary: true }, logo_path: null, socials: { instagram: 'adabeads' },
    storefront: {}, banner_path: null,
  };
  const products: Row[] = [];
  let vn = 0;
  for (let i = 0; i < 64; i++) {
    const [base, price, moq] = ITEMS[i % ITEMS.length];
    const size = i < ITEMS.length ? '' : ` · ${['Small', 'Medium', 'Large'][Math.floor(i / ITEMS.length) - 1] ?? 'Mini'}`;
    const n = 1 + Math.floor(rand() * 4);
    const start = Math.floor(rand() * COLOURS.length);
    const kobo = Math.round(price * (1 + Math.floor(i / ITEMS.length) * 0.25)) * 100;
    products.push({
      id: id('prod', i), merchant_id: MID, name: base + size, description: 'Demo item.', wholesale_moq: moq,
      is_active: i % 13 !== 12, featured: i % 9 === 0, sort_order: (i + 1) * 10,
      created_at: new Date(Date.now() - (64 - i) * 864e5 * 1.5).toISOString(),
      product_variants: Array.from({ length: n }, (_, k) => {
        const [label, hex] = COLOURS[(start + k) % COLOURS.length];
        const roll = rand();
        const on = roll < 0.08 ? 0 : roll < 0.2 ? 1 + Math.floor(rand() * 4) : roll < 0.23 ? -2 : 6 + Math.floor(rand() * 240);
        vn++;
        return {
          id: id('var', vn), sku: `${base.split(' ').map((w) => w[0]).join('').toUpperCase()}${i}-${label.slice(0, 3).toUpperCase()}`,
          label, swatch_hex: hex, image_path: IMG[i % IMG.length], retail_price_kobo: kobo, wholesale_price_kobo: Math.round(kobo * 0.7 / 100) * 100,
          stock_on_hand: on, stock_reserved: on > 10 && rand() < 0.15 ? 2 : 0, is_active: true, options: { colour: label },
        };
      }),
    });
  }
  const customers: Row[] = Array.from({ length: 60 }, (_, i) => {
    const name = `${pick(FIRST)} ${pick(LAST)}`;
    return {
      id: id('cust', i), merchant_id: MID, name, phone: `+234803${String(1000000 + i * 7331).slice(-7)}`,
      business_name: i % 3 === 0 ? null : `${name.split(' ')[0]}'s Store, ${pick(PLACES)}`,
      wholesale_status: i < 6 ? 'pending' : i < 40 ? 'approved' : 'none', tier: i < 40 && i >= 6 ? 'wholesale' : 'retail',
      created_at: new Date(Date.now() - i * 864e5).toISOString(),
    };
  });
  const flow = ['paid', 'packaged', 'dispatched', 'arrived', 'delivered'];
  const orders: Row[] = Array.from({ length: 180 }, (_, i) => {
    const c = customers[i % customers.length];
    const lines = Array.from({ length: 1 + Math.floor(rand() * 3) }, () => {
      const p = pick(products); const v = pick(p.product_variants as Row[]);
      const wholesale = c.wholesale_status === 'approved';
      const q = wholesale ? 6 + Math.floor(rand() * 30) : 1 + Math.floor(rand() * 4);
      return { quantity: q, unit_price_kobo: wholesale ? v.wholesale_price_kobo : v.retail_price_kobo, price_tier: wholesale ? 'wholesale' : 'retail',
        product_variants: { label: v.label, sku: v.sku, products: { name: p.name } } };
    });
    const age = i * 36e5 * (3 + rand() * 4);
    const roll = rand();
    const status = i < 3 ? 'pending_payment' : roll < 0.06 ? 'expired' : roll < 0.08 ? 'refund_due' : i < 40 ? flow[Math.floor(rand() * 4)] : 'delivered';
    const at = flow.indexOf(status);
    const events = flow.slice(0, at + 1).map((s, k) => ({
      status: s, courier: s === 'dispatched' ? pick(['GIG', 'Jumia', 'Ojota park', 'GUO']) : null,
      waybill_number: s === 'dispatched' ? `GIG-${48000 + i}` : null, created_at: new Date(Date.now() - age + k * 36e5).toISOString(),
    }));
    return {
      id: id('ord', i), merchant_id: MID, reference: `WRK-${(0x3A7C0000 + i * 104729).toString(16).toUpperCase().slice(-8)}`,
      tracking_token: `demo${i}`, channel: i % 4 === 0 ? 'whatsapp' : 'web', status,
      subtotal_kobo: lines.reduce((s, l) => s + l.quantity * l.unit_price_kobo, 0), paid_at: status === 'pending_payment' ? null : new Date(Date.now() - age).toISOString(),
      created_at: new Date(Date.now() - age).toISOString(), hold_expires_at: status === 'pending_payment' ? new Date(Date.now() + 9 * 6e4).toISOString() : null,
      customers: { name: c.name, phone: c.phone, wholesale_status: c.wholesale_status }, order_items: lines, order_events: events,
    };
  });
  const locations: Row[] = [
    { id: id('loc', 0), merchant_id: MID, name: 'Balogun shop', area: 'Balogun, Lagos Island', address: 'Shop 14, Martins Street', phone: null, hours: 'Mon–Sat 8am–6pm', pickup: true, sort_order: 0, created_at: '' },
    { id: id('loc', 1), merchant_id: MID, name: 'Lekki pickup', area: 'Lekki Phase 1', address: null, phone: null, hours: 'Mon–Fri 10am–5pm', pickup: true, sort_order: 1, created_at: '' },
  ];
  return { merchants: [merchant], products, orders, customers, merchant_locations: locations, team: [
    { user_id: 'owner-demo', email: 'you@example.com', role: 'owner', pending: false },
    { user_id: 'staff-demo', email: 'shopgirl@example.com', role: 'staff', pending: false },
  ] as Row[] };
}

let db = build();
const variants = () => db.products.flatMap((p) => p.product_variants as Row[]);

// ---------------------------------------------------------------------------
// A small stand-in for the Supabase query builder
// ---------------------------------------------------------------------------
type Filter = (r: Row) => boolean;
const ok = (data: unknown) => Promise.resolve({ data, error: null });
const fail = (message: string) => Promise.resolve({ data: null, error: { message, code: 'demo' } });

function table(name: string): Row[] {
  if (name === 'product_variants') return variants();
  if (name === 'merchant_members') return [{ role: 'owner', user_id: 'owner-demo', merchants: db.merchants[0] }];
  return (db as unknown as Record<string, Row[]>)[name] ?? [];
}

function from(name: string) {
  const filters: Filter[] = [];
  let op: 'select' | 'update' | 'insert' | 'delete' = 'select';
  let payload: Row | Row[] | null = null;
  let single = false;
  let limit = Infinity;
  const sorts: [string, boolean][] = [];

  const run = () => {
    const rows = table(name);
    if (op === 'select') {
      let out = rows.filter((r) => filters.every((f) => f(r)));
      if (sorts.length) out = [...out].sort((a, b) => { for (const [k, asc] of sorts) { if (a[k] < b[k]) return asc ? -1 : 1; if (a[k] > b[k]) return asc ? 1 : -1; } return 0; });
      out = out.slice(0, limit);
      return ok(single ? out[0] ?? null : structuredClone(out));
    }
    if (op === 'update') {
      for (const r of rows.filter((x) => filters.every((f) => f(x)))) Object.assign(r, payload);
      return ok(null);
    }
    if (op === 'delete') {
      const keep = (r: Row) => !filters.every((f) => f(r));
      if (name === 'merchant_locations') db.merchant_locations = db.merchant_locations.filter(keep);
      if (name === 'products') db.products = db.products.filter(keep);
      return ok(null);
    }
    // insert
    const list = (Array.isArray(payload) ? payload : [payload]) as Row[];
    const made: Row[] = list.map((r) => ({ id: crypto.randomUUID(), created_at: new Date().toISOString(), ...r }));
    for (const r of made) {
      if (name === 'products') db.products.unshift({ is_active: true, featured: false, sort_order: 0, product_variants: [], ...r });
      else if (name === 'product_variants') {
        const p = db.products.find((x) => x.id === r.product_id);
        p?.product_variants.push({ stock_on_hand: 0, stock_reserved: 0, is_active: true, ...r });
      } else if (name === 'merchant_locations') {
        if (db.merchant_locations.length >= 20) return fail('location_limit');
        db.merchant_locations.push(r);
      }
    }
    return ok(single ? made[0] : made);
  };

  const q = {
    select: () => q,
    eq: (k: string, v: unknown) => { filters.push((r) => r[k] === undefined || r[k] === v); return q; },
    neq: (k: string, v: unknown) => { filters.push((r) => r[k] !== v); return q; },
    is: (k: string, v: unknown) => { filters.push((r) => (r[k] ?? null) === v); return q; },
    ilike: (k: string, pattern: string) => { const re = new RegExp(`^${pattern.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/%/g, '.*')}$`, 'i'); filters.push((r) => re.test(String(r[k] ?? ''))); return q; },
    in: (k: string, vs: unknown[]) => { filters.push((r) => vs.includes(r[k])); return q; },
    order: (k: string, o?: { ascending?: boolean }) => { sorts.push([k, o?.ascending !== false]); return q; },
    limit: (n: number) => { limit = n; return q; },
    single: () => { single = true; return q; },
    maybeSingle: () => { single = true; return q; },
    update: (p: Row) => { op = 'update'; payload = p; return q; },
    insert: (p: Row | Row[]) => { op = 'insert'; payload = p; return q; },
    delete: () => { op = 'delete'; return q; },
    then: (res: (v: unknown) => unknown, rej?: (e: unknown) => unknown) => run().then(res, rej),
  };
  return q;
}

const NEXT: Record<string, string> = { paid: 'packaged', packaged: 'dispatched', dispatched: 'arrived', arrived: 'delivered' };

function rpc(fn: string, a: Row = {}) {
  const m = db.merchants[0];
  switch (fn) {
    case 'accept_invites': return ok(0);
    case 'storefront_merchant': return ok([{ ...m, locations: db.merchant_locations }]);
    case 'store_team': return ok(structuredClone(db.team));
    case 'invite_staff': db.team.push({ user_id: null, email: String(a.p_email).trim().toLowerCase(), role: 'staff', pending: true }); return ok(null);
    case 'remove_staff': db.team = db.team.filter((t) => t.email !== a.p_email); return ok(null);
    case 'payout_status': return ok([{ connected: false, ready: false, payments: {} }]);
    case 'record_stock_movement': {
      const v = variants().find((x) => x.id === a.p_variant_id);
      if (!v) return fail('variant_not_found');
      v.stock_on_hand += Number(a.p_delta);
      return ok(null);
    }
    case 'update_order_status': {
      const o = db.orders.find((x) => x.id === a.p_order_id);
      if (!o || NEXT[o.status] !== a.p_status) return fail('invalid_transition');
      o.status = a.p_status;
      o.order_events.push({ status: a.p_status, courier: a.p_courier ?? null, waybill_number: a.p_waybill ?? null, created_at: new Date().toISOString() });
      return ok(null);
    }
    case 'decide_wholesaler': {
      const c = db.customers.find((x) => x.id === a.p_customer_id);
      if (c) { c.wholesale_status = a.p_approve ? 'approved' : 'declined'; c.tier = a.p_approve ? 'wholesale' : 'retail'; }
      return ok(null);
    }
    default: return fail('This is not available in the demo. Open your own store to use it.');
  }
}

/** Shaped like the parts of the Supabase client the dashboard uses. */
export const demoClient = {
  from,
  rpc,
  storage: { from: () => ({
    upload: () => fail('Photos cannot be uploaded in the demo.'),
    getPublicUrl: (p: string) => ({ data: { publicUrl: p } }),
  }) },
  functions: { invoke: () => Promise.resolve({ data: null, error: { message: 'demo', context: new Response(JSON.stringify({ error: 'This is the demo. In your own store this opens the payment provider.' })) } }) },
  auth: {
    getSession: () => ok({ session: null }),
    onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }),
    signOut: () => ok(null),
    getUser: () => ok({ user: null }),
  },
};

/** Start the demo again from the sample data. */
export const resetDemo = () => { db = build(); };
