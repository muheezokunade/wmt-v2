-- F-18 group 3: pardons, expiry, leave and extensions, from the request to the rows.
-- A misses days; B is her buddy and stands in for her pardons; P1-P4 are the pardon panel; O owns
-- the Space. Proves authorisation, repeats, audit (including that expiry keeps the original
-- decision and its audit row) and reconstruction. Locking needs two real sessions:
-- supabase/tests/f18_coin_paths_local.sh g3. Synthetic data only; rolls back.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;

select plan(35);

insert into auth.users (id, email)
select ('f1833000-0000-4000-8000-0000000000' || s)::uuid, 'f18-g3-' || s || '@example.test'
  from unnest(array['a1', 'b1', 'c1', 'd1', 'd2', 'd3', 'd4', 'e1']) s;
update public.profiles set gender = 'sister', time_zone = 'UTC' where id::text like 'f1833000-%';
insert into public.spaces (id, slug, name) values ('f1833000-0000-4000-8000-000000000001', 'f18-g3', 'F18 group 3, disposable');
insert into public.space_settings (space_id, standin_pardon, miss_reflection_note, miss_buddy_note, blocked_day_is_missed, miss_pledge_kobo,
                                   leave_credits_per_month, leave_credits_max)
values ('f1833000-0000-4000-8000-000000000001', true, true, false, false, 100000, 1, 1)
on conflict (space_id) do update set standin_pardon = true, miss_reflection_note = true, miss_buddy_note = false, blocked_day_is_missed = false,
  miss_pledge_kobo = 100000, leave_credits_per_month = 1, leave_credits_max = 1;
insert into public.memberships (space_id, user_id, created_at, role)
select 'f1833000-0000-4000-8000-000000000001', id, '2030-01-01',
       case when id = 'f1833000-0000-4000-8000-0000000000e1' then 'owner'::public.space_role else 'member'::public.space_role end
  from auth.users where id::text like 'f1833000-%';
insert into public.buddy_families (id, space_id, name) values ('f1833000-0000-4000-8000-000000000002', 'f1833000-0000-4000-8000-000000000001', 'F18 fictional family');
insert into public.buddy_pairs (space_id, family_id, member_a, member_b, kind, started_on) values
  ('f1833000-0000-4000-8000-000000000001', 'f1833000-0000-4000-8000-000000000002',
   'f1833000-0000-4000-8000-0000000000a1', 'f1833000-0000-4000-8000-0000000000b1', 'buddy', '2030-01-01');
insert into public.pardon_reviewers (space_id, user_id)
select 'f1833000-0000-4000-8000-000000000001', id from auth.users where id::text ~ '^f1833000-.*d[1-4]$';
insert into public.goals (id, space_id, owner_id, month, pillar, title, target_value, target_unit) values
  ('f1833000-0000-4000-8000-000000000003', 'f1833000-0000-4000-8000-000000000001', 'f1833000-0000-4000-8000-0000000000a1', '2030-01-01', 'faith', 'F18 goal', 30, 'days');
insert into public.tasks (id, space_id, owner_id, goal_id, title, effective_from) values
  ('f1833000-0000-4000-8000-0000000000c9', 'f1833000-0000-4000-8000-000000000001', 'f1833000-0000-4000-8000-0000000000a1',
   'f1833000-0000-4000-8000-000000000003', 'F18 action', '2030-01-01');
