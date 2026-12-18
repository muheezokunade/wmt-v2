-- D-21b (Muheez's decisions on the re-audit, #27, 17 Dec). Done when:
--   using I slept off voids nothing on its own; while the day is open its items don't block ticking;
--   the day's items are voided only when the reopened day ends at or above 80% (the Space's standard; AUD2-12,
--   Muheez 18 Dec: "80% clears", where D-21b had "above"); below it they stay open and owed, and the voucher is
--   still spent for the month;
--   when the day counts, an earlier bail-out comes back as a refund row;
--   if ticking takes the day above 80% and back down, what was voided is owed again (review, Claude 4).
--   the day the voucher is used on counts on its own: what the reopened day still owes can't make it
--   missed, and blocks again from the next day (Muheez, 17 Dec: "Today counts").
-- Space S (WMT rules: 80% standard, notes and a donation, I slept off on). No buddies, so each
-- member owes a voice note and a donation for a missed day. Every member is in Lagos.
--   u1: 5 actions (4 of 5 = 80%). u2: 11 actions (9 of 11 = 81%). u3: ticks nothing after the voucher.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;

select plan(28);

insert into auth.users (id, email) values
  ('d21b0000-0000-4000-8000-0000000000e1', 'd21b-u1@example.test'),
  ('d21b0000-0000-4000-8000-0000000000e2', 'd21b-u2@example.test'),
  ('d21b0000-0000-4000-8000-0000000000e3', 'd21b-u3@example.test');
insert into public.spaces (id, slug, name) values ('d21b0000-0000-4000-8000-0000000000a1', 'd21b', 'Above 80');
insert into public.space_settings (space_id, miss_pledge_kobo, slept_off, daily_standard_pct)
values ('d21b0000-0000-4000-8000-0000000000a1', 500000, true, 80);
insert into public.memberships (space_id, user_id, role, created_at)
select 'd21b0000-0000-4000-8000-0000000000a1', u::uuid, 'member', '2027-03-01 06:00+00'
  from unnest(array['d21b0000-0000-4000-8000-0000000000e1', 'd21b0000-0000-4000-8000-0000000000e2',
                    'd21b0000-0000-4000-8000-0000000000e3']) u;
insert into public.goals (id, space_id, owner_id, month, pillar, title, target_value, target_unit)
select ('d21b0000-0000-4000-8000-0000000000b' || right(u, 1))::uuid, 'd21b0000-0000-4000-8000-0000000000a1', u::uuid,
       '2027-03-01', 'faith', 'Salah', 150, 'prayers'
  from unnest(array['d21b0000-0000-4000-8000-0000000000e1', 'd21b0000-0000-4000-8000-0000000000e2',
                    'd21b0000-0000-4000-8000-0000000000e3']) u;
-- Task ids: d21b0000-0000-4000-8000-00000000<u><nn>, none of them a MUST.
insert into public.tasks (id, space_id, owner_id, goal_id, title, must, effective_from)
select ('d21b0000-0000-4000-8000-00000000' || lpad(u::text, 2, '0') || lpad(n::text, 2, '0'))::uuid,
       'd21b0000-0000-4000-8000-0000000000a1', ('d21b0000-0000-4000-8000-0000000000e' || u)::uuid,
       ('d21b0000-0000-4000-8000-0000000000b' || u)::uuid, 'Action ' || n, false, '2027-03-10'
  from (values (1, 5), (2, 11), (3, 2)) c (u, total), generate_series(1, c.total) n;
-- Coins to bail out with.
insert into public.coin_ledger (space_id, user_id, amount, reason, key)
select 'd21b0000-0000-4000-8000-0000000000a1', ('d21b0000-0000-4000-8000-0000000000e' || u)::uuid, 100, 'test', 'd21b-test-coins'
  from generate_series(1, 3) u;

create function pg_temp.act_as(p_user int) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', 'd21b0000-0000-4000-8000-0000000000e' || p_user, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
end $$;
create function pg_temp.at(p_ts text) returns void language sql as $$ select set_config('wmt.test_now', p_ts, true) $$;
create function pg_temp.tick(p_user int, p_n int, p_day text) returns jsonb language sql as $$
  select public.set_task_done(('d21b0000-0000-4000-8000-00000000' || lpad(p_user::text, 2, '0') || lpad(p_n::text, 2, '0'))::uuid,
                              p_day::date, true, gen_random_uuid(), null)
$$;
create function pg_temp.untick(p_user int, p_n int, p_day text) returns jsonb language sql as $$
  select public.set_task_done(('d21b0000-0000-4000-8000-00000000' || lpad(p_user::text, 2, '0') || lpad(p_n::text, 2, '0'))::uuid,
                              p_day::date, false, gen_random_uuid(), null)
