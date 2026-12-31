-- G-05b: the store's orders, stock and money. Made-up products and prices. Rolls back.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;
select plan(78);
-- The switch may be on in a restored copy. Only there is "made switched off" skipped: a fresh database has no people, and still checks it.
select set_config('wmt.live_on', (exists (select 1 from public.profiles) and enabled)::text, true) from public.platform_flags where key = 'merch_store';
set local wmt.test_now = '2027-03-01T09:00:00Z';

insert into auth.users (id, email) values ('d0500000-0000-4000-8000-000000000001', 'g05b-owner@example.test'), ('d0500000-0000-4000-8000-000000000002', 'g05b-member@example.test'), ('d0500000-0000-4000-8000-000000000003', 'g05b-other@example.test');
insert into public.profiles (id, first_name) values ('d0500000-0000-4000-8000-000000000001', 'Owner'), ('d0500000-0000-4000-8000-000000000002', 'Member'), ('d0500000-0000-4000-8000-000000000003', 'Other')
  on conflict (id) do update set first_name = excluded.first_name;
insert into public.spaces (id, slug, name) values ('d0500000-0000-4000-8000-0000000000aa', 'g05b-other-space', 'Another Space');
create temp table ids as select (select id from public.spaces where slug = 'wmt') as wmt; grant select on ids to authenticated, anon;
insert into public.memberships (space_id, user_id, role, status) values
  ((select wmt from ids), 'd0500000-0000-4000-8000-000000000001', 'admin', 'active'), ((select wmt from ids), 'd0500000-0000-4000-8000-000000000002', 'member', 'active'),
  ('d0500000-0000-4000-8000-0000000000aa', 'd0500000-0000-4000-8000-000000000003', 'owner', 'active');
create function pg_temp.sign_in(n text, aal text default 'aal2') returns void language plpgsql as $$ begin
  perform set_config('request.jwt.claims', json_build_object('sub', 'd0500000-0000-4000-8000-00000000000' || n, 'role', 'authenticated', 'aal', aal)::text, true); set local role authenticated; end $$;
create temp table k (name text primary key, id uuid); grant all on k to authenticated;
create function pg_temp.id(n text) returns uuid language sql as $$ select id from k where name = n $$;
create function pg_temp.left_of(n text) returns integer language sql security definer as $$ select stock from public.store_variants where id = (select id from k where name = n) $$;
create function pg_temp.buyer(e text default 'buyer@example.test') returns jsonb language sql as $$ select jsonb_build_object('name', 'Sample Buyer', 'email', e, 'phone', '0800 000 0000', 'address', '5 Sample Street, Ikeja') $$;
create function pg_temp.bag(p text, v text, q integer) returns jsonb language sql as $$ select jsonb_build_array(jsonb_build_object('product_id', pg_temp.id(p), 'variant_ids', jsonb_build_array(pg_temp.id(v)), 'quantity', q)) $$;

select case when current_setting('wmt.live_on') = 'true' then skip('g05b_store: merch_store has been switched on since it was made', 1) else
  is((select enabled from public.platform_flags where key = 'merch_store'), false, 'G-05b: it starts closed') end;
update public.platform_flags set enabled = false where key = 'merch_store';
select ok(exists (select 1 from public.platform_flags where key = 'move_me'), 'G-05b: the other switches are still there');
select is((select count(*)::int from public.store_products) + (select count(*)::int from public.store_delivery), 0, 'G-05b: no product, price or delivery option comes with it');

