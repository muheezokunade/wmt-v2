-- D-06 (audit, 6 Dec): the majority counts only reviewers who may vote; the panel and the buddy are told.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;
select plan(7);

insert into auth.users (id, email)
select ('d6400000-0000-4000-8000-0000000000' || x)::uuid, 'd64-' || x || '@example.test' from unnest(array['e1', 'e2', 'c1', 'c2', 'c3']) x;
update public.profiles set gender = 'sister' where id::text like 'd6400000-%';
insert into public.spaces (id, slug, name) values ('d6400000-0000-4000-8000-0000000000a1', 'd64-pardon', 'Pardon');
insert into public.space_settings (space_id) values ('d6400000-0000-4000-8000-0000000000a1');
insert into public.memberships (space_id, user_id, created_at)
select 'd6400000-0000-4000-8000-0000000000a1', id, '2026-07-05 09:00+00' from auth.users where id::text like 'd6400000-%';
insert into public.buddy_families (id, space_id, name) values ('d6400000-0000-4000-8000-0000000000f1', 'd6400000-0000-4000-8000-0000000000a1', 'Family');
-- e1 missed a day; e2 is her buddy (and on the panel); c1..c3 make a panel of 4.
insert into public.buddy_pairs (space_id, family_id, member_a, member_b, kind, started_on) values
  ('d6400000-0000-4000-8000-0000000000a1', 'd6400000-0000-4000-8000-0000000000f1', 'd6400000-0000-4000-8000-0000000000e1', 'd6400000-0000-4000-8000-0000000000e2', 'buddy', '2026-07-05');
insert into public.pardon_reviewers (space_id, user_id)
select 'd6400000-0000-4000-8000-0000000000a1', ('d6400000-0000-4000-8000-0000000000' || x)::uuid from unnest(array['e2', 'c1', 'c2', 'c3']) x;
insert into public.coin_ledger (space_id, user_id, amount, reason, key) values
  ('d6400000-0000-4000-8000-0000000000a1', 'd6400000-0000-4000-8000-0000000000e2', 25, 'test', 'd64-coins');
insert into public.day_results (space_id, user_id, day, status, tasks_total, tasks_done, pct) values
  ('d6400000-0000-4000-8000-0000000000a1', 'd6400000-0000-4000-8000-0000000000e1', '2026-09-10', 'missed', 4, 1, 25);

create function pg_temp.act_as(p_user text) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', 'd6400000-0000-4000-8000-0000000000' || p_user, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
end $$;
select set_config('wmt.test_now', '2026-09-11 10:00+00', true);
create temp table req (id uuid);
grant all on req to authenticated;

select pg_temp.act_as('e2');
insert into req select public.request_pardon('d6400000-0000-4000-8000-0000000000a1', 'd6400000-0000-4000-8000-0000000000e1', '2026-09-10');
reset role;
select is((select count(*)::int from public.notifications where dedupe_key like 'pardon-vote:%'), 3,
  'the three panel members who may vote are told (not the buddy who asked)');

select pg_temp.act_as('c1');
select public.vote_pardon((select id from req), true);
select pg_temp.act_as('c2');
select is(public.vote_pardon((select id from req), true), 'granted',
  'with the buddy on a panel of 4, two yes votes out of the three who may vote grant it');
reset role;
select is((select status from public.pardon_requests where id = (select id from req)), 'granted', 'the request is granted');
select is((select count(*)::int from public.notifications where dedupe_key like 'pardon-decided:%'), 2, 'the member and the buddy are told');

-- F-18: trace the normal operation to its own source, not just the final balance.
select results_eq(
  $proof$ select l.key, l.amount from public.coin_ledger l
     join public.pardon_requests r
       on r.space_id = l.space_id and r.requested_by = l.user_id and r.day = l.day
     where r.id = (select id from req)
       and l.key in ('pardon:' || r.id, 'pardon:' || r.id || ':granted')
     order by l.key $proof$,
  $proof$ select 'pardon:' || id, -10 from req
     union all select 'pardon:' || id || ':granted', 15 from req order by 1 $proof$,
  'the confirmed request links to one debit and one grant credit for its requester');

select results_eq(
  $proof$ select a.action, a.actor_id from public.audit_log a
     join public.pardon_requests r on r.id = a.target_id and r.space_id = a.space_id
     where r.id = (select id from req) and a.target_table = 'pardon_requests'
       and a.action in ('pardon.requested', 'pardon.granted')
     order by a.action $proof$,
  $proof$ values ('pardon.granted'::text, null::uuid),
            ('pardon.requested'::text, 'd6400000-0000-4000-8000-0000000000e2'::uuid) $proof$,
  'both audit decisions reference that same request, with the requester attributed');

select is(
  (select s.coins from public.member_stats s join public.pardon_requests r
     on r.space_id = s.space_id and r.requested_by = s.user_id
   where r.id = (select id from req)),
  30, 'the balance reflects the seed, request debit, and grant credit');

select * from finish();
rollback;