-- B starts with 25 coins; A with 100 (she bails out 10 Jan's voice note before its pardon).
insert into public.coin_ledger (space_id, user_id, amount, reason, key) values
  ('f1833000-0000-4000-8000-000000000001', 'f1833000-0000-4000-8000-0000000000b1', 25, 'F18 seed', 'f18-g3-seed'),
  ('f1833000-0000-4000-8000-000000000001', 'f1833000-0000-4000-8000-0000000000a1', 100, 'F18 seed', 'f18-g3-seed');

create function pg_temp.as_user(p_user text) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', 'f1833000-0000-4000-8000-0000000000' || p_user, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
end $$;
create function pg_temp.coins(p_user text) returns integer language sql as $$
  select coalesce((select coins from public.member_stats where space_id = 'f1833000-0000-4000-8000-000000000001'
                    and user_id = ('f1833000-0000-4000-8000-0000000000' || p_user)::uuid), 0) $$;
create function pg_temp.req(p_day text) returns uuid language sql as $$
  select id from public.pardon_requests where space_id = 'f1833000-0000-4000-8000-000000000001' and day = p_day::date $$;
create function pg_temp.audits(p_target uuid) returns text language sql as $$
  select string_agg(action, ',' order by action) from public.audit_log where target_id = p_target $$;  -- one transaction shares a timestamp
-- Reconstruction: what each pardon request's coins net to, from its status alone; plus balances.
create function pg_temp.reconstruction_errors() returns bigint language sql as $$
  select (select count(*) from public.pardon_requests p
           where p.space_id = 'f1833000-0000-4000-8000-000000000001' and p.requested_by is not null
             and (select coalesce(sum(l.amount), 0) from public.coin_ledger l
                   where l.space_id = p.space_id and l.user_id = p.requested_by and l.key like 'pardon:' || p.id || '%')
                 <> case when p.status = 'granted' then 5 when p.status = 'open' then -10
                         when exists (select 1 from public.audit_log a where a.target_id = p.id and a.action = 'pardon.expired') then 0
                         else -10 end)
       + (select count(*) from public.member_stats m where m.space_id = 'f1833000-0000-4000-8000-000000000001'
           and (m.coins < 0 or m.coins <> (select coalesce(sum(amount), 0) from public.coin_ledger l where l.space_id = m.space_id and l.user_id = m.user_id))) $$;
grant execute on all functions in schema pg_temp to authenticated;

-- A misses 10, 11 and 12 Jan.
select set_config('wmt.test_now', '2030-01-13 08:00+00', true) is null;
select private.close_member_day('f1833000-0000-4000-8000-000000000001', 'f1833000-0000-4000-8000-0000000000a1', d::date)
  from generate_series('2030-01-10'::date, '2030-01-12', '1 day') d;
select pg_temp.as_user('a1');
select public.bail_out_miss_item((select id from public.miss_items where member_id = 'f1833000-0000-4000-8000-0000000000a1'
                                    and day = '2030-01-10' and kind = 'reflection_note'));
reset role;

-- ---- Pardons: authorisation
select pg_temp.as_user('a1');
select throws_ok($$ select public.request_pardon('f1833000-0000-4000-8000-000000000001', 'f1833000-0000-4000-8000-0000000000a1', '2030-01-10') $$,
  'P0001', 'own_pardon', 'F18-G3 auth: A can''t ask for her own pardon');
reset role;
select pg_temp.as_user('c1');
select throws_ok($$ select public.request_pardon('f1833000-0000-4000-8000-000000000001', 'f1833000-0000-4000-8000-0000000000a1', '2030-01-10') $$,
  '42501', 'not_the_buddy', 'F18-G3 auth: only her buddy can stand in (C can''t)');
reset role;
select pg_temp.as_user('b1');
select lives_ok($$ select public.request_pardon('f1833000-0000-4000-8000-000000000001', 'f1833000-0000-4000-8000-0000000000a1', '2030-01-10') $$,
  'F18-G3: B stands in for A''s 10 Jan');
select throws_ok($$ select public.request_pardon('f1833000-0000-4000-8000-000000000001', 'f1833000-0000-4000-8000-0000000000a1', '2030-01-10') $$,
  'P0001', 'already_requested', 'F18-G3 repeats: asking again for the same day is refused');
select throws_ok(format('select public.vote_pardon(%L, true)', pg_temp.req('2030-01-10')), '42501', 'not_on_panel',
  'F18-G3 auth: the requester can''t vote');
reset role;
select is(pg_temp.coins('b1'), 15, 'F18-G3 pardon: standing in costs B 10 coins (25 to 15), once');
select pg_temp.as_user('c1');
select throws_ok(format('select public.vote_pardon(%L, true)', pg_temp.req('2030-01-10')), '42501', 'not_on_panel',
  'F18-G3 auth: a member who isn''t on the panel can''t vote');
reset role;

-- ---- Pardons: a grant. Panel P1-P4; three yes votes out of four decide.
select pg_temp.as_user('d1'); select public.vote_pardon(pg_temp.req('2030-01-10'), true); reset role;
select pg_temp.as_user('d1');
select is(public.vote_pardon(pg_temp.req('2030-01-10'), true), 'open', 'F18-G3 repeats: P1 voting yes again changes nothing (still open)');
reset role;
select pg_temp.as_user('d2'); select public.vote_pardon(pg_temp.req('2030-01-10'), true); reset role;
select pg_temp.as_user('d3');
select is(public.vote_pardon(pg_temp.req('2030-01-10'), true), 'granted', 'F18-G3 pardon: the third yes grants it');
reset role;
select pg_temp.as_user('d4');
select throws_ok(format('select public.vote_pardon(%L, false)', pg_temp.req('2030-01-10')), 'P0001', 'decided',
  'F18-G3 repeats: a vote after the decision is refused');
reset role;
select is(pg_temp.coins('b1'), 30, 'F18-G3 pardon: B gets 15 back (10 refunded + 5 for standing in), once');
select is((select status::text from public.day_results where user_id = 'f1833000-0000-4000-8000-0000000000a1' and day = '2030-01-10'),
  'pardoned', 'F18-G3 pardon: A''s 10 Jan is now pardoned');
select is(pg_temp.coins('a1'), 100, 'F18-G3 pardon: A''s 10 Jan bail-out (100) is refunded, because the day no longer counts as missed');
select is(pg_temp.audits(pg_temp.req('2030-01-10')), 'pardon.granted,pardon.requested', 'F18-G3 audit: the request and the grant are audited, once each');

-- ---- Pardons: a rejection, and one left to expire.
select pg_temp.as_user('b1');
select public.request_pardon('f1833000-0000-4000-8000-000000000001', 'f1833000-0000-4000-8000-0000000000a1', '2030-01-11');
select public.request_pardon('f1833000-0000-4000-8000-000000000001', 'f1833000-0000-4000-8000-0000000000a1', '2030-01-12');
reset role;
select is(pg_temp.coins('b1'), 10, 'F18-G3 pardon: two more requests cost B 20 (30 to 10)');
select pg_temp.as_user('d1'); select public.vote_pardon(pg_temp.req('2030-01-11'), false); reset role;
select pg_temp.as_user('d2');
select is(public.vote_pardon(pg_temp.req('2030-01-11'), false), 'rejected', 'F18-G3 pardon: two no votes of four reject it');
reset role;
select is(pg_temp.coins('b1'), 10, 'F18-G3 pardon: a rejected request keeps the 10 coins (no refund)');

-- The expiry job runs eight days later: only the open 12 Jan request expires.
update public.pardon_requests set created_at = created_at - interval '8 days' where space_id = 'f1833000-0000-4000-8000-000000000001';
-- The job expires every Space's open requests (a restored staging copy has others), so check this Space's.
create temp table f18_expiry_run as select private.expire_pardons() as n;
select is((select n from f18_expiry_run) >= 1
          and not exists (select 1 from public.pardon_requests where space_id = 'f1833000-0000-4000-8000-000000000001' and status = 'open'),
  true, 'F18-G3 expiry: one request expires (the open one)');
select is(private.expire_pardons(), 0, 'F18-G3 repeats: running the expiry again does nothing');
select is(pg_temp.coins('b1'), 20, 'F18-G3 expiry: the expired request''s 10 coins come back, once');
select is((select string_agg(day::text || '=' || status, ',' order by day) from public.pardon_requests where space_id = 'f1833000-0000-4000-8000-000000000001'),
  '2030-01-10=granted,2030-01-11=rejected,2030-01-12=rejected', 'F18-G3 expiry: the granted and rejected decisions are kept');
select is(pg_temp.audits(pg_temp.req('2030-01-10')) || ' | ' || pg_temp.audits(pg_temp.req('2030-01-11')) || ' | ' || pg_temp.audits(pg_temp.req('2030-01-12')),
  'pardon.granted,pardon.requested | pardon.rejected,pardon.requested | pardon.expired,pardon.requested',
  'F18-G3 expiry: each decision keeps its own audit row; expiry adds one only for the one it expired');
-- A later correction of the pardoned day (the schedule re-closing it) keeps the pardon and pays nothing twice.
select private.close_member_day('f1833000-0000-4000-8000-000000000001', 'f1833000-0000-4000-8000-0000000000a1', '2030-01-10');
select is((select status::text from public.day_results where user_id = 'f1833000-0000-4000-8000-0000000000a1' and day = '2030-01-10')
          || '/' || pg_temp.coins('b1'), 'pardoned/20', 'F18-G3 repeats: re-closing the pardoned day keeps it pardoned and pays nothing again');

-- ---- Leave
select pg_temp.as_user('a1');
select throws_ok($$ select public.book_leave('f1833000-0000-4000-8000-000000000001', '2030-01-13') $$, 'P0001', 'book_ahead',
  'F18-G3 leave: today can''t be booked (only future days)');
select is(public.book_leave('f1833000-0000-4000-8000-000000000001', '2030-01-20'), 0, 'F18-G3 leave: A books 20 Jan, her one day this month');
select throws_ok($$ select public.book_leave('f1833000-0000-4000-8000-000000000001', '2030-01-21') $$, 'P0001', 'no_leave_left',
  'F18-G3 leave: a second day this month is refused');
reset role;
select set_config('wmt.test_now', '2030-01-21 08:00+00', true) is null;
select is(private.close_member_day('f1833000-0000-4000-8000-000000000001', 'f1833000-0000-4000-8000-0000000000a1', '2030-01-20'),
  'leave'::public.day_status, 'F18-G3 leave: the booked day closes as leave');
select is((select count(*)::int from public.miss_items where member_id = 'f1833000-0000-4000-8000-0000000000a1' and day = '2030-01-20'), 0,
  'F18-G3 leave: a leave day owes nothing and moves no coins');

-- ---- Extensions (a donation's due date: 72 hours after 12 Jan's lock, so 15 Jan 23:00)
select set_config('wmt.test_now', '2030-01-13 10:00+00', true) is null;
select pg_temp.as_user('a1');
select lives_ok(format('select public.request_extension(%L, %L, %L)', 'donation',
  (select id from public.miss_items where member_id = 'f1833000-0000-4000-8000-0000000000a1' and day = '2030-01-12' and kind = 'donation'),
  'F18 synthetic reason'), 'F18-G3 extension: A asks for more time on 12 Jan''s donation');
select throws_ok(format('select public.decide_extension(%L, true, %L, null)',
  (select id from public.extension_requests where user_id = 'f1833000-0000-4000-8000-0000000000a1'), '2030-01-25'), '42501', 'owner_only',
  'F18-G3 auth: a member can''t approve her own extension');
reset role;
select set_config('wmt.test_now', '2030-01-13 12:00+00', true) is null;
select pg_temp.as_user('e1');
select lives_ok(format('select public.decide_extension(%L, false, null, %L)',
  (select id from public.extension_requests where user_id = 'f1833000-0000-4000-8000-0000000000a1'), 'F18 synthetic note'),
  'F18-G3 extension: the owner declines it');
select throws_ok(format('select public.decide_extension(%L, true, %L, null)',
  (select id from public.extension_requests where user_id = 'f1833000-0000-4000-8000-0000000000a1'), '2030-01-25'), '22023', 'already_decided',
  'F18-G3 repeats: deciding again is refused');
reset role;
-- After its deadline, the expiry job leaves the declined request (and its audit row) alone.
select set_config('wmt.test_now', '2030-02-01 00:00+00', true) is null;
select private.expire_extension_requests();
select is((select status || ' | ' || pg_temp.audits(id) from public.extension_requests where user_id = 'f1833000-0000-4000-8000-0000000000a1'),
  'declined | extension.declined,extension.requested', 'F18-G3 expiry: the declined extension keeps its decision and its audit rows');

-- ---- Reconstruction
select is(pg_temp.reconstruction_errors(), 0::bigint,
  'F18-G3 reconstruction: each pardon request''s coins net to what its status says (granted +5, rejected -10, expired 0), balances equal their ledgers');
select is((private.ledger_integrity('f1833000-0000-4000-8000-000000000001')->>'coin_mismatches')::int, 0,
  'F18-G3 reconstruction: the integrity check agrees');

select * from finish();
rollback;