-- Who can change the store
select pg_temp.sign_in('2');
select throws_ok($$ select public.store_admin((select wmt from ids)) $$, '42501', null, 'G-05b: a member can''t open the admin page');
select throws_ok($$ select * from public.store_orders $$, '42501', null, 'G-05b: nor read orders');
select throws_ok($$ select * from public.store_products $$, '42501', null, 'G-05b: nor the tables behind it');
reset role; select pg_temp.sign_in('1', 'aal1');
select throws_ok($$ select public.store_admin((select wmt from ids)) $$, '42501', null, 'G-05b: an admin needs the second sign-in step');
reset role; select pg_temp.sign_in('3');
select throws_ok($$ select public.store_admin((select wmt from ids)) $$, '42501', null, 'G-05b: the owner of another Space can''t');
select throws_ok($$ select public.store_admin('d0500000-0000-4000-8000-0000000000aa') $$, '42501', null, 'G-05b: nor open one of their own');
reset role; select pg_temp.sign_in('1');
select throws_ok($$ select public.save_store_product((select wmt from ids), null, '{"slug":"early","name":"Early","type":"tote","price_kobo":800000}') $$, 'P0001', 'feature_paused', 'G-05b: off, not even an admin can save a product');
select throws_ok($$ select public.save_store_delivery((select wmt from ids), null, 'Early', 0, false, true) $$, 'P0001', 'feature_paused', 'G-05b: nor a delivery option');
reset role; update public.platform_flags set enabled = true where key = 'merch_store'; select pg_temp.sign_in('1');
insert into k select 'tote', public.save_store_product((select wmt from ids), null, '{"slug":"sample-tote","name":"Sample tote","type":"tote","price_kobo":800000,"shown":true,"contribution":{"basis":"revenue","value":10},"variants":[{"id":"new-1","colour":"Ivory","hex":"#efe6d3","size":null,"stock":3},{"id":"new-2","colour":"Green","hex":"#1f5a4c","size":null,"stock":20}]}');
insert into k select 'tee', public.save_store_product((select wmt from ids), null, '{"slug":"sample-tee","name":"Sample tee","type":"tee","price_kobo":1500000,"shown":true,"contribution":{"basis":"revenue","value":null},"variants":[{"id":"new-1","colour":"Charcoal","hex":"#3d4146","size":"M","stock":5}]}');
insert into k select 'later', public.save_store_product((select wmt from ids), null, '{"slug":"sample-later","name":"Sample later","type":"tumbler","price_kobo":1800000,"shown":true,"drop_at":"2027-04-01T00:00:00Z","variants":[{"id":"new-1","colour":"Ivory","hex":"#efe6d3","size":null,"stock":5}]}');
insert into k select 'hidden', public.save_store_product((select wmt from ids), null, '{"slug":"sample-hidden","name":"Sample hidden","type":"bottle","price_kobo":1400000,"cost_kobo":900000,"shown":false,"contribution":{"basis":"profit","value":50},"variants":[{"id":"new-1","colour":"Ivory","hex":"#efe6d3","size":null,"stock":5}]}');
insert into k select 'pickup', public.save_store_delivery((select wmt from ids), null, 'Pick up from WMT', 0, false, true);
insert into k select 'lagos', public.save_store_delivery((select wmt from ids), null, 'Delivery in Lagos', 300000, true, true);
insert into k select p || '-' || lower(v ->> 'colour'), (v ->> 'id')::uuid from (select x ->> 'slug' as slug, x -> 'variants' as vs from jsonb_array_elements(public.store_admin((select wmt from ids)) -> 'products') x) a, lateral jsonb_array_elements(vs) v, lateral (select replace(slug, 'sample-', '') as p) s;
insert into k select 'set', public.save_store_product((select wmt from ids), null, jsonb_build_object('slug', 'sample-set', 'name', 'Sample set', 'type', 'bundle', 'price_kobo', 2000000, 'shown', true, 'contribution', '{"basis":"fixed","value":100000}'::jsonb,
  'bundle_of', jsonb_build_array(jsonb_build_object('product_id', pg_temp.id('tote'), 'quantity', 1), jsonb_build_object('product_id', pg_temp.id('tee'), 'quantity', 1))));
select is(jsonb_array_length(public.store_admin((select wmt from ids)) -> 'products'), 5, 'G-05b: an admin sees every product, hidden ones too');
select throws_ok($$ select public.save_store_product((select wmt from ids), null, '{"slug":"free","name":"Free","type":"tote","price_kobo":0}') $$, '23514', null, 'G-05b: a price of nothing is refused');
select throws_ok($$ select public.save_store_product((select wmt from ids), null, '{"slug":"share","name":"Share","type":"tote","price_kobo":800000,"contribution":{"basis":"revenue","value":101}}') $$, '23514', null, 'G-05b: so is giving away more than all of it');
reset role;

-- Closed, then open
update public.platform_flags set enabled = false where key = 'merch_store';
select is(public.store_catalogue(), '{"open": false, "products": [], "delivery": []}'::jsonb, 'G-05b: closed: nobody sees a product');
select throws_ok($$ select public.begin_store_order(pg_temp.bag('tote', 'tote-ivory', 1), pg_temp.id('pickup'), pg_temp.buyer(), 'v1') $$, 'P0001', 'feature_paused', 'G-05b: closed: nobody can buy');
update public.platform_flags set enabled = true where key = 'merch_store';
set local role anon;
select is(jsonb_array_length(public.store_catalogue() -> 'products'), 4, 'G-05b: open: anyone sees what''s on sale, without the hidden one');
select ok(public.store_catalogue()::text not like '%cost_kobo%', 'G-05b: never what it costs WMT');
select throws_ok($$ select public.begin_store_order('[]', null, '{}', 'x') $$, '42501', null, 'G-05b: a visitor can''t open an order directly, only through the Worker');
select throws_ok($$ select public.apply_store_payment('x', '{}') $$, '42501', null, 'G-05b: nor say one is paid');
reset role;

