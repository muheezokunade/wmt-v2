-- FAMILY-READS: what a family member, a buddy and an admin can read straight from the tables about someone else. Olive (1) keeps five
-- actions, all done on both days: the 10th is an ordinary day, and on the 11th two of the five are set aside. 2 is in the same family,
-- 3 is an admin, 4 the owner, 5 another member. Olive has said yes to her family seeing her days.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;
select plan(31);
create function pg_temp.u(n integer) returns uuid language sql as $$ select ('45de0000-0000-4000-8000-0000000000' || lpad(n::text, 2, '0'))::uuid $$;
insert into auth.users (id, email) select pg_temp.u(n), 'reads-' || n || '@example.test' from generate_series(1, 5) n;
update public.profiles set first_name = 'Reads ' || right(id::text, 1), gender = 'sister', family_visibility_at = now(), prayer_city = 'Lagos', prayer_country = 'Nigeria'
 where id in (select pg_temp.u(n) from generate_series(1, 5) n);
insert into public.spaces (id, slug, name) values (pg_temp.u(90), 'reads-a', 'A');
insert into public.space_settings (space_id, miss_reflection_note, miss_buddy_note, blocked_day_is_missed) values (pg_temp.u(90), false, false, false);
insert into public.memberships (space_id, user_id, created_at, role, family_visibility_at)
select pg_temp.u(90), pg_temp.u(n), '2027-03-01 12:00+00', (case n when 3 then 'admin' when 4 then 'owner' else 'member' end)::public.space_role, now() from generate_series(1, 5) n;
insert into public.buddy_families (id, space_id, name) values (pg_temp.u(80), pg_temp.u(90), 'Sabr');
insert into public.buddy_family_members (space_id, family_id, user_id, joined_on) select pg_temp.u(90), pg_temp.u(80), pg_temp.u(n), '2027-03-01' from generate_series(1, 2) n;
select set_config('wmt.test_now', '2027-03-12 09:00+00', true);
insert into public.goals (id, space_id, owner_id, month, pillar, title, target_value, target_unit) values (pg_temp.u(70), pg_temp.u(90), pg_temp.u(1), '2027-03-01', 'faith', 'Read', 30, 'days');
insert into public.tasks (id, space_id, owner_id, goal_id, title, excused, effective_from) select pg_temp.u(60 + n), pg_temp.u(90), pg_temp.u(1), pg_temp.u(70), 'Action ' || n, n <= 2, '2027-03-05' from generate_series(1, 5) n;
set local session_replication_role = replica;   -- past days are written as they would stand, without the app's locks
insert into public.excused_periods (user_id, starts_on, ends_on) values (pg_temp.u(1), '2027-03-11', '2027-03-12');
insert into public.task_days (space_id, task_id, owner_id, day, done, ticked_at, mutation_id) select pg_temp.u(90), pg_temp.u(60 + n), pg_temp.u(1), '2027-03-10', true, '2027-03-10 12:00+00', gen_random_uuid() from generate_series(1, 5) n;
insert into public.task_days (space_id, task_id, owner_id, day, done, ticked_at, mutation_id) select pg_temp.u(90), pg_temp.u(60 + n), pg_temp.u(1), '2027-03-11', true, '2027-03-11 12:00+00', gen_random_uuid() from generate_series(3, 5) n;
insert into public.day_results (space_id, user_id, day, status, tasks_total, tasks_done, pct) values
  (pg_temp.u(90), pg_temp.u(1), '2027-03-10', 'perfect', 5, 5, 100), (pg_temp.u(90), pg_temp.u(1), '2027-03-11', 'perfect', 3, 3, 100);
set local session_replication_role = origin;
insert into public.goal_revisions (space_id, goal_id, changed_by, snapshot) values (pg_temp.u(90), pg_temp.u(70), pg_temp.u(1), '{"title": "Before"}');
create function pg_temp.be(n integer) returns void language plpgsql as $$
begin
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', pg_temp.u(n), 'role', 'authenticated', 'aal', 'aal2')::text, true);
  set local role authenticated;
end $$;
-- Every public table with a day and a person: how many of Olive's rows the reader can see on each of the two days.
create function pg_temp.differ() returns text language plpgsql as $$
declare c record; a bigint; b bigint; v_out text := '';
begin
  for c in select x.table_name, min(x.column_name) filter (where x.column_name in ('user_id', 'owner_id', 'member_id')) as who
             from information_schema.columns x join information_schema.tables t on t.table_schema = x.table_schema and t.table_name = x.table_name and t.table_type = 'BASE TABLE'
            where x.table_schema = 'public' group by x.table_name having bool_or(x.column_name = 'day') and bool_or(x.column_name in ('user_id', 'owner_id', 'member_id')) order by 1 loop
    begin
      execute format('select count(*) filter (where day = ''2027-03-10''), count(*) filter (where day = ''2027-03-11'') from public.%I where %I = pg_temp.u(1)', c.table_name, c.who) into a, b;
      if a <> b then v_out := v_out || c.table_name || ' '; end if;
    exception when insufficient_privilege then null;
    end;
  end loop;
  return v_out;
