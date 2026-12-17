-- G-05b (#27, 17 Dec): the merch store's records and rules. Claude 4's screens (#495) read these; the payments Worker
-- takes the money. No products, prices or delivery options are made here: they are Muheez's.
--   * Off everywhere: platform_flags.merch_store. While it's off the catalogue is empty, no order can start, and no
--     product or delivery option can be saved, as in the coin shop (G-05). What's already paid for carries on: the
--     payment is recorded, and the order can be packed and sent.
--   * To get products ready before anyone sees them: switch it on and leave them hidden (shown = false).
--   * The page sends what was picked and how many. Every price, total and share is worked out here.
--   * Stock is taken when the order starts and held for 45 minutes. Unpaid by then, it goes back.
--   * An order is paid only when the Worker has checked the payment with Paystack (apply_store_payment).
--   * Nothing here touches coins or XP, and there is no link from an order to a member.
--   * A buyer's name, email, phone and address are kept on the order and nowhere else. Only an approver on platform_staff
--     (Muheez, 17 Dec) reads them, through store_admin: other admins see the order without them. The receipt (store_order) never has them. An order nobody paid loses them after 7 days.

-- MT-04's function: one more allowed name, off, and every other flag stays as it is.
select private.allow_feature_flag('merch_store', 'G-05b: off until Muheez sets the products and prices and opens the store');

create function private.store_on() returns boolean language sql stable security definer set search_path = ''
as $$ select exists (select 1 from public.platform_flags where key = 'merch_store' and enabled) $$;

create table public.store_products (
  id                 uuid primary key default gen_random_uuid(),
  space_id           uuid not null references public.spaces (id) on delete cascade,
  slug               text not null unique check (slug ~ '^[a-z0-9][a-z0-9-]{1,60}$'),
  name               text not null check (char_length(btrim(name)) between 2 and 80),
  type               text not null check (type in ('tote', 'tee', 'bucket_hat', 'bottle', 'tumbler', 'bundle')),
  collection         text check (char_length(collection) <= 60),
  description        text not null default '' check (char_length(description) <= 2000),
  price_kobo         bigint not null check (price_kobo between 10000 and 100000000),       -- ₦100 to ₦1,000,000
  cost_kobo          bigint check (cost_kobo >= 0),                                        -- what it costs WMT; null: not known
  drop_at            timestamptz,
  limited            boolean not null default false,
  contribution_basis text not null default 'revenue' check (contribution_basis in ('revenue', 'profit', 'fixed')),
  contribution_value bigint check (contribution_value >= 0),                               -- % or kobo; null: not decided
  shown              boolean not null default false,
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now(),
  check (contribution_basis = 'fixed' or contribution_value <= 100)
);
create trigger store_products_updated_at before update on public.store_products for each row execute function private.set_updated_at();

create table public.store_variants (
  id         uuid primary key default gen_random_uuid(),
  product_id uuid not null references public.store_products (id) on delete cascade,
  colour     text not null check (char_length(btrim(colour)) between 1 and 40),
  hex        text not null check (hex ~ '^#[0-9a-fA-F]{6}$'),
  size       text check (char_length(btrim(size)) between 1 and 12),
  stock      integer not null default 0 check (stock between 0 and 100000),
  sold       boolean not null default true,          -- false: taken off sale, kept for the orders that have it
  position   smallint not null default 0
);
create index store_variants_product_idx on public.store_variants (product_id, position);

create table public.store_bundle_items (
  bundle_id  uuid not null references public.store_products (id) on delete cascade,
  product_id uuid not null references public.store_products (id) on delete cascade,
  quantity   smallint not null check (quantity between 1 and 5),
  position   smallint not null default 0,
  primary key (bundle_id, product_id),
  check (bundle_id <> product_id)
);

create table public.store_delivery (
  id            uuid primary key default gen_random_uuid(),
  space_id      uuid not null references public.spaces (id) on delete cascade,
  name          text not null check (char_length(btrim(name)) between 2 and 60),
  price_kobo    bigint not null check (price_kobo between 0 and 100000000),
  needs_address boolean not null default true,
  shown         boolean not null default true,
  position      smallint not null default 0
);

create table public.store_orders (
  id                uuid primary key default gen_random_uuid(),
  space_id          uuid not null references public.spaces (id),
  code              text not null unique,                        -- the receipt's link: 128 random bits
  reference         text not null unique,                        -- ours, at Paystack
  status            text not null default 'pending' check (status in ('pending', 'paid', 'packed', 'sent', 'delivered', 'cancelled', 'refunded')),
  buyer             jsonb,                                       -- name, email, phone, address
  delivery_name     text not null,
  delivery_kobo     bigint not null check (delivery_kobo >= 0),
  items_kobo        bigint not null check (items_kobo > 0),
  total_kobo        bigint generated always as (items_kobo + delivery_kobo) stored,
  contribution_kobo bigint check (contribution_kobo >= 0),       -- null: a share in it wasn't decided when it was bought
  holds_stock       boolean not null default true,
  hold_until        timestamptz not null,
  placed_at         timestamptz not null default now(),
  paid_at           timestamptz,
  checked_at        timestamptz,                                 -- when the sweep last asked Paystack
  paystack_id       bigint,
  note              text check (char_length(note) <= 300),
  updated_at        timestamptz not null default now()
);
create index store_orders_space_idx on public.store_orders (space_id, placed_at desc);
create index store_orders_pending_idx on public.store_orders (placed_at) where status = 'pending';
create trigger store_orders_updated_at before update on public.store_orders for each row execute function private.set_updated_at();

create table public.store_order_items (
  id         uuid primary key default gen_random_uuid(),
  order_id   uuid not null references public.store_orders (id) on delete cascade,
  position   smallint not null,
  name       text not null,                                      -- as it was when it was bought
  detail     text not null default '',
  quantity   smallint not null check (quantity between 1 and 10),
  price_kobo bigint not null                                     -- each
);
create index store_order_items_order_idx on public.store_order_items (order_id, position);

-- What an order took from the shelf, so the same comes back.
create table public.store_order_stock (
  order_id   uuid not null references public.store_orders (id) on delete cascade,
  variant_id uuid not null references public.store_variants (id),
  quantity   integer not null check (quantity > 0),
  primary key (order_id, variant_id)
);

do $$ declare t text; begin
  foreach t in array array['store_products', 'store_variants', 'store_bundle_items', 'store_delivery', 'store_orders', 'store_order_items', 'store_order_stock'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from public, anon, authenticated', t);   -- only through the functions below
  end loop;
end $$;

insert into private.rate_limit_rules (name, max_hits, period_seconds, note) values
  ('store_order_visitor', 10, 3600, 'Store orders one visitor can start in an hour: each holds stock'),
  ('store_order_email', 10, 3600, 'Store orders one email can start in an hour')
on conflict (name) do nothing;

create function private.store_product_json(p public.store_products) returns jsonb language sql stable security definer set search_path = ''
as $$
  select jsonb_build_object('id', p.id, 'slug', p.slug, 'name', p.name, 'type', p.type, 'collection', p.collection, 'description', p.description,
    'price_kobo', p.price_kobo, 'drop_at', p.drop_at, 'limited', p.limited,
    'contribution', jsonb_build_object('basis', p.contribution_basis, 'value', p.contribution_value),
    'variants', coalesce((select jsonb_agg(jsonb_build_object('id', v.id, 'colour', v.colour, 'hex', v.hex, 'size', v.size, 'stock', v.stock) order by v.position, v.id)
                            from public.store_variants v where v.product_id = p.id and v.sold), '[]'),
    'bundle_of', coalesce((select jsonb_agg(jsonb_build_object('product_id', b.product_id, 'quantity', b.quantity) order by b.position, b.product_id)
                             from public.store_bundle_items b where b.bundle_id = p.id), '[]'))
$$;

create function private.store_order_json(o public.store_orders) returns jsonb language sql stable security definer set search_path = ''
as $$
  select jsonb_build_object('code', o.code, 'status', o.status, 'placed_at', o.placed_at, 'delivery_name', o.delivery_name, 'delivery_kobo', o.delivery_kobo,
    'total_kobo', o.total_kobo, 'contribution_kobo', o.contribution_kobo,
    'items', (select coalesce(jsonb_agg(jsonb_build_object('name', i.name, 'detail', i.detail, 'quantity', i.quantity, 'price_kobo', i.price_kobo) order by i.position), '[]')
                from public.store_order_items i where i.order_id = o.id))
$$;

-- For anyone, signed in or not.
create function public.store_catalogue() returns jsonb language sql stable security definer set search_path = ''
as $$
  select case when not private.store_on() then jsonb_build_object('open', false, 'products', '[]'::jsonb, 'delivery', '[]'::jsonb)
  else jsonb_build_object('open', true,
    'products', coalesce((select jsonb_agg(private.store_product_json(p) order by p.created_at, p.id) from public.store_products p join public.spaces s on s.id = p.space_id where s.slug = 'wmt' and p.shown), '[]'),
    'delivery', coalesce((select jsonb_agg(jsonb_build_object('id', d.id, 'name', d.name, 'price_kobo', d.price_kobo, 'needs_address', d.needs_address) order by d.position, d.id)
                            from public.store_delivery d join public.spaces s on s.id = d.space_id where s.slug = 'wmt' and d.shown), '[]')) end
$$;

create function public.store_order(p_code text) returns jsonb language sql stable security definer set search_path = ''
as $$ select private.store_order_json(o) from public.store_orders o where o.code = p_code $$;

-- What one of these gives to Educate an Orphan. Null while its share, or the cost a profit share needs, isn't known.
create function private.store_share(p public.store_products, p_quantity integer) returns bigint language sql immutable set search_path = ''
as $$
  select case when p.contribution_value is null then null
    when p.contribution_basis = 'fixed' then least(p.contribution_value, p.price_kobo) * p_quantity
    when p.contribution_basis = 'revenue' then p.price_kobo * p_quantity * p.contribution_value / 100
    when p.cost_kobo is null then null
    else greatest(p.price_kobo - p.cost_kobo, 0) * p_quantity * p.contribution_value / 100 end
$$;

create function private.store_give_back(p_order uuid) returns void language plpgsql security definer set search_path = ''
as $$
begin
  update public.store_orders set holds_stock = false where id = p_order and holds_stock;
  if not found then return; end if;
  perform 1 from public.store_variants v join public.store_order_stock t on t.variant_id = v.id where t.order_id = p_order order by v.id for update of v;
  update public.store_variants v set stock = least(v.stock + t.quantity, 100000) from public.store_order_stock t where t.order_id = p_order and v.id = t.variant_id;
end;
$$;

-- The Worker, for a buyer: checks the bag, takes the stock and opens the order. Refusals are names the page knows.
create function public.begin_store_order(p_items jsonb, p_delivery uuid, p_buyer jsonb, p_visitor text)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
  v_space uuid := (select id from public.spaces where slug = 'wmt');
  v_line jsonb; v_product public.store_products; v_part uuid; v_parts uuid[]; v_picked uuid[]; v_names text[];
  v_delivery public.store_delivery; v_order public.store_orders; v_variant public.store_variants;
  v_quantity integer; v_items bigint := 0; v_share bigint := 0; v_one bigint; v_position integer := 0;
  v_needs jsonb := '{}'; v_rows jsonb := '[]'; v_key text;
  v_email text := lower(btrim(coalesce(p_buyer ->> 'email', ''))); v_name text := btrim(coalesce(p_buyer ->> 'name', ''));
  v_phone text := btrim(coalesce(p_buyer ->> 'phone', '')); v_address text := btrim(coalesce(p_buyer ->> 'address', ''));
begin
  if not private.store_on() then raise exception 'feature_paused' using errcode = 'P0001'; end if;
  if jsonb_typeof(p_items) is distinct from 'array' or jsonb_array_length(p_items) not between 1 and 20 then raise exception 'bad_bag' using errcode = 'P0001'; end if;
  if char_length(v_name) not between 2 and 100 or v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' or char_length(v_email) > 200
     or v_phone !~ '^\+?[0-9 ()-]{7,24}$' or char_length(v_address) > 400 then raise exception 'bad_buyer' using errcode = 'P0001'; end if;
  select * into v_delivery from public.store_delivery where id = p_delivery and space_id = v_space and shown;
  if not found then raise exception 'bad_delivery' using errcode = 'P0001'; end if;
  if v_delivery.needs_address and char_length(v_address) < 5 then raise exception 'bad_buyer' using errcode = 'P0001'; end if;
  perform private.rate_limit_hit('store_order_visitor', coalesce(nullif(p_visitor, ''), 'unknown'));
  perform private.rate_limit_hit('store_order_email', v_email);

  for v_line in select * from jsonb_array_elements(p_items) loop
    begin
      v_quantity := (v_line ->> 'quantity')::integer;
      v_picked := array(select x::uuid from jsonb_array_elements_text(v_line -> 'variant_ids') with ordinality as t(x, n) order by n);
      select * into v_product from public.store_products where id = (v_line ->> 'product_id')::uuid and space_id = v_space and shown;
    exception when others then raise exception 'bad_bag' using errcode = 'P0001';
    end;
    if v_product.id is null or v_quantity is null or v_quantity not between 1 and 10 then raise exception 'bad_bag' using errcode = 'P0001'; end if;
    if v_product.drop_at > private.rules_now() then raise exception 'not_dropped' using errcode = 'P0001'; end if;
    -- The products to pick from, in the order the page lists them: a bundle's items, or the product itself.
    v_parts := case when v_product.type = 'bundle' then array(select b.product_id from public.store_bundle_items b, generate_series(1, b.quantity) where b.bundle_id = v_product.id order by b.position, b.product_id)
                    else array[v_product.id] end;
    if cardinality(v_parts) = 0 or cardinality(v_parts) <> cardinality(v_picked) then raise exception 'bad_bag' using errcode = 'P0001'; end if;
    v_names := '{}';
    for i in 1 .. cardinality(v_parts) loop
      select * into v_variant from public.store_variants where id = v_picked[i] and product_id = v_parts[i] and sold;
      if not found then raise exception 'bad_bag' using errcode = 'P0001'; end if;
      v_needs := jsonb_set(v_needs, array[v_variant.id::text], to_jsonb(coalesce((v_needs ->> v_variant.id::text)::integer, 0) + v_quantity));
      v_names := v_names || (case when cardinality(v_parts) > 1 then (select name || ': ' from public.store_products where id = v_parts[i]) else '' end || concat_ws(', ', v_variant.colour, v_variant.size));
    end loop;
    v_items := v_items + v_product.price_kobo * v_quantity;
    v_one := private.store_share(v_product, v_quantity);
    v_share := v_share + v_one;                                             -- one unknown makes the whole unknown
    v_rows := v_rows || jsonb_build_object('name', v_product.name, 'detail', array_to_string(v_names, ' · '), 'quantity', v_quantity, 'price_kobo', v_product.price_kobo);
  end loop;

  -- Always in the same order, so two orders wait for each other instead of locking up.
  perform 1 from public.store_variants where id in (select k::uuid from jsonb_object_keys(v_needs) k) order by id for update;
  if exists (select 1 from jsonb_each_text(v_needs) n join public.store_variants v on v.id = n.key::uuid where v.stock < n.value::integer) then
    raise exception 'sold_out' using errcode = 'P0001';
  end if;
  update public.store_variants v set stock = v.stock - n.value::integer from jsonb_each_text(v_needs) n where v.id = n.key::uuid;

  insert into public.store_orders (space_id, code, reference, buyer, delivery_name, delivery_kobo, items_kobo, contribution_kobo, hold_until, placed_at)
  values (v_space, encode(extensions.gen_random_bytes(16), 'hex'), 'wmtstore_' || encode(extensions.gen_random_bytes(12), 'hex'),
    jsonb_build_object('name', v_name, 'email', v_email, 'phone', v_phone, 'address', case when v_delivery.needs_address then v_address else '' end),
    v_delivery.name, v_delivery.price_kobo, v_items, v_share, private.rules_now() + interval '45 minutes', private.rules_now())
  returning * into v_order;
  for v_line in select * from jsonb_array_elements(v_rows) loop
    v_position := v_position + 1;
    insert into public.store_order_items (order_id, position, name, detail, quantity, price_kobo)
    values (v_order.id, v_position, v_line ->> 'name', v_line ->> 'detail', (v_line ->> 'quantity')::smallint, (v_line ->> 'price_kobo')::bigint);
  end loop;
  for v_key in select * from jsonb_object_keys(v_needs) loop
    insert into public.store_order_stock (order_id, variant_id, quantity) values (v_order.id, v_key::uuid, (v_needs ->> v_key)::integer);
  end loop;
  return jsonb_build_object('order_code', v_order.code, 'reference', v_order.reference, 'amount_kobo', v_order.total_kobo, 'currency', 'NGN', 'email', v_email);
end;
$$;

-- Paystack wouldn't open a payment: nothing was charged and nothing can be, so the stock goes back at once.
create function public.drop_store_order(p_reference text) returns void language plpgsql security definer set search_path = ''
as $$
declare v_id uuid;
begin
  update public.store_orders set status = 'cancelled', note = 'The payment couldn''t be started.' where reference = p_reference and status = 'pending' returning id into v_id;
  if v_id is not null then perform private.store_give_back(v_id); end if;
end;
$$;

-- p_verified is Paystack's own answer about the transaction, never the browser's or the webhook's word.
create function public.apply_store_payment(p_reference text, p_verified jsonb) returns text language plpgsql security definer set search_path = ''
as $$
declare v_order public.store_orders; v_short boolean := false;
begin
  select * into v_order from public.store_orders where reference = p_reference for update;
  if not found then return 'unknown'; end if;
  if v_order.paid_at is not null then return 'already'; end if;
  if p_verified ->> 'status' is distinct from 'success' then return 'not_paid'; end if;
  if p_verified ->> 'reference' is distinct from p_reference or p_verified ->> 'currency' is distinct from 'NGN'
     or coalesce((p_verified ->> 'amount')::bigint, 0) <> v_order.total_kobo then
    update public.store_orders set note = 'Paystack''s amount doesn''t match this order. Check it there before doing anything.' where id = v_order.id;
    return 'mismatch';
  end if;
  -- Paid after its 45 minutes: take the stock again if it's still there. If not, a person has to decide.
  if not v_order.holds_stock then
    perform 1 from public.store_variants v join public.store_order_stock t on t.variant_id = v.id where t.order_id = v_order.id order by v.id for update of v;
    v_short := exists (select 1 from public.store_order_stock t join public.store_variants v on v.id = t.variant_id where t.order_id = v_order.id and v.stock < t.quantity);
    if not v_short then
      update public.store_variants v set stock = v.stock - t.quantity from public.store_order_stock t where t.order_id = v_order.id and v.id = t.variant_id;
    end if;
  end if;
  update public.store_orders set status = 'paid', paid_at = coalesce((p_verified ->> 'paid_at')::timestamptz, private.rules_now()), paystack_id = (p_verified ->> 'id')::bigint,
      holds_stock = not v_short,
      note = case when v_short then 'Paid after it was let go, and something in it has sold out since. Refund it, or send it when there''s more.' end
   where id = v_order.id;
  return case when v_short then 'paid_sold_out' else 'applied' end;
end;
$$;

-- Once Paystack shows the payment reversed: refunded in full, or a dispute lost.
create function public.apply_store_reversal(p_reference text, p_kind text) returns text language plpgsql security definer set search_path = ''
as $$
declare v_order public.store_orders;
begin
  select * into v_order from public.store_orders where reference = p_reference for update;
  if not found then return 'unknown'; end if;
  if v_order.status = 'refunded' then return 'already'; end if;
  update public.store_orders set status = 'refunded', note = case when p_kind = 'chargeback' then 'The buyer''s bank took the money back.' else note end where id = v_order.id;
  -- Not sent yet: it's still on the shelf. Sent: whoever gets it back adds it by hand.
  if v_order.status in ('pending', 'paid', 'packed') then perform private.store_give_back(v_order.id); end if;
  return 'applied';
end;
$$;

create function public.note_store_dispute(p_reference text, p_note text) returns text language plpgsql security definer set search_path = ''
as $$
begin
  update public.store_orders set note = left('Dispute at Paystack: ' || coalesce(p_note, 'opened'), 300) where reference = p_reference;
  return case when found then 'noted' else 'unknown' end;
end;
$$;

-- Every few minutes: orders to ask Paystack about (2 minutes old or more, asked at most every 2 minutes for an hour and
-- then every hour for a day, because a slow bank transfer can come late).
create function public.claim_store_orders(p_limit integer default 10) returns table (reference text) language plpgsql security definer set search_path = ''
as $$
begin
  return query
  with due as (
    select o.id from public.store_orders o
     where o.paid_at is null and (o.status = 'pending' or (o.status = 'cancelled' and o.placed_at > private.rules_now() - interval '1 day'))
       and o.placed_at < private.rules_now() - interval '2 minutes'
       and coalesce(o.checked_at, '-infinity') < private.rules_now() - case when o.placed_at > private.rules_now() - interval '1 hour' then interval '2 minutes' else interval '1 hour' end
     order by o.checked_at nulls first, o.placed_at limit greatest(1, least(coalesce(p_limit, 10), 20)) for update skip locked
  )
  update public.store_orders o set checked_at = private.rules_now() from due where o.id = due.id returning o.reference;
end;
$$;

-- After that check: let go of what nobody paid for, and forget who they were a week later.
create function public.tidy_store_orders() returns integer language plpgsql security definer set search_path = ''
as $$
declare r record; n integer := 0;
begin
  for r in select id from public.store_orders where status = 'pending' and hold_until <= private.rules_now() and checked_at is not null and checked_at > hold_until order by id for update skip locked loop
    update public.store_orders set status = 'cancelled', note = 'Nobody paid for this within 45 minutes.' where id = r.id;
    perform private.store_give_back(r.id);
    n := n + 1;
  end loop;
  update public.store_orders set buyer = null where status = 'cancelled' and paid_at is null and buyer is not null and placed_at < private.rules_now() - interval '7 days';
  return n;
end;
$$;

-- The nightly check: which of these payments Paystack has that no order shows as paid.
create function public.store_payments_missing(p_references text[]) returns text[] language sql stable security definer set search_path = ''
as $$
  select coalesce(array_agg(r), '{}') from unnest(p_references) r where not exists (select 1 from public.store_orders o where o.reference = r and o.paid_at is not null)
$$;

-- Admins ----------------------------------------------------------------------------------------------------------

create function private.store_admin_only(p_space uuid) returns void language plpgsql stable security definer set search_path = ''
as $$
begin
  if not private.has_role(p_space, '{owner,admin}') or not exists (select 1 from public.spaces where id = p_space and slug = 'wmt') then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
end;
$$;

create function private.store_open_only() returns void language plpgsql stable security definer set search_path = ''
as $$ begin if not private.store_on() then raise exception 'feature_paused' using errcode = 'P0001'; end if; end; $$;

-- Who bought is for approvers on platform_staff (MT-03) and nobody else: buyer is null for other admins.
create function public.store_admin(p_space uuid) returns jsonb language plpgsql stable security definer set search_path = ''
as $$
declare v_buyers boolean := private.is_platform_staff('{approver}');
begin
  perform private.store_admin_only(p_space);
  return jsonb_build_object('open', private.store_on(), 'buyers', v_buyers,
    'products', coalesce((select jsonb_agg(private.store_product_json(p) || jsonb_build_object('shown', p.shown, 'cost_kobo', p.cost_kobo) order by p.created_at, p.id) from public.store_products p where p.space_id = p_space), '[]'),
    'delivery', coalesce((select jsonb_agg(to_jsonb(d) - 'space_id' order by d.position, d.id) from public.store_delivery d where d.space_id = p_space), '[]'),
    'orders', coalesce((select jsonb_agg(private.store_order_json(o) || jsonb_build_object('id', o.id, 'buyer', case when v_buyers then o.buyer end, 'note', o.note) order by o.placed_at desc)
                from (select * from public.store_orders where space_id = p_space order by (status in ('paid', 'packed', 'sent')) desc, placed_at desc limit 300) o), '[]'),
    'contributed', (select jsonb_build_object('total_kobo', coalesce(sum(contribution_kobo), 0), 'undecided', count(*) filter (where contribution_kobo is null),
        'quarters', coalesce((select jsonb_agg(jsonb_build_object('quarter', to_char(q.q, 'FMMon') || ' to ' || to_char(q.q + interval '2 months', 'FMMon YYYY'), 'sales_kobo', q.sales, 'contributed_kobo', q.given) order by q.q desc)
          from (select date_trunc('quarter', paid_at at time zone 'Africa/Lagos') q, sum(items_kobo) sales, coalesce(sum(contribution_kobo), 0) given
                  from public.store_orders where space_id = p_space and paid_at is not null and status <> 'refunded' group by 1) q), '[]'))
      from public.store_orders where space_id = p_space and paid_at is not null and status <> 'refunded'));
end;
$$;

-- p_product is the screen's AdminProduct. A variant it leaves out comes off sale; one with an unknown id is new. `was` on
-- a variant is the stock the admin saw: if someone has bought one since, nothing is saved, so stock can't be made up.
create function public.save_store_product(p_space uuid, p_id uuid, p_product jsonb) returns uuid language plpgsql security definer set search_path = ''
as $$
declare v_id uuid := p_id; v jsonb; v_kept uuid[] := '{}'; v_row uuid; v_at integer := 0; v_bundle boolean := p_product ->> 'type' = 'bundle'; v_before jsonb;
begin
  perform private.store_admin_only(p_space);
  perform private.store_open_only();
  if v_id is null then
    insert into public.store_products (space_id, slug, name, type, price_kobo) values (p_space, p_product ->> 'slug', p_product ->> 'name', p_product ->> 'type', (p_product ->> 'price_kobo')::bigint) returning id into v_id;
  else
    select to_jsonb(p) into v_before from public.store_products p where p.id = v_id and p.space_id = p_space for update;
    if not found then raise exception 'not_found' using errcode = 'P0001'; end if;
    if v_before ->> 'type' <> p_product ->> 'type' then raise exception 'type_fixed' using errcode = 'P0001'; end if;
  end if;
  update public.store_products set slug = p_product ->> 'slug', name = btrim(p_product ->> 'name'), collection = nullif(btrim(p_product ->> 'collection'), ''),
      description = coalesce(p_product ->> 'description', ''), price_kobo = (p_product ->> 'price_kobo')::bigint,
      cost_kobo = case when p_product ? 'cost_kobo' then (p_product ->> 'cost_kobo')::bigint else cost_kobo end,
      drop_at = (p_product ->> 'drop_at')::timestamptz, limited = coalesce((p_product ->> 'limited')::boolean, false),
      contribution_basis = coalesce(p_product #>> '{contribution,basis}', 'revenue'), contribution_value = (p_product #>> '{contribution,value}')::bigint,
      shown = coalesce((p_product ->> 'shown')::boolean, false)
   where id = v_id;

  if v_bundle then
    delete from public.store_bundle_items where bundle_id = v_id;
    for v in select * from jsonb_array_elements(coalesce(p_product -> 'bundle_of', '[]')) loop
      v_at := v_at + 1;
      if not exists (select 1 from public.store_products where id = (v ->> 'product_id')::uuid and space_id = p_space and type <> 'bundle') then raise exception 'bad_bundle' using errcode = 'P0001'; end if;
      insert into public.store_bundle_items (bundle_id, product_id, quantity, position) values (v_id, (v ->> 'product_id')::uuid, (v ->> 'quantity')::smallint, v_at);
    end loop;
  else
    perform 1 from public.store_variants where product_id = v_id order by id for update;
    for v in select * from jsonb_array_elements(coalesce(p_product -> 'variants', '[]')) loop
      v_at := v_at + 1;
      v_row := null;
      if v ->> 'id' ~ '^[0-9a-f-]{36}$' then
        if v ? 'was' and exists (select 1 from public.store_variants where id = (v ->> 'id')::uuid and product_id = v_id and stock <> (v ->> 'was')::integer) then
          raise exception 'stock_changed' using errcode = 'P0001';
        end if;
        update public.store_variants set colour = btrim(v ->> 'colour'), hex = v ->> 'hex', size = nullif(btrim(v ->> 'size'), ''), stock = (v ->> 'stock')::integer, sold = true, position = v_at
         where id = (v ->> 'id')::uuid and product_id = v_id returning id into v_row;
      end if;
      if v_row is null then
        insert into public.store_variants (product_id, colour, hex, size, stock, position)
        values (v_id, btrim(v ->> 'colour'), v ->> 'hex', nullif(btrim(v ->> 'size'), ''), (v ->> 'stock')::integer, v_at) returning id into v_row;
      end if;
      v_kept := v_kept || v_row;
    end loop;
    update public.store_variants set sold = false where product_id = v_id and not id = any (v_kept);
  end if;
  insert into public.audit_log (space_id, actor_id, action, target_table, target_id, details)
  values (p_space, private.current_user_id(), 'store_product.saved', 'store_products', v_id, jsonb_build_object('before', v_before, 'after', (select to_jsonb(p) from public.store_products p where p.id = v_id)));
  return v_id;
end;
$$;

create function public.save_store_delivery(p_space uuid, p_id uuid, p_name text, p_price_kobo bigint, p_needs_address boolean, p_shown boolean) returns uuid language plpgsql security definer set search_path = ''
as $$
declare v_id uuid := p_id;
begin
  perform private.store_admin_only(p_space);
  perform private.store_open_only();
  if v_id is null then
    insert into public.store_delivery (space_id, name, price_kobo, needs_address, shown) values (p_space, btrim(p_name), p_price_kobo, p_needs_address, p_shown) returning id into v_id;
  else
    update public.store_delivery set name = btrim(p_name), price_kobo = p_price_kobo, needs_address = p_needs_address, shown = p_shown where id = v_id and space_id = p_space;
    if not found then raise exception 'not_found' using errcode = 'P0001'; end if;
  end if;
  insert into public.audit_log (space_id, actor_id, action, target_table, target_id, details)
  values (p_space, private.current_user_id(), 'store_delivery.saved', 'store_delivery', v_id, jsonb_build_object('name', p_name, 'price_kobo', p_price_kobo, 'shown', p_shown));
  return v_id;
end;
$$;

-- Only forward, one step at a time. Paid, refunded and cancelled are never set by hand: they follow the money.
create function public.move_store_order(p_order uuid, p_status text, p_note text) returns void language plpgsql security definer set search_path = ''
as $$
declare v_order public.store_orders;
begin
  select * into v_order from public.store_orders where id = p_order for update;
  if not found then raise exception 'not_allowed' using errcode = '42501'; end if;
  perform private.store_admin_only(v_order.space_id);
  if v_order.status = p_status then return; end if;                          -- a second tap
  if (v_order.status, p_status) not in (('paid', 'packed'), ('packed', 'sent'), ('sent', 'delivered')) then raise exception 'wrong_step' using errcode = 'P0001'; end if;
  update public.store_orders set status = p_status, note = coalesce(nullif(btrim(p_note), ''), note) where id = p_order;
  -- Never the buyer's details in the log.
  insert into public.audit_log (space_id, actor_id, action, target_table, target_id, details)
  values (v_order.space_id, private.current_user_id(), 'store_order.' || p_status, 'store_orders', p_order, jsonb_build_object('before', v_order.status, 'after', p_status));
end;
$$;

revoke execute on function private.store_on(), private.store_product_json(public.store_products), private.store_order_json(public.store_orders), private.store_share(public.store_products, integer),
  private.store_give_back(uuid), private.store_admin_only(uuid), private.store_open_only() from public, anon, authenticated;
revoke execute on function public.store_catalogue(), public.store_order(text) from public;
grant execute on function public.store_catalogue(), public.store_order(text) to anon, authenticated;
revoke execute on function public.store_admin(uuid), public.save_store_product(uuid, uuid, jsonb), public.save_store_delivery(uuid, uuid, text, bigint, boolean, boolean), public.move_store_order(uuid, text, text) from public, anon;
grant execute on function public.store_admin(uuid), public.save_store_product(uuid, uuid, jsonb), public.save_store_delivery(uuid, uuid, text, bigint, boolean, boolean), public.move_store_order(uuid, text, text) to authenticated;
revoke execute on function public.begin_store_order(jsonb, uuid, jsonb, text), public.drop_store_order(text), public.apply_store_payment(text, jsonb), public.apply_store_reversal(text, text),
  public.note_store_dispute(text, text), public.claim_store_orders(integer), public.tidy_store_orders(), public.store_payments_missing(text[]) from public, anon, authenticated;
grant execute on function public.begin_store_order(jsonb, uuid, jsonb, text), public.drop_store_order(text), public.apply_store_payment(text, jsonb), public.apply_store_reversal(text, text),
  public.note_store_dispute(text, text), public.claim_store_orders(integer), public.tidy_store_orders(), public.store_payments_missing(text[]) to service_role;
