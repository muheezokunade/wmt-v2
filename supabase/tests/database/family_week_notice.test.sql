-- FAMILY-WEEK (20270222997620) and FAMILY-NOTICE (20270222997630), Reviewer #830 29 Dec 18:10, items 5 and 7. Made-up people.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;
select plan(12);

create function pg_temp.u(n integer) returns uuid language sql immutable as $$ select ('7e000000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid $$;
insert into auth.users (id, email) select pg_temp.u(n), 'fw-' || n || '@example.test' from generate_series(1, 4) n;
insert into public.spaces (id, slug, name) values (pg_temp.u(101), 'fw-a', 'FW, disposable'), (pg_temp.u(102), 'fw-b', 'FW 2, disposable');
insert into public.space_settings (space_id) values (pg_temp.u(101)), (pg_temp.u(102)) on conflict do nothing;
set local session_replication_role = replica;   -- the rows as they'd stand; the date guard is tested elsewhere
update public.space_settings set prayers_apart_from = '2027-01-01' where space_id = pg_temp.u(101);
update public.profiles set first_name = 'Made-up', time_zone = 'Africa/Lagos' where id in (pg_temp.u(1), pg_temp.u(2), pg_temp.u(3), pg_temp.u(4));
insert into public.memberships (space_id, user_id, role)
  values (pg_temp.u(101), pg_temp.u(1), 'member'), (pg_temp.u(101), pg_temp.u(2), 'member'), (pg_temp.u(102), pg_temp.u(3), 'member'), (pg_temp.u(102), pg_temp.u(4), 'admin');
insert into public.buddy_families (id, space_id, name) values (pg_temp.u(201), pg_temp.u(101), 'Ihsan'), (pg_temp.u(202), pg_temp.u(102), 'Falah');
insert into public.buddy_family_members (space_id, family_id, user_id, joined_on)
  values (pg_temp.u(101), pg_temp.u(201), pg_temp.u(1), '2026-12-01'), (pg_temp.u(101), pg_temp.u(201), pg_temp.u(2), '2026-12-01'),
         (pg_temp.u(102), pg_temp.u(202), pg_temp.u(3), '2026-12-01');
-- Both spaces: Monday 28 to Thursday 31 December perfect (the old rule), Friday 1 January met at 70%.
insert into public.day_results (space_id, user_id, day, status, tasks_total, tasks_done, pct)
  select s, u, d::date, case when d < '2027-01-01' then 'perfect' else 'met' end::public.day_status, 10, 10,
         case when d < '2027-01-01' then 100 else 70 end
    from (values (pg_temp.u(101), pg_temp.u(1)), (pg_temp.u(101), pg_temp.u(2)), (pg_temp.u(102), pg_temp.u(3))) v(s, u),
         generate_series('2026-12-28'::date, '2027-01-01', '1 day') d;
set local session_replication_role = origin;

create function pg_temp.week(p_user uuid, p_space uuid, p_now text) returns integer language plpgsql as $$
declare v integer;
begin
  perform set_config('wmt.test_now', p_now, true);
  perform set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  v := (public.family_space(p_space) ->> 'week_pct')::integer;
  execute 'reset role';
  return v;
end $$;
grant execute on function pg_temp.week(uuid, uuid, text) to authenticated;

-- FAMILY-WEEK
select is(pg_temp.week(pg_temp.u(1), pg_temp.u(101), '2027-01-01 04:30+00'), null, 'Friday 1 January: no week line yet (December''s days are left out)');
select is(pg_temp.week(pg_temp.u(1), pg_temp.u(101), '2027-01-02 06:00+00'), 70, 'Saturday: 1 January only');
select is(pg_temp.week(pg_temp.u(1), pg_temp.u(101), '2026-12-31 12:00+00'), 100, 'before the date: Monday to yesterday, as before');
select is(pg_temp.week(pg_temp.u(3), pg_temp.u(102), '2027-01-02 06:00+00'), 94, 'a space without the date: Monday to yesterday, as before (4 x 100 and 70)');
select ok(position('prayers_apart_from' in pg_get_functiondef('public.family_space(uuid)'::regprocedure)) > 0, 'the update is in');

-- FAMILY-NOTICE
select is(private.family_title('Ihsan'), 'Ihsan family', '"Ihsan": "Ihsan family"');
select is(private.family_title('Test family'), 'Test family', '"Test family" as it is');
select is(private.family_title('Family Falah'), 'Falah family', 'the old app''s "Family Falah": "Falah family"');
select is(private.family_title('Family 1') || ' / ' || private.family_title('Family of Ihsan'), 'Family 1 / Family of Ihsan', '"Family 1" and "Family of Ihsan" as they are');
select is(private.family_title(' made-up FAMILY '), 'made-up FAMILY', 'any case, trimmed');

-- An admin places a made-up member in "Made-up family": the notice names it once.
update public.buddy_families set name = 'Made-up family' where id = pg_temp.u(202);
select set_config('request.jwt.claims', json_build_object('sub', pg_temp.u(4), 'role', 'authenticated')::text, true);
insert into public.memberships (space_id, user_id, role) select pg_temp.u(102), pg_temp.u(2), 'member' on conflict do nothing;
insert into public.buddy_family_members (space_id, family_id, user_id, joined_on) values (pg_temp.u(102), pg_temp.u(202), pg_temp.u(2), current_date);
select is((select title from public.notifications where user_id = pg_temp.u(2) and kind = 'system' order by created_at desc limit 1),
  'You''re in the Made-up family', 'the notice: "You''re in the Made-up family", not "family family"');
select is(private.family_title('Ihsan') = 'Ihsan family' and position('family_title' in pg_get_functiondef('private.tell_family_ready()'::regprocedure)) > 0, true,
  'and the trigger uses the same rule');

select * from finish();
rollback;