$$;
create function pg_temp.items(p_user int) returns text language sql as $$
  select string_agg(kind::text || '=' || status::text, ',' order by kind::text) from public.miss_items
   where member_id = ('d21b0000-0000-4000-8000-0000000000e' || p_user)::uuid and day = '2027-03-10'
$$;
create function pg_temp.item(p_user int, p_kind text) returns uuid language sql as $$
  select id from public.miss_items where member_id = ('d21b0000-0000-4000-8000-0000000000e' || p_user)::uuid
     and day = '2027-03-10' and kind = p_kind::public.miss_item_kind
$$;
create function pg_temp.bail_net(p_user int) returns int language sql as $$
  select coalesce(sum(amount), 0)::int from public.coin_ledger
   where user_id = ('d21b0000-0000-4000-8000-0000000000e' || p_user)::uuid and key like 'bail:%'
$$;
create function pg_temp.status(p_user int) returns text language sql as $$
  select status::text || ' ' || pct from public.day_results
   where user_id = ('d21b0000-0000-4000-8000-0000000000e' || p_user)::uuid and day = '2027-03-10'
$$;

-- 10 March: nobody ticks; every day closes as missed and asks for a note and a donation ------------
select pg_temp.at('2027-03-10 22:05+00');
select private.close_member_day('d21b0000-0000-4000-8000-0000000000a1', ('d21b0000-0000-4000-8000-0000000000e' || u)::uuid, '2027-03-10')
  from generate_series(1, 3) u;
select is(pg_temp.items(1), 'donation=open,reflection_note=open', 'D-21b: (setup) u1''s missed day owes a note and a donation');

-- 11 March, 09:30 Lagos: past the note's 9am deadline. u1 and u2 bail out of their donations -------------
select pg_temp.at('2027-03-11 08:30+00');
select pg_temp.act_as(1);
select public.bail_out_miss_item(pg_temp.item(1, 'donation'));
select pg_temp.act_as(2);
select public.bail_out_miss_item(pg_temp.item(2, 'donation'));
reset role;
select is(pg_temp.bail_net(1) || '/' || pg_temp.bail_net(2), '-50/-50', 'D-21b: (setup) each bail-out cost 50 coins');

-- They use I slept off: nothing is voided by the voucher itself ----------------------------------
select pg_temp.act_as(1);
select throws_ok($$ select pg_temp.tick(1, 1, '2027-03-10') $$, 'P0001', 'ticking_blocked',
  'D-21b: (setup) before the voucher, the overdue note blocks ticking');
select public.use_slept_off('d21b0000-0000-4000-8000-0000000000a1', '2027-03-10');
select pg_temp.act_as(2);
select public.use_slept_off('d21b0000-0000-4000-8000-0000000000a1', '2027-03-10');
select pg_temp.act_as(3);
select public.use_slept_off('d21b0000-0000-4000-8000-0000000000a1', '2027-03-10');
reset role;
select is(pg_temp.items(1), 'donation=bailed_out,reflection_note=open', 'D-21b: using the voucher voids nothing on its own (u1)');
select is(pg_temp.items(3), 'donation=open,reflection_note=open', 'D-21b: using the voucher voids nothing on its own (u3)');
select is(pg_temp.bail_net(1), -50, 'D-21b: and gives no coins back on its own');

-- While the day is open, its overdue note doesn't block ticking ----------------------------------
select pg_temp.act_as(1);
select is(pg_temp.tick(1, 1, '2027-03-10') ->> 'done', '1', 'D-21b: while the voucher holds the day open, its items don''t block ticking');
select pg_temp.tick(1, n, '2027-03-10') from generate_series(2, 4) n;
reset role;

-- u1 at exactly 80%: since AUD2-12 (Muheez, 18 Dec: "80% clears") the day clears what it owes -----------
select is(pg_temp.status(1), 'met 80', 'D-21b: u1''s reopened day is 4 of 5, 80%');
select is(pg_temp.items(1), 'donation=void,reflection_note=void', 'D-21b (AUD2-12): at 80% the items are cleared');
select is(pg_temp.bail_net(1), 0, 'D-21b (AUD2-12): at 80% the bail-out is refunded');

