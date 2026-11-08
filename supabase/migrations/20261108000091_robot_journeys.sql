-- Robot buyers (8 Nov). The 15-minute checks knew whether each part of Woriki answered, not
-- whether a real buyer could get through. Now every round a robot walks the main journeys in a
-- store of its own, the way a buyer and a seller do, and then everything it did is undone (it
-- all runs inside one database step that is rolled back), so no store, order, email or stock
-- change is left behind:
--   1. the store page shows the store and its goods, with its delivery choices;
--   2. a buyer orders 2 pieces, sends them to a bus park and pays; the pieces are held, then sold;
--   3. the seller moves the order to delivered, and the buyer's tracking link says so;
--   4. a WhatsApp order paid to the store directly is confirmed and becomes a sale.
-- Each journey is its own check: a broken step turns its part of woriki.app/status red and
-- emails the founders, like any other check.

create function public.robot_journeys() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  r jsonb := '{}'::jsonb;
  v_slug text := 'robot-' || substr(md5(random()::text || clock_timestamp()::text), 1, 12);
  v_m uuid; v_p uuid; v_v uuid; v_n int;
  o record; v_ref text; v_tok text; v_id uuid; v_t jsonb;
  ok constant jsonb := '{"ok": true}'::jsonb;
  step public.order_status;
  -- Checkout places an order as the buyer (it switches who is asking); the robot switches back after.
  v_claims text := current_setting('request.jwt.claims', true);
