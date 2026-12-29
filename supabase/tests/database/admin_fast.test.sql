-- ADMIN-FAST (20270223026000, Reviewer #830 29 Dec 16:13): private.member_days, current_families and current_buddies give,
-- for a whole space at once, what member_date, member_today, current_family and current_buddy give one member at a time; the
-- Members list, no_buddy and the waiting list use them. Cases: the space's zone and the members' own, a member in Tokyo
-- (already tomorrow), a move of time zone done and one not yet due, a space with no settings row, someone inactive, someone
-- who left their family, one who joins tomorrow, a buddy pair that ended, one that starts tomorrow, two pairs in turn, solo.
-- Own rows (5fa-*); rolls back.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;
select plan(15);

create function pg_temp.id(x text) returns uuid language sql as $$ select ('5fa00000-0000-4000-8000-' || lpad(x, 12, '0'))::uuid $$;
create function pg_temp.same(p_space uuid) returns table (days int, families int, buddies int, members int) language sql as $$
  select (select count(*)::int from public.memberships m join private.member_days(p_space) d on d.user_id = m.user_id
           where m.space_id = p_space and d.today is not distinct from private.member_date(p_space, m.user_id)
             and d.own_today is not distinct from private.member_today(m.user_id)),
         (select count(*)::int from public.memberships m join private.current_families(p_space) f on f.user_id = m.user_id
           where m.space_id = p_space and f.family_id is not distinct from private.current_family(m.user_id, p_space)),
         (select count(*)::int from public.memberships m join private.current_buddies(p_space) b on b.user_id = m.user_id
           where m.space_id = p_space and b.buddy_id is not distinct from private.current_buddy(p_space, m.user_id)),
         (select count(*)::int from public.memberships m where m.space_id = p_space) $$;

insert into auth.users (id, email) select pg_temp.id('e' || k), '5fa-' || k || '@example.test' from generate_series(1, 12) k;
update public.profiles set first_name = 'Sample ' || right(id::text, 2), time_zone = 'Africa/Lagos', gender = 'brother'
 where id::text like '5fa00000-%';
update public.profiles set time_zone = 'Asia/Tokyo' where id = pg_temp.id('e2');
update public.profiles set time_zone = 'America/New_York' where id = pg_temp.id('e3');
update public.profiles set time_zone_next = 'Asia/Tokyo', time_zone_from = '2027-03-10' where id = pg_temp.id('e4');  -- done
update public.profiles set time_zone_next = 'Asia/Tokyo', time_zone_from = '2027-03-25' where id = pg_temp.id('e5');  -- not yet
insert into public.spaces (id, slug, name) values (pg_temp.id('a1'), '5fa-own', 'Sample One'), (pg_temp.id('a2'), '5fa-none', 'Sample Two');
insert into public.space_settings (space_id, use_member_time_zone) values (pg_temp.id('a1'), true) on conflict (space_id) do update set use_member_time_zone = true;
delete from public.space_settings where space_id = pg_temp.id('a2');
insert into public.memberships (space_id, user_id, role, status, created_at)
select s, pg_temp.id('e' || k), case when k = 12 then 'owner' else 'member' end::public.space_role,
       case when k = 6 then 'left' else 'active' end, '2027-03-01 08:00+00'
from unnest(array[pg_temp.id('a1'), pg_temp.id('a2')]) s, generate_series(1, 12) k;
update public.memberships set solo_since = '2027-03-05' where user_id = pg_temp.id('e9');
insert into public.buddy_families (id, space_id, name) values (pg_temp.id('f1'), pg_temp.id('a1'), 'Family One'), (pg_temp.id('f2'), pg_temp.id('a1'), 'Family Two');
insert into public.buddy_family_members (space_id, family_id, user_id, joined_on, left_on) values
  (pg_temp.id('a1'), pg_temp.id('f1'), pg_temp.id('e1'), '2027-03-01', null),
  (pg_temp.id('a1'), pg_temp.id('f1'), pg_temp.id('e2'), '2027-03-01', null),
  (pg_temp.id('a1'), pg_temp.id('f1'), pg_temp.id('e3'), '2027-03-01', null),
  (pg_temp.id('a1'), pg_temp.id('f1'), pg_temp.id('e6'), '2027-03-01', null),   -- inactive: no family for them
  (pg_temp.id('a1'), pg_temp.id('f1'), pg_temp.id('e7'), '2027-03-01', '2027-03-15'),  -- left the family
  (pg_temp.id('a1'), pg_temp.id('f2'), pg_temp.id('e8'), '2027-03-21', null),   -- joins tomorrow (Lagos)
  (pg_temp.id('a1'), pg_temp.id('f2'), pg_temp.id('e4'), '2027-03-01', null),
  (pg_temp.id('a1'), pg_temp.id('f2'), pg_temp.id('e5'), '2027-03-01', null);
insert into public.buddy_pairs (space_id, family_id, member_a, member_b, kind, started_on, ended_on) values
  (pg_temp.id('a1'), pg_temp.id('f1'), pg_temp.id('e1'), pg_temp.id('e3'), 'buddy', '2027-03-01', '2027-03-10'),  -- ended
  (pg_temp.id('a1'), pg_temp.id('f1'), pg_temp.id('e1'), pg_temp.id('e2'), 'buddy', '2027-03-10', null),          -- then this
  (pg_temp.id('a1'), pg_temp.id('f2'), pg_temp.id('e4'), pg_temp.id('e5'), 'buddy', '2027-03-21', null);          -- from tomorrow
-- 20 March, 21:30 Lagos: Tokyo is already on the 21st.
select set_config('wmt.test_now', '2027-03-20 20:30+00', true);

select is((select row(days, families, buddies, members)::text from pg_temp.same(pg_temp.id('a1'))), '(12,12,12,12)',
  'members'' own zones: every member''s dates, family and buddy as the one-member functions give them');
select is((select row(days, families, buddies, members)::text from pg_temp.same(pg_temp.id('a2'))), '(12,12,12,12)',
  'a space with no settings row: the same');
update public.space_settings set use_member_time_zone = false, default_time_zone = 'Asia/Tokyo' where space_id = pg_temp.id('a1');
select is((select row(days, families, buddies, members)::text from pg_temp.same(pg_temp.id('a1'))), '(12,12,12,12)',
  'the space''s own zone (Tokyo, already tomorrow): the same');
update public.space_settings set use_member_time_zone = true, default_time_zone = 'Africa/Lagos' where space_id = pg_temp.id('a1');
-- What those answers are, so "the same" isn't the same mistake twice.
select is((select today::text from private.member_days(pg_temp.id('a1')) where user_id = pg_temp.id('e2')), '2027-03-21', 'Tokyo is on the 21st');
select is((select today::text from private.member_days(pg_temp.id('a1')) where user_id = pg_temp.id('e4')), '2027-03-21', 'a move to Tokyo already done');
select is((select today::text from private.member_days(pg_temp.id('a1')) where user_id = pg_temp.id('e5')), '2027-03-20', 'a move not yet due');
select is((select family_id from private.current_families(pg_temp.id('a1')) where user_id = pg_temp.id('e6')), null, 'inactive: no family');
select is((select family_id from private.current_families(pg_temp.id('a1')) where user_id = pg_temp.id('e7')), null, 'left the family: none');
select is((select family_id from private.current_families(pg_temp.id('a1')) where user_id = pg_temp.id('e8')), null, 'joins tomorrow: none yet');
select is((select buddy_id from private.current_buddies(pg_temp.id('a1')) where user_id = pg_temp.id('e1')), pg_temp.id('e2'),
  'two pairs in turn: the newer one');
select is((select buddy_id from private.current_buddies(pg_temp.id('a1')) where user_id = pg_temp.id('e4')), pg_temp.id('e5'),
  'a pair that starts on the 21st: already, in Tokyo');

-- The lists themselves, against their old way.
create function pg_temp.old_no_buddy(p_space uuid) returns table (user_id uuid, family_id uuid, why text) language sql stable as $$
  with free as (
    select m.user_id, private.current_family(m.user_id, p_space) as family_id, p.gender,
           private.on_full_pause(p_space, m.user_id) as paused
      from public.memberships m
      join public.profiles p on p.id = m.user_id
     where m.space_id = p_space and m.status = 'active'
       and (private.current_family(m.user_id, p_space) is not null or m.solo_since is not null) -- SOLO
       and private.current_buddy(p_space, m.user_id) is null
  )
  select f.user_id, f.family_id,
         case when f.paused then 'paused'
              -- SOLO: anyone of the same kind in the group may be their buddy, so it's the admin's to do.
              when f.family_id is null then 'pair'
              when f.gender is not null and exists (select 1 from free o where o.family_id = f.family_id and o.user_id <> f.user_id
                                                      and not o.paused and o.gender = f.gender) then 'pair'
              -- No gender yet: an admin can set it, and then pair them. That is theirs to do, so it counts.
              when f.gender is null then 'pair'
              else 'alone' end
    from free f;
$$;
select is((select string_agg(x::text, ',' order by x::text) from private.no_buddy(pg_temp.id('a1')) x),
          (select string_agg(x::text, ',' order by x::text) from pg_temp.old_no_buddy(pg_temp.id('a1')) x),
  'no_buddy: the same rows as before');
update public.profiles set first_name = 'Twin' where id in (pg_temp.id('e10'), pg_temp.id('e11'));
select set_config('request.jwt.claims', json_build_object('sub', pg_temp.id('e12'), 'role', 'authenticated')::text, true);
set local role authenticated;
create temp table members as select x, n from jsonb_array_elements(public.admin_members(pg_temp.id('a1'), false)) with ordinality t(x, n);
create temp table waiting as select public.admin_waiting(pg_temp.id('a1')) as w;
reset role;
select is((select x ->> 'family_name' || ' / ' || (x ->> 'buddy_name') from members where x ->> 'user_id' = pg_temp.id('e1')::text),
  'Family One / Sample e2', 'the Members list: family and buddy');
select ok((select n from members where x ->> 'user_id' = pg_temp.id('e10')::text) + 1
          = (select n from members where x ->> 'user_id' = pg_temp.id('e11')::text),
  'two members with the same first name: in user id order, one after the other');
select is((select (w ->> 'no_family')::int from waiting),
          (select count(*)::int from public.memberships m where m.space_id = pg_temp.id('a1') and m.status = 'active'
              and m.role not in ('owner', 'admin') and private.current_family(m.user_id, pg_temp.id('a1')) is null
              and private.set_up(pg_temp.id('a1'), m.user_id) and m.solo_since is null),
  'the waiting list''s "no family": the same count as the one-member way');

select * from finish();
rollback;
