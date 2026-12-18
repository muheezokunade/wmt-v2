-- AUD2-12 (re-audit 18 Dec, new risk 4; Muheez's decision in chat, 18 Dec: "80% clears"). Done when:
--   a day reopened by I slept off that ends at exactly the Space's standard (80% for WMT, 4 of 5) clears what it
--   owes, as 81% already did: its note and donation are voided and a bail-out for it comes back as a refund row;
--   below the standard they stay owed; unticking below the standard makes them owed again, and ticking back to
--   80% clears them again; once cleared, nothing from that day blocks ticking after the window.
-- Space S (WMT rules: 80% standard, notes and a donation, I slept off on). No buddies. Every member is in Lagos.
--   u1: 5 actions, ticks 4 (exactly 80%). u2: 5 actions, ticks 3 (60%).
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;

select plan(12);

insert into auth.users (id, email) values
  ('a2120000-0000-4000-8000-0000000000e1', 'aud2-12-u1@example.test'),
  ('a2120000-0000-4000-8000-0000000000e2', 'aud2-12-u2@example.test');
insert into public.spaces (id, slug, name) values ('a2120000-0000-4000-8000-0000000000a1', 'aud2-12', 'At 80');
insert into public.space_settings (space_id, miss_pledge_kobo, slept_off, daily_standard_pct)
values ('a2120000-0000-4000-8000-0000000000a1', 500000, true, 80);
insert into public.memberships (space_id, user_id, role, created_at)
select 'a2120000-0000-4000-8000-0000000000a1', u::uuid, 'member', '2027-03-01 06:00+00'
  from unnest(array['a2120000-0000-4000-8000-0000000000e1', 'a2120000-0000-4000-8000-0000000000e2']) u;
insert into public.goals (id, space_id, owner_id, month, pillar, title, target_value, target_unit)
select ('a2120000-0000-4000-8000-0000000000b' || right(u, 1))::uuid, 'a2120000-0000-4000-8000-0000000000a1', u::uuid,
       '2027-03-01', 'faith', 'Salah', 150, 'prayers'
  from unnest(array['a2120000-0000-4000-8000-0000000000e1', 'a2120000-0000-4000-8000-0000000000e2']) u;
-- Task ids: a2120000-0000-4000-8000-00000000<u><nn>, none of them a MUST.
insert into public.tasks (id, space_id, owner_id, goal_id, title, must, effective_from)
select ('a2120000-0000-4000-8000-00000000' || lpad(u::text, 2, '0') || lpad(n::text, 2, '0'))::uuid,
       'a2120000-0000-4000-8000-0000000000a1', ('a2120000-0000-4000-8000-0000000000e' || u)::uuid,
       ('a2120000-0000-4000-8000-0000000000b' || u)::uuid, 'Action ' || n, false, '2027-03-10'
  from generate_series(1, 2) u, generate_series(1, 5) n;
insert into public.coin_ledger (space_id, user_id, amount, reason, key)
select 'a2120000-0000-4000-8000-0000000000a1', ('a2120000-0000-4000-8000-0000000000e' || u)::uuid, 100, 'test', 'aud2-12-test-coins'
  from generate_series(1, 2) u;

create function pg_temp.act_as(p_user int) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', 'a2120000-0000-4000-8000-0000000000e' || p_user, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
end $$;
create function pg_temp.at(p_ts text) returns void language sql as $$ select set_config('wmt.test_now', p_ts, true) $$;
create function pg_temp.tick(p_user int, p_n int, p_day text, p_done boolean default true) returns jsonb language sql as $$
  select public.set_task_done(('a2120000-0000-4000-8000-00000000' || lpad(p_user::text, 2, '0') || lpad(p_n::text, 2, '0'))::uuid,
                              p_day::date, p_done, gen_random_uuid(), null)
$$;
create function pg_temp.items(p_user int) returns text language sql as $$
  select string_agg(kind::text || '=' || status::text, ',' order by kind::text) from public.miss_items
   where member_id = ('a2120000-0000-4000-8000-0000000000e' || p_user)::uuid and day = '2027-03-10'
$$;
create function pg_temp.item(p_user int, p_kind text) returns uuid language sql as $$
  select id from public.miss_items where member_id = ('a2120000-0000-4000-8000-0000000000e' || p_user)::uuid
     and day = '2027-03-10' and kind = p_kind::public.miss_item_kind
$$;
create function pg_temp.bail_net(p_user int) returns int language sql as $$
  select coalesce(sum(amount), 0)::int from public.coin_ledger
   where user_id = ('a2120000-0000-4000-8000-0000000000e' || p_user)::uuid and key like 'bail:%'
$$;
create function pg_temp.status(p_user int) returns text language sql as $$
  select status::text || ' ' || pct from public.day_results
   where user_id = ('a2120000-0000-4000-8000-0000000000e' || p_user)::uuid and day = '2027-03-10'
$$;

-- 10 March: nobody ticks, so both days close missed and owe a note and a donation. Next morning u1 bails out
-- of hers, then both use I slept off.
select pg_temp.at('2027-03-10 22:05+00');
select private.close_member_day('a2120000-0000-4000-8000-0000000000a1', ('a2120000-0000-4000-8000-0000000000e' || u)::uuid, '2027-03-10')
  from generate_series(1, 2) u;
select pg_temp.at('2027-03-11 08:30+00');
select pg_temp.act_as(1);
select public.bail_out_miss_item(pg_temp.item(1, 'donation'));
select public.use_slept_off('a2120000-0000-4000-8000-0000000000a1', '2027-03-10');
select pg_temp.act_as(2);
select public.use_slept_off('a2120000-0000-4000-8000-0000000000a1', '2027-03-10');
reset role;
select is(pg_temp.items(1) || ' / ' || pg_temp.bail_net(1), 'donation=bailed_out,reflection_note=open / -50',
  'AUD2-12: (setup) u1 owes a note and has bailed out of her donation for 50 coins');

-- u1 ticks 4 of 5: exactly 80% --------------------------------------------------------------------
select pg_temp.act_as(1);
select pg_temp.tick(1, n, '2027-03-10') from generate_series(1, 4) n;
reset role;
select is(pg_temp.status(1), 'met 80', 'AUD2-12: u1''s reopened day is 4 of 5, exactly 80%');
select is(pg_temp.items(1), 'donation=void,reflection_note=void', 'AUD2-12: at exactly 80% the day''s note and donation are cleared');
select is(pg_temp.bail_net(1), 0, 'AUD2-12: and her bail-out comes back (charge and refund net to 0)');
select is((select count(*)::int from public.coin_ledger
            where user_id = 'a2120000-0000-4000-8000-0000000000e1' and key like 'bail:%:c1' and amount = 50), 1,
  'AUD2-12: the refund is its own ledger row; the charge stays');

-- A wrong tap below 80% makes it owed again; back to 80% clears it again ------------------------------------
select pg_temp.act_as(1);
select pg_temp.tick(1, 4, '2027-03-10', false);
reset role;
select is(pg_temp.status(1) || ' / ' || pg_temp.items(1), 'missed 60 / donation=open,reflection_note=open',
  'AUD2-12: unticking to 3 of 5 (60%) makes the day missed and its items owed again');
select pg_temp.act_as(1);
select pg_temp.tick(1, 4, '2027-03-10');
reset role;
select is(pg_temp.status(1) || ' / ' || pg_temp.items(1), 'met 80 / donation=void,reflection_note=void',
  'AUD2-12: ticking back to 80% clears them again');

-- u2 stops below the standard: everything stays owed ---------------------------------------------
select pg_temp.act_as(2);
select pg_temp.tick(2, n, '2027-03-10') from generate_series(1, 3) n;
reset role;
select is(pg_temp.status(2), 'missed 60', 'AUD2-12: u2''s reopened day is 3 of 5, 60%');
select is(pg_temp.items(2), 'donation=open,reflection_note=open', 'AUD2-12: below 80% her note and donation stay owed');

-- After the window: u1's cleared day blocks nothing; u2's still-owed note does ----------------------
select pg_temp.at('2027-03-12 08:00+00');
select pg_temp.act_as(1);
select is(pg_temp.tick(1, 1, '2027-03-12') ->> 'done', '1', 'AUD2-12: the next day, u1 ticks freely: the cleared day owes nothing');
select pg_temp.act_as(2);
select throws_ok($$ select pg_temp.tick(2, 1, '2027-03-12') $$, 'P0001', 'ticking_blocked',
  'AUD2-12: u2''s still-owed note blocks ticking, as before');
reset role;
select is((select count(*)::int from public.miss_items
            where member_id = 'a2120000-0000-4000-8000-0000000000e1' and day = '2027-03-10' and status <> 'void'), 0,
  'AUD2-12: u1''s day stays cleared, met at 80%');

select * from finish();
rollback;
