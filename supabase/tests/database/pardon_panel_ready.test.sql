-- PARDON-NO-PANEL (20270222997700): whether a pardon can be asked for, and nothing about who is on the panel. It agrees
-- with request_pardon's own rule. Made-up members; rolled back.
--   e1 missed a day; e2 is her buddy. c1 and c2 are on the panel; c3 is on it but has left the Space; c4 joins it later.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;
select plan(8);

insert into auth.users (id, email)
select ('d7700000-0000-4000-8000-0000000000' || x)::uuid, 'pnp-' || x || '@example.test' from unnest(array['e1', 'e2', 'c1', 'c2', 'c3', 'c4', 'f1']) x;
update public.profiles set gender = 'sister' where id::text like 'd7700000-%';
insert into public.spaces (id, slug, name) values ('d7700000-0000-4000-8000-0000000000a1', 'pnp', 'Panel'), ('d7700000-0000-4000-8000-0000000000a2', 'pnp-other', 'Other');
insert into public.space_settings (space_id) values ('d7700000-0000-4000-8000-0000000000a1'), ('d7700000-0000-4000-8000-0000000000a2');
insert into public.memberships (space_id, user_id, created_at, status)
select 'd7700000-0000-4000-8000-0000000000a1', ('d7700000-0000-4000-8000-0000000000' || x)::uuid, '2026-07-05 09:00+00', case x when 'c3' then 'left' else 'active' end
  from unnest(array['e1', 'e2', 'c1', 'c2', 'c3', 'c4']) x;
insert into public.memberships (space_id, user_id) values ('d7700000-0000-4000-8000-0000000000a2', 'd7700000-0000-4000-8000-0000000000f1');
insert into public.buddy_families (id, space_id, name) values ('d7700000-0000-4000-8000-0000000000f1', 'd7700000-0000-4000-8000-0000000000a1', 'Family');
insert into public.buddy_pairs (space_id, family_id, member_a, member_b, kind, started_on) values
  ('d7700000-0000-4000-8000-0000000000a1', 'd7700000-0000-4000-8000-0000000000f1', 'd7700000-0000-4000-8000-0000000000e1', 'd7700000-0000-4000-8000-0000000000e2', 'buddy', '2026-07-05');
insert into public.pardon_reviewers (space_id, user_id)
select 'd7700000-0000-4000-8000-0000000000a1', ('d7700000-0000-4000-8000-0000000000' || x)::uuid from unnest(array['c1', 'c2', 'c3']) x;
insert into public.coin_ledger (space_id, user_id, amount, reason, key) values
  ('d7700000-0000-4000-8000-0000000000a1', 'd7700000-0000-4000-8000-0000000000e2', 25, 'test', 'pnp-coins');
insert into public.day_results (space_id, user_id, day, status, tasks_total, tasks_done, pct) values
  ('d7700000-0000-4000-8000-0000000000a1', 'd7700000-0000-4000-8000-0000000000e1', '2026-09-10', 'missed', 4, 1, 25);
select set_config('wmt.test_now', '2026-09-11 10:00+00', true);

create function pg_temp.act_as(p_user text) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', 'd7700000-0000-4000-8000-0000000000' || p_user, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
end $$;
create function pg_temp.ask() returns text language plpgsql as $$
begin
  perform pg_temp.act_as('e2');
  perform public.request_pardon('d7700000-0000-4000-8000-0000000000a1', 'd7700000-0000-4000-8000-0000000000e1', '2026-09-10');
  reset role;
  return 'asked';
exception when others then
  return sqlerrm;
end $$;

select pg_temp.act_as('e2');
select is(public.pardon_panel_ready('d7700000-0000-4000-8000-0000000000a1'), false,
  'PNP-1: two who can vote (the third has left the Space): not ready');
reset role;
select is(pg_temp.ask(), 'panel_too_small', 'PNP-2: and request_pardon agrees: it refuses');
insert into public.pardon_reviewers (space_id, user_id) values ('d7700000-0000-4000-8000-0000000000a1', 'd7700000-0000-4000-8000-0000000000c4');
select pg_temp.act_as('e2');
select is(public.pardon_panel_ready('d7700000-0000-4000-8000-0000000000a1'), true, 'PNP-3: three who can vote: ready');
reset role;
select is(pg_temp.ask(), 'asked', 'PNP-4: and request_pardon agrees: it asks');
update public.pardon_reviewers set active = false where user_id = 'd7700000-0000-4000-8000-0000000000c4';
select pg_temp.act_as('e1');
select is(public.pardon_panel_ready('d7700000-0000-4000-8000-0000000000a1'), false, 'PNP-5: one taken off the panel: not ready again');
reset role;
select pg_temp.act_as('f1');
select is(public.pardon_panel_ready('d7700000-0000-4000-8000-0000000000a1'), null, 'PNP-6: someone from another Space learns nothing');
reset role;
select is(pg_typeof(public.pardon_panel_ready('d7700000-0000-4000-8000-0000000000a1'))::text, 'boolean', 'PNP-7: a yes or no, never who or how many');
select is(has_function_privilege('anon', 'public.pardon_panel_ready(uuid)', 'execute'), false, 'PNP-8: not for the signed-out');
select * from finish();
rollback;