begin
  if not public.is_service_role() then raise exception 'forbidden' using errcode = '42501'; end if;
  begin
    -- A robot store, ready to sell: 3 products with stock, a WhatsApp number and a town.
    insert into public.merchants (slug, name, whatsapp_phone, city, approval, verified_at)
    values (v_slug, 'Woriki Robot Store', '08030000000', 'Lagos', 'approved', now()) returning id into v_m;
    for i in 1..3 loop
      insert into public.products (merchant_id, name, wholesale_moq) values (v_m, 'Robot item ' || i, 12) returning id into v_p;
      insert into public.product_variants (merchant_id, product_id, sku, label, retail_price_kobo, wholesale_price_kobo, stock_on_hand)
      values (v_m, v_p, 'ROBOT-' || i, 'Standard', 500000, 350000, 50) returning id into v_v;
    end loop;

    -- 1. The store page.
    begin
      select count(distinct product_id) into v_n from public.storefront_catalog(v_slug);
      if v_n < 3 then raise exception 'The store page shows % of 3 products', v_n; end if;
      if (public.store_delivery_options(v_slug) ->> 'park') is null then raise exception 'The delivery choices are missing'; end if;
      r := r || jsonb_build_object('journey_store', ok || '{"note": "The store page shows the store, its goods and its delivery choices"}');
    exception when others then
      r := r || jsonb_build_object('journey_store', jsonb_build_object('ok', false, 'note', left('Store page: ' || sqlerrm, 300)));
    end;

    -- 2. Order, bus park, payment.
    begin
      select * into o from public.checkout_as(null, null, v_slug, 'Robot Buyer', '08031234567',
        jsonb_build_array(jsonb_build_object('variant_id', v_v, 'quantity', 2)), 'web');
      perform set_config('request.jwt.claims', v_claims, true);
      v_ref := o.order_reference; v_tok := o.tracking_token;
      perform public.set_order_delivery(v_ref, '{"method": "park", "park": "Robot Motor Park", "city": "Ado-Ekiti", "state": "Ekiti"}'::jsonb);
      if (select stock_reserved from public.product_variants where id = v_v) <> 2 then raise exception 'The 2 pieces were not held while the buyer pays'; end if;
      perform public.confirm_payment(v_ref, 'ROBOT-' || v_ref, (select subtotal_kobo + delivery_fee_kobo from public.orders where reference = v_ref));
      if (select status::text from public.orders where reference = v_ref) <> 'paid' then raise exception 'The payment did not make the order paid'; end if;
      if (select stock_on_hand from public.product_variants where id = v_v) <> 48 then raise exception 'The 2 pieces did not come off the stock'; end if;
      r := r || jsonb_build_object('journey_buy', ok || '{"note": "Order, bus park, payment and stock all right"}');
    exception when others then
      r := r || jsonb_build_object('journey_buy', jsonb_build_object('ok', false, 'note', left('Order and payment: ' || sqlerrm, 300)));
    end;

    -- 3. Packed, sent, at the park, delivered; the tracking link follows.
    begin
      select id into v_id from public.orders where reference = v_ref;
      if v_id is null then raise exception 'No paid order to move (the order journey failed)'; end if;
      foreach step in array array['packaged', 'dispatched', 'arrived', 'delivered']::public.order_status[] loop
        perform public.update_order_status(v_id, step, null, null, case when step = 'dispatched' then 'ROBOT-WB-1' end);
      end loop;
      v_t := public.order_tracking(v_tok);
      if v_t ->> 'status' <> 'delivered' then raise exception 'The tracking link says % instead of delivered', coalesce(v_t ->> 'status', 'nothing'); end if;
      if v_t -> 'delivery' ->> 'park' is distinct from 'Robot Motor Park' then raise exception 'The tracking link lost the bus park'; end if;
      r := r || jsonb_build_object('journey_track', ok || '{"note": "Order steps and the tracking link all right"}');
    exception when others then
      r := r || jsonb_build_object('journey_track', jsonb_build_object('ok', false, 'note', left('Order steps and tracking: ' || sqlerrm, 300)));
    end;

    -- 4. A WhatsApp order paid to the store directly.
    begin
      select * into o from public.checkout_as(null, null, v_slug, 'Robot WhatsApp Buyer', '08037654321',
        jsonb_build_array(jsonb_build_object('variant_id', v_v, 'quantity', 1)), 'web');
      perform set_config('request.jwt.claims', v_claims, true);
      perform public.make_direct_order(o.order_reference);
      select id into v_id from public.orders where reference = o.order_reference;
      perform public.confirm_direct_payment(v_id, 'Robot check');
      if (select status::text from public.orders where id = v_id) <> 'paid' then raise exception 'Payment received did not make the order paid'; end if;
      r := r || jsonb_build_object('journey_whatsapp', ok || '{"note": "WhatsApp order held, then confirmed paid"}');
    exception when others then
      r := r || jsonb_build_object('journey_whatsapp', jsonb_build_object('ok', false, 'note', left('WhatsApp order: ' || sqlerrm, 300)));
    end;

    -- Undo everything the robot did (and be the server again).
    perform set_config('request.jwt.claims', v_claims, true);
    raise exception 'robot_rollback';
  exception when others then
    if sqlerrm <> 'robot_rollback' then
      r := r || jsonb_build_object('journey_setup', jsonb_build_object('ok', false, 'note', left('Robot store could not be set up: ' || sqlerrm, 300)));
    end if;
  end;
  return r;
end $$;
revoke all on function public.robot_journeys() from public, anon, authenticated;
grant execute on function public.robot_journeys() to service_role;

-- The robot's journeys and the server's table access belong to the parts of the status page.
create or replace function public.health_parts() returns jsonb language sql immutable set search_path = '' as $$
  select '{"website": ["site", "store", "api", "journey_store"], "checkout": ["checkout", "api", "journey_buy", "journey_whatsapp", "journey_setup"],
           "payments": ["bachs", "webhook", "tables"], "delivery": ["shipbubble", "shipping", "bookings", "journey_track"],
           "notifications": ["emails", "jobs"]}'::jsonb
$$;

-- Every round runs the robot too.
do $$
declare def text; fixed text;
begin
  def := pg_get_functiondef('public.record_health(jsonb)'::regprocedure);
  fixed := replace(def, 'v_all := p_results || public.health_internal();', 'v_all := p_results || public.health_internal() || public.robot_journeys();');
  if fixed = def then raise exception 'record_health: line not found'; end if;
  execute fixed;
end $$;
