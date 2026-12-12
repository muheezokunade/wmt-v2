-- D-11: moving a member from the old app marks their WMT onboarding as from_old_app (a shorter
-- welcome), without finishing it for them; other id_map rows and members who finished are untouched.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;

select plan(6);

insert into auth.users (id, email) values
  ('d1100000-0000-4000-8000-0000000000e1', 'd11-moved@example.test'),
  ('d1100000-0000-4000-8000-0000000000e2', 'd11-early@example.test'),
  ('d1100000-0000-4000-8000-0000000000e3', 'd11-new@example.test');

-- e2 joined v2 early and already finished the welcome.
insert into public.onboarding (space_id, user_id, step, completed_at)
select id, 'd1100000-0000-4000-8000-0000000000e2', 6, now() from public.spaces where slug = 'wmt';

select migration.remember('users', 'd11-old-1', 'd1100000-0000-4000-8000-0000000000e1');
select migration.remember('users', 'd11-old-2', 'd1100000-0000-4000-8000-0000000000e2');
select migration.remember('families', 'd11-old-f', 'd1100000-0000-4000-8000-0000000000e3');

create function pg_temp.row_of(p_user text) returns public.onboarding language sql as $$
  select o.* from public.onboarding o join public.spaces s on s.id = o.space_id and s.slug = 'wmt' where o.user_id = p_user::uuid
$$;

select is((pg_temp.row_of('d1100000-0000-4000-8000-0000000000e1')).from_old_app, true, 'a moved member is marked from the old app');
select is((pg_temp.row_of('d1100000-0000-4000-8000-0000000000e1')).step, 1::smallint, 'their welcome starts at step 1');
select ok((pg_temp.row_of('d1100000-0000-4000-8000-0000000000e1')).completed_at is null, 'the welcome is not finished for them');
select ok((pg_temp.row_of('d1100000-0000-4000-8000-0000000000e2')).completed_at is not null
          and (pg_temp.row_of('d1100000-0000-4000-8000-0000000000e2')).from_old_app,
  'someone who finished in v2 before the move stays finished (and is marked)');
select ok(pg_temp.row_of('d1100000-0000-4000-8000-0000000000e3') is null, 'other moved rows (families) mark nobody');

-- Running the move again changes nothing.
select migration.remember('users', 'd11-old-1', 'd1100000-0000-4000-8000-0000000000e1');
select is((select count(*)::int from public.onboarding where user_id = 'd1100000-0000-4000-8000-0000000000e1'), 1, 'a second run adds no row');

select * from finish();
rollback;
