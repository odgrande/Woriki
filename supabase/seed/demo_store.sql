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