-- An order
create temp table a as select public.begin_store_order(pg_temp.bag('tote', 'tote-ivory', 2) || jsonb_build_object('product_id', pg_temp.id('set'), 'variant_ids', jsonb_build_array(pg_temp.id('tote-ivory'), pg_temp.id('tee-charcoal')), 'quantity', 1), pg_temp.id('lagos'), pg_temp.buyer(), 'v1') as r;
grant select on a to anon, authenticated;
select is((select (r ->> 'amount_kobo')::bigint from a), 3900000::bigint, 'G-05b: the total is ours: two totes, the set and delivery');
select is(pg_temp.left_of('tote-ivory') || ' ' || pg_temp.left_of('tee-charcoal'), '0 4', 'G-05b: the stock is taken, also what''s inside the set');
select is((select contribution_kobo from public.store_orders where code = (select r ->> 'order_code' from a)), 260000::bigint, 'G-05b: the share: 10% of the totes and ₦1,000 for the set, none on delivery');
select matches((select r ->> 'order_code' from a), '^[0-9a-f]{32}$', 'G-05b: the receipt''s link can''t be guessed');
set local role anon;
select is(public.store_order((select r ->> 'order_code' from a)) ->> 'status', 'pending', 'G-05b: the buyer can see the receipt without an account');
select ok(public.store_order((select r ->> 'order_code' from a))::text !~ '(Sample Buyer|buyer@|0800 000|Sample Street)', 'G-05b: it never says who they are or where they live');
select is(public.store_order((select r ->> 'order_code' from a)) #>> '{items,1,detail}', 'Sample tote: Ivory · Sample tee: Charcoal, M', 'G-05b: it says what was picked');
select is(public.store_order('nope'), null, 'G-05b: an unknown code shows nothing');
reset role;
select throws_ok($$ select public.begin_store_order(pg_temp.bag('tote', 'tote-ivory', 1), pg_temp.id('pickup'), pg_temp.buyer(), 'v2') $$, 'P0001', 'sold_out', 'G-05b: the last one can''t be sold twice');
select is(pg_temp.left_of('tote-ivory'), 0, 'G-05b: and stock never goes below nothing');
select throws_ok($$ select public.begin_store_order(pg_temp.bag('tee', 'tee-charcoal', 3) || pg_temp.bag('tee', 'tee-charcoal', 3), pg_temp.id('pickup'), pg_temp.buyer(), 'v2') $$, 'P0001', 'sold_out', 'G-05b: two lines of the same thing are counted together');
select throws_ok($$ select public.begin_store_order(pg_temp.bag('later', 'later-ivory', 1), pg_temp.id('pickup'), pg_temp.buyer(), 'v2') $$, 'P0001', 'not_dropped', 'G-05b: nothing before its release');
select throws_ok($$ select public.begin_store_order(pg_temp.bag('hidden', 'hidden-ivory', 1), pg_temp.id('pickup'), pg_temp.buyer(), 'v2') $$, 'P0001', 'bad_bag', 'G-05b: nor a hidden product');
select throws_ok($$ select public.begin_store_order(pg_temp.bag('tote', 'tee-charcoal', 1), pg_temp.id('pickup'), pg_temp.buyer(), 'v2') $$, 'P0001', 'bad_bag', 'G-05b: nor a tee at the price of a tote');
select throws_ok($$ select public.begin_store_order(pg_temp.bag('tote', 'tote-green', -1), pg_temp.id('pickup'), pg_temp.buyer(), 'v2') $$, 'P0001', 'bad_bag', 'G-05b: nor a number below one');
select throws_ok($$ select public.begin_store_order('[{"product_id":"x","variant_ids":["y"],"quantity":"many"}]', pg_temp.id('pickup'), pg_temp.buyer(), 'v2') $$, 'P0001', 'bad_bag', 'G-05b: nor nonsense');
select throws_ok($$ select public.begin_store_order(pg_temp.bag('tote', 'tote-green', 1), pg_temp.id('lagos'), pg_temp.buyer() || '{"address":""}', 'v2') $$, 'P0001', 'bad_buyer', 'G-05b: delivery needs an address');
create temp table b as select public.begin_store_order(pg_temp.bag('tee', 'tee-charcoal', 1), pg_temp.id('pickup'), pg_temp.buyer(), 'v2') as r;
select is((select buyer ->> 'address' from public.store_orders where code = (select r ->> 'order_code' from b)), '', 'G-05b: an address isn''t kept when it isn''t needed');
select is((select contribution_kobo from public.store_orders where code = (select r ->> 'order_code' from b)), null, 'G-05b: an undecided share is left undecided, not counted as nothing');

-- Paying
create function pg_temp.paid(r text, amount bigint, over jsonb default '{}') returns text language sql as $$ select public.apply_store_payment(r, jsonb_build_object('status', 'success', 'reference', r, 'currency', 'NGN', 'amount', amount, 'id', 42, 'paid_at', private.rules_now()) || over) $$;
select is((select pg_temp.paid(r ->> 'reference', 100) from a), 'mismatch', 'G-05b: the wrong amount isn''t a payment');
select is((select pg_temp.paid(r ->> 'reference', 3900000, '{"currency":"USD"}') from a), 'mismatch', 'G-05b: nor the wrong currency');
select is((select pg_temp.paid(r ->> 'reference', 3900000, '{"status":"failed"}') from a), 'not_paid', 'G-05b: nor one that failed');
select is((select status from public.store_orders where code = (select r ->> 'order_code' from a)), 'pending', 'G-05b: none of those moved it');
select is((select pg_temp.paid(r ->> 'reference', 3900000) from a), 'applied', 'G-05b: the right one does');
select is((select pg_temp.paid(r ->> 'reference', 3900000) from a), 'already', 'G-05b: once');
select is(pg_temp.left_of('tote-ivory'), 0, 'G-05b: and takes no more stock');
select is((select count(*)::int from public.coin_ledger where created_at >= now()) + (select count(*)::int from public.xp_ledger where created_at >= now()), 0, 'G-05b: buying gives no coins or XP');
select is(public.store_payments_missing((select array[r ->> 'reference', 'wmtstore_none'] from a)), array['wmtstore_none'], 'G-05b: the nightly check names a payment with no order');
select is(public.apply_store_payment('wmtstore_none', '{}'), 'unknown', 'G-05b: a payment for no order is named as that');

-- Unpaid
set local wmt.test_now = '2027-03-01T09:30:00Z';
select is((select array_agg(reference) from public.claim_store_orders(10)), (select array[r ->> 'reference'] from b), 'G-05b: the Worker asks about the unpaid one only');
select is((select count(*)::int from public.claim_store_orders(10)), 0, 'G-05b: not twice in the same 2 minutes');
select is(public.tidy_store_orders(), 0, 'G-05b: 30 minutes in, its stock is still held');
set local wmt.test_now = '2027-03-01T09:50:00Z';
select is(public.tidy_store_orders(), 0, 'G-05b: past 45 minutes it isn''t let go until Paystack has been asked once more');
select is((select count(*)::int from public.claim_store_orders(10)), 1, 'G-05b: which it is');
set local wmt.test_now = '2027-03-01T09:50:01Z';
select is(public.tidy_store_orders(), 1, 'G-05b: then it is let go');
select is(pg_temp.left_of('tee-charcoal'), 4, 'G-05b: and the stock is back');
select is(public.tidy_store_orders(), 0, 'G-05b: once');
select is((select pg_temp.paid(r ->> 'reference', 1500000) from b), 'applied', 'G-05b: a bank transfer that lands late still counts');
select is(pg_temp.left_of('tee-charcoal'), 3, 'G-05b: and takes its stock again');
create temp table c as select public.begin_store_order(pg_temp.bag('tee', 'tee-charcoal', 3), pg_temp.id('pickup'), pg_temp.buyer(), 'v3') as r;
select public.drop_store_order((select r ->> 'reference' from c));
select is(pg_temp.left_of('tee-charcoal'), 3, 'G-05b: if Paystack won''t start, the stock goes back at once');
create temp table d as select public.begin_store_order(pg_temp.bag('tee', 'tee-charcoal', 2), pg_temp.id('pickup'), pg_temp.buyer(), 'v3') as r;
select is((select pg_temp.paid(r ->> 'reference', 4500000) from c), 'paid_sold_out', 'G-05b: paid late for what has sold since: recorded, and said');
select ok((select note like 'Paid after%' and status = 'paid' from public.store_orders where code = (select r ->> 'order_code' from c)), 'G-05b: with a note for the admin');
select is(pg_temp.left_of('tee-charcoal'), 1, 'G-05b: without taking stock that isn''t there');

-- Sending and refunding
select pg_temp.sign_in('1');
create function pg_temp.order_id(c text) returns uuid language sql as $$ select (o ->> 'id')::uuid from jsonb_array_elements(public.store_admin((select wmt from ids)) -> 'orders') o where o ->> 'code' = c $$;
select ok(public.store_admin((select wmt from ids))::text !~ '(Sample Buyer|buyer@|0800 000|Sample Street)', 'G-05b: a WMT admin who isn''t on the staff list sees no buyer''s details');
select is(public.store_admin((select wmt from ids)) ->> 'buyers', 'false', 'G-05b: and the page is told so');
reset role; insert into public.platform_staff (user_id, role) values ('d0500000-0000-4000-8000-000000000001', 'preparer'); select pg_temp.sign_in('1');
select ok(public.store_admin((select wmt from ids))::text !~ '(Sample Buyer|buyer@|0800 000|Sample Street)', 'G-05b: nor does someone who only prepares payouts');
reset role; insert into public.platform_staff (user_id, role) values ('d0500000-0000-4000-8000-000000000001', 'approver'); select pg_temp.sign_in('1');
select ok(public.store_admin((select wmt from ids))::text like '%5 Sample Street%', 'G-05b: an approver sees where to send it');
reset role; delete from public.platform_staff where user_id = 'd0500000-0000-4000-8000-000000000001'; select pg_temp.sign_in('1');
select throws_ok($$ select public.move_store_order(pg_temp.order_id((select r ->> 'order_code' from a)), 'delivered', null) $$, 'P0001', 'wrong_step', 'G-05b: one step at a time');
select throws_ok($$ select public.move_store_order(pg_temp.order_id((select r ->> 'order_code' from a)), 'refunded', null) $$, 'P0001', 'wrong_step', 'G-05b: refunded is never set by hand');
select lives_ok($$ select public.move_store_order(pg_temp.order_id((select r ->> 'order_code' from a)), 'packed', null) $$, 'G-05b: packed');
select is((public.store_admin((select wmt from ids)) #>> '{contributed,total_kobo}')::bigint, 260000::bigint, 'G-05b: the running total is what paid orders gave');
select is((public.store_admin((select wmt from ids)) #>> '{contributed,undecided}')::int, 2, 'G-05b: with the undecided ones counted apart');
select throws_ok($$ select public.save_store_product((select wmt from ids), pg_temp.id('tee'), jsonb_build_object('slug', 'sample-tee', 'name', 'Sample tee', 'type', 'tee', 'price_kobo', 1500000, 'variants', jsonb_build_array(jsonb_build_object('id', pg_temp.id('tee-charcoal'), 'colour', 'Charcoal', 'hex', '#3d4146', 'size', 'M', 'stock', 5, 'was', 5)))) $$, 'P0001', 'stock_changed', 'G-05b: saving over a sale made meanwhile is refused');
reset role;
select ok(not exists (select 1 from public.audit_log where details::text ~ '(Sample Buyer|buyer@|Sample Street)'), 'G-05b: the log never holds a buyer''s details');
select is((select public.apply_store_reversal(r ->> 'reference', 'refund') from a), 'applied', 'G-05b: refunded');
select is(pg_temp.left_of('tote-ivory'), 3, 'G-05b: it hadn''t been sent, so it''s back on the shelf');
set local wmt.test_now = '2027-03-09T10:00:00Z';
create temp table e as select public.begin_store_order(pg_temp.bag('tote', 'tote-green', 1), pg_temp.id('pickup'), pg_temp.buyer('never@example.test'), 'v4') as r; select public.drop_store_order((select r ->> 'reference' from e));
set local wmt.test_now = '2027-03-17T10:00:00Z'; select public.tidy_store_orders();
select is((select buyer from public.store_orders where code = (select r ->> 'order_code' from e)), null, 'G-05b: a week on, we don''t keep who didn''t buy');
select is((select count(*)::int from public.store_orders where buyer is null), 1, 'G-05b: and nobody else''s details go');
select * from finish();
rollback;