end $$;
grant execute on all functions in schema pg_temp to authenticated;

select pg_temp.be(1);
select is((select count(*)::int from public.task_days), 8, 'they read their own ticks');
select is((select count(*)::int from public.tasks), 5, 'and their own actions');
select is((select count(*)::int from public.goals), 1, 'and their own goals');
select is((select count(*)::int from public.day_results), 2, 'and their own days');
select is((select prayer_city from public.profiles where id = pg_temp.u(1)), 'Lagos', 'and their own profile');
select is(pg_temp.differ(), 'task_days ', 'the check itself works: the ticks do tell the two days apart');

select is((select count(*)::int from public.goal_revisions), 1, 'and the old versions of their goals');

select pg_temp.be(2);
select is(pg_temp.differ(), '', 'family: no table tells the two days apart');
select is((select count(*)::int from public.task_days where owner_id = pg_temp.u(1)), 0, 'family: no ticks');
select is((select count(*)::int from public.tasks where owner_id = pg_temp.u(1)), 0, 'family: no actions');
select is((select count(*)::int from public.goals where owner_id = pg_temp.u(1)), 0, 'family: no goals');
select is((select count(*)::int from public.day_results where user_id = pg_temp.u(1)), 0, 'family: no days');
select is((select count(*)::int from public.profiles), 1, 'family: no profile but their own');
select is((select count(*)::int from jsonb_array_elements(public.family_space(pg_temp.u(90)) -> 'members')), 2, 'the family screen still has them both');
select ok((select bool_and(m ->> 'first_name' is not null) from jsonb_array_elements(public.family_space(pg_temp.u(90)) -> 'members') m), 'with their names');

select pg_temp.be(3);
select is(pg_temp.differ(), '', 'admin: no table tells the two days apart');
select is((select count(*)::int from public.task_days where owner_id = pg_temp.u(1)), 0, 'admin: no ticks');
select is((select count(*)::int from public.tasks where owner_id = pg_temp.u(1)), 0, 'admin: no actions');
select is((select count(*)::int from public.goals where owner_id = pg_temp.u(1)), 0, 'admin: no goals');
-- PRAYERS-APART: an admin reads the % through admin_day_pcts, and must_missed not at all.
select is((select count(distinct (r.status, r.blocked, p.pct))::int from public.day_results r
             join public.admin_day_pcts(pg_temp.u(90), array[pg_temp.u(1)], array(select day from public.day_results where user_id = pg_temp.u(1))) p
               on p.user_id = r.user_id and p.day = r.day
            where r.user_id = pg_temp.u(1)), 1, 'admin: the two days'' results read the same');
select is((select count(*)::int from public.profiles), 1, 'admin: no profile but their own');
select ok((select public.admin_members(pg_temp.u(90))::text ~ 'Reads 1'), 'the Members page still has the names');

select is((select count(*)::int from public.goal_revisions), 0, 'admin: no old versions of a goal');
reset role;
update public.day_results set status = 'missed', pct = 40 where user_id = pg_temp.u(1);
select set_config('wmt.test_now', '2027-03-13 09:00+00', true);
select pg_temp.be(3);
select is((select count(distinct m - 'day')::int || ' ' || bool_or(m ?| array['done', 'total'])::text from jsonb_array_elements(public.missed_days_for_admin(pg_temp.u(90)) -> 'missed') m), '1 false', 'admin: both read the same in Undo a missed day, with no counts');

select pg_temp.be(4);
select is((select count(*)::int from public.task_days where owner_id = pg_temp.u(1)) + (select count(*)::int from public.profiles where id <> pg_temp.u(4)), 0, 'owner: the same');
select pg_temp.be(5);
select is((select count(*)::int from public.profiles), 1, 'another member: no profile but their own');
select is((select count(*)::int from public.day_results), 0, 'nor anyone''s days');

reset role;
insert into public.billing_customers(id, space_id, user_id, email, paystack_customer_code) values ('fa300000-0000-4000-8000-000000000001', pg_temp.u(90), pg_temp.u(1), 'reads1@example.test', 'CUS_reads1');
insert into public.payment_methods(space_id, customer_id, authorization_code, channel, card_brand, last4, reusable, is_default)
values (pg_temp.u(90), 'fa300000-0000-4000-8000-000000000001', 'AUTH_reads1', 'card', 'visa', '4081', true, true);
select pg_temp.be(1);
select is((select count(*)::int from public.payment_methods), 1, 'their own saved card');
select pg_temp.be(3);
select is((select count(*)::int from public.payment_methods), 0, 'admin: nobody else''s card');
select pg_temp.be(4);
select is((select count(*)::int from public.payment_methods), 0, 'owner: the same');
-- The payment worker reads cards only through its functions, which run as the owner (a hosted project gives service_role no
-- direct read of this table).
reset role;
select is((select count(*)::int from public.payment_methods where authorization_code = 'AUTH_reads1'), 1, 'the payment functions still read it');
reset role;
select * from finish();
rollback;
