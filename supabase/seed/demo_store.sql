-- A clearly labelled demo store at /s/woriki-demo, for trying the storefront.
-- Safe to run twice. Example products and prices only.
do $$
declare
  m uuid;
  hoops uuid; beads uuid; tray uuid;
begin
  insert into public.merchants (slug, name, whatsapp_phone)
  values ('woriki-demo', 'Woriki Demo Store', null)
  on conflict (slug) do update set name = excluded.name
  returning id into m;

  if exists (select 1 from public.products where merchant_id = m) then return; end if;

  insert into public.products (merchant_id, name, description, wholesale_moq)
  values (m, 'Twisted hoop earrings', 'Demo item. Medium, 30 mm.', 12) returning id into hoops;
  insert into public.products (merchant_id, name, description, wholesale_moq)
  values (m, 'Layered bead necklace', 'Demo item. Hand-strung, 3 rows.', 6) returning id into beads;
  insert into public.products (merchant_id, name, description, wholesale_moq)
  values (m, 'Charm bracelet set', 'Demo item. 3 bracelets per set.', 10) returning id into tray;

  insert into public.product_variants (merchant_id, product_id, sku, label, swatch_hex, image_path, retail_price_kobo, wholesale_price_kobo, stock_on_hand) values
    (m, hoops, 'DEMO-HOOP-GLD', 'Gold',      '#D4AF37', '/img/gold-hoops.webp',      450000, 300000, 240),
    (m, hoops, 'DEMO-HOOP-SLV', 'Silver',    '#C9CCD1', '/img/gold-hoops.webp',      420000, 280000, 96),
    (m, hoops, 'DEMO-HOOP-RSG', 'Rose gold', '#C98B8B', '/img/gold-hoops.webp',      450000, 300000, 18),
    (m, hoops, 'DEMO-HOOP-GUN', 'Gunmetal',  '#4A4D52', '/img/gold-hoops.webp',      400000, 260000, 0),
    (m, beads, 'DEMO-BEAD-TRQ', 'Turquoise', '#30B5A8', '/img/stall-turquoise.webp', 1250000, 850000, 60),
    (m, beads, 'DEMO-BEAD-CRL', 'Coral',     '#E8584A', '/img/stall-turquoise.webp', 1250000, 850000, 24),
    (m, tray,  'DEMO-CHRM-GLD', 'Gold',      '#D4AF37', '/img/jewellery-tray.webp',  980000, 700000, 40);
end $$;

-- On Woriki Market as an example, never ranked as a real seller.
update public.merchants
   set listed = true, is_example = true, kind = 'both', category = 'Jewellery', market = coalesce(market, 'Balogun'),
       city = 'Lagos', tagline = 'Try Woriki here: real stock, test payments only'
 where slug = 'woriki-demo';

-- More demo items so buyers can try search, colour and stock filters.
-- Safe to run twice: skipped once the store has more than 10 products.
do $$
declare
  m uuid := (select id from public.merchants where slug = 'woriki-demo');
  names text[] := array['Stud earrings', 'Chunky chain necklace', 'Waist beads', 'Anklet', 'Cuff bangle', 'Pearl drop earrings',
    'Coral bead set', 'Cowrie bracelet', 'Stackable rings', 'Hair cuffs', 'Brooch', 'Pendant necklace', 'Toe rings', 'Bead choker', 'Hoop huggies'];
  prices int[] := array[2500, 15000, 3000, 2000, 6500, 5500, 35000, 2800, 1800, 1500, 4000, 8500, 1200, 7000, 3500];
  imgs text[] := array['/img/gold-hoops.webp', '/img/stall-turquoise.webp', '/img/jewellery-tray.webp', '/img/buyer-beads.webp', '/img/buyer-gold.webp'];
  colours text[] := array['Gold', 'Silver', 'Rose gold', 'Turquoise', 'Coral', 'Black'];
  hexes text[] := array['#D4AF37', '#C9CCD1', '#C98B8B', '#30B5A8', '#E8584A', '#1A1A1A'];
  p uuid; i int; k int; n int; c int; size text;
begin
  if m is null or (select count(*) from public.products where merchant_id = m) > 10 then return; end if;
  for i in 0..29 loop
    size := case when i < 15 then '' else ' · Large' end;
    insert into public.products (merchant_id, name, description, wholesale_moq, created_at)
    values (m, names[i % 15 + 1] || size, 'Demo item.', 6 + (i % 4) * 6, now() - (i || ' days')::interval)
    returning id into p;
    n := 1 + (i * 7) % 4;
    for k in 0..n - 1 loop
      c := (i + k) % 6 + 1;
      insert into public.product_variants (merchant_id, product_id, sku, label, swatch_hex, image_path, retail_price_kobo, wholesale_price_kobo, stock_on_hand)
      values (m, p, 'DEMO-' || lpad(i::text, 2, '0') || '-' || upper(left(replace(colours[c], ' ', ''), 3)), colours[c], hexes[c], imgs[i % 5 + 1],
              prices[i % 15 + 1] * (case when i < 15 then 100 else 125 end), prices[i % 15 + 1] * (case when i < 15 then 70 else 88 end),
              case when (i + k) % 9 = 0 then 0 when (i + k) % 7 = 0 then 3 else 12 + ((i * 37 + k * 11) % 200) end);
    end loop;
  end loop;
end $$;
select count(*) as demo_products from public.products p join public.merchants m on m.id = p.merchant_id where m.slug = 'woriki-demo';