-- u2 just above 80%: the items are voided and the bail-out comes back -------------------------------
select pg_temp.act_as(2);
select pg_temp.tick(2, n, '2027-03-10') from generate_series(1, 8) n;
reset role;
select is(pg_temp.items(2), 'donation=bailed_out,reflection_note=open', 'D-21b: at 8 of 11 (72%) u2''s items stay');
select pg_temp.act_as(2);
select pg_temp.tick(2, 9, '2027-03-10');
reset role;
select is(pg_temp.status(2), 'met 81', 'D-21b: u2''s reopened day is 9 of 11, 81%');
select is(pg_temp.items(2), 'donation=void,reflection_note=void', 'D-21b: above 80% the day''s items are voided');
select is(pg_temp.bail_net(2), 0, 'D-21b: and the bail-out comes back (charge and refund net to 0)');
select is((select count(*)::int from public.coin_ledger
            where user_id = 'd21b0000-0000-4000-8000-0000000000e2' and key like 'bail:%:c1' and amount = 50), 1,
  'D-21b: the refund is its own ledger row; the charge stays');

-- u2 unticks 3 (a wrong tap): back to 6 of 11, the day is missed again and what it voided is owed again --
select pg_temp.act_as(2);
select pg_temp.untick(2, n, '2027-03-10') from generate_series(7, 9) n;
reset role;
select is(pg_temp.status(2), 'missed 54', 'D-21b: u2 unticks 3 and her day is missed again, 6 of 11');
select is(pg_temp.items(2), 'donation=open,reflection_note=open',
  'D-21b: and what it voided is owed again (the refunded bail-out is open to pay again)');
select is(pg_temp.bail_net(2), 0, 'D-21b: her refund stands, so the donation is owed in full again');
-- Ticking back above 80% voids them again.
select pg_temp.act_as(2);
select pg_temp.tick(2, n, '2027-03-10') from generate_series(7, 9) n;
reset role;
select is(pg_temp.items(2) || ' / ' || pg_temp.status(2), 'donation=void,reflection_note=void / met 81',
  'D-21b: ticking back to 9 of 11 voids them again');

-- 11 March, the day u1 used the voucher on: she ticks all 5 and her day counts (Muheez, 17 Dec: "Today counts").
-- The window ends at the 11th's own cutoff, 22:00Z. (The 10th is cleared since AUD2-12.)
select pg_temp.at('2027-03-11 21:00+00');
select pg_temp.act_as(1);
select pg_temp.tick(1, n, '2027-03-11') from generate_series(1, 5) n;
reset role;
select pg_temp.at('2027-03-11 22:05+00');
select private.close_member_day('d21b0000-0000-4000-8000-0000000000a1', 'd21b0000-0000-4000-8000-0000000000e1', '2027-03-11');
select is((select status::text || ' ' || pct from public.day_results
            where user_id = 'd21b0000-0000-4000-8000-0000000000e1' and day = '2027-03-11'), 'perfect 100',
  'D-21b: the day u1 used the voucher on counts at 100%');
select is((select count(*)::int from public.miss_items
            where member_id = 'd21b0000-0000-4000-8000-0000000000e1' and day = '2027-03-11'), 0,
  'D-21b: and it asks for no new note or donation');
select is(pg_temp.items(1), 'donation=void,reflection_note=void', 'D-21b (AUD2-12): the 10th, at 80%, owes nothing');

-- After the window: what u3 owes blocks ticking again (u1's 80% day owes nothing); the voucher is spent ----
select pg_temp.at('2027-03-12 08:00+00');
select pg_temp.act_as(1);
select throws_ok($$ select pg_temp.tick(1, 5, '2027-03-10') $$, 'P0001', null, 'D-21b: after the cutoff the reopened day can''t be ticked');
select is(pg_temp.tick(1, 1, '2027-03-12') ->> 'done', '1', 'D-21b (AUD2-12): and u1, whose 80% day was cleared, ticks freely');
select is((public.slept_off_state('d21b0000-0000-4000-8000-0000000000a1') ->> 'available')::boolean, false,
  'D-21b: the voucher is still spent for March');
reset role;
select is(pg_temp.items(3) || ' / ' || pg_temp.status(3), 'donation=open,reflection_note=open / missed 0',
  'D-21b: a voucher with no ticks leaves the day missed and its items open');
select is(pg_temp.items(1) || ' / ' || pg_temp.status(1), 'donation=void,reflection_note=void / met 80',
  'D-21b (AUD2-12): u1''s day stays met at 80% with its items cleared');
select pg_temp.act_as(3);
select throws_ok($$ select pg_temp.tick(3, 1, '2027-03-12') $$, 'P0001', 'ticking_blocked',
  'D-21b: u3''s still-owed note blocks ticking again after the window');
reset role;

select * from finish();
rollback;
