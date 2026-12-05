-- Dec-45 follow-up: a belt carried over from the old app (written by the move with xp_at = 0) gets
-- a certificate that says so, dated the old evaluation; a belt earned in v2 still says its XP.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;

select plan(3);

insert into auth.users (id, email) values
  ('a4900000-0000-4000-8000-0000000000e1', 'carried@example.test'),
  ('a4900000-0000-4000-8000-0000000000e2', 'earned@example.test');
insert into public.spaces (id, slug, name) values ('a4900000-0000-4000-8000-0000000000a1', 'carried', 'Carried');
insert into public.memberships (space_id, user_id) values
  ('a4900000-0000-4000-8000-0000000000a1', 'a4900000-0000-4000-8000-0000000000e1'),
  ('a4900000-0000-4000-8000-0000000000a1', 'a4900000-0000-4000-8000-0000000000e2');

-- As migration.run_history writes it.
insert into public.member_belts (space_id, user_id, belt, rank, xp_at, reached_at, seen_at) values
  ('a4900000-0000-4000-8000-0000000000a1', 'a4900000-0000-4000-8000-0000000000e1', 'yellow', 1, 0, '2026-08-01', now()),
  ('a4900000-0000-4000-8000-0000000000a1', 'a4900000-0000-4000-8000-0000000000e2', 'yellow', 1, 1200, '2027-01-10', null);

select is((select detail from public.certificates where user_id = 'a4900000-0000-4000-8000-0000000000e1'),
  'Reached in WMT before the new app', 'a carried-over belt says so, not "Reached with 0 XP"');
select is((select issued_at::date from public.certificates where user_id = 'a4900000-0000-4000-8000-0000000000e1'),
  '2026-08-01'::date, 'dated the old app''s evaluation');
select is((select detail from public.certificates where user_id = 'a4900000-0000-4000-8000-0000000000e2'),
  'Reached with 1,200 XP', 'a belt earned in v2 still says its XP');

select * from finish();
rollback;
