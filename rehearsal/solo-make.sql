-- SOLO rehearsal, after 20270222860000: the made-up owner makes 20 made-up members solo (their buddies stay theirs, now
-- across families) and pairs 10 more across families, through the same functions the admin pages call. Solo starts tomorrow,
-- so the dates are then moved to today for the timing that follows (made-up rows on a local database only).
\set ON_ERROR_STOP on
select id as space from public.spaces where slug = 'wmt' \gset
begin;
create temp table across on commit drop as
select a.id as a, b.id as b, array_remove(array[private.current_buddy(sp.id, a.id), private.current_buddy(sp.id, b.id)], null) as was
  from public.spaces sp, rehearsal.people a join rehearsal.people b on b.n = a.n + 20
 where sp.slug = 'wmt' and a.n in (201, 203, 205, 207, 209, 241, 243, 245, 247, 249);
grant select on pg_temp.across to authenticated;
select set_config('request.jwt.claims', json_build_object('sub', (select id from rehearsal.people where kind = 'owner'), 'role', 'authenticated', 'aal', 'aal2')::text, true);
set local role authenticated;
select count(public.set_member_solo(:'space', p.id, true)) as made_solo
  from rehearsal.people p where p.kind = 'member' and p.n % 10 = 5 and p.n <= 200;
select count(public.pair_buddies(:'space', a, b, was)) as paired_across from pg_temp.across;
reset role;
update public.memberships set solo_since = (now() at time zone 'Africa/Lagos')::date
 where user_id in (select id from rehearsal.people) and solo_since is not null;
update public.buddy_family_members set left_on = (now() at time zone 'Africa/Lagos')::date
 where user_id in (select id from rehearsal.people) and left_on = (now() at time zone 'Africa/Lagos')::date + 1;
update rehearsal.people p set kind = 'solo'
  from public.memberships m where m.user_id = p.id and m.solo_since is not null;
update rehearsal.people p set kind = 'buddy of a solo member'
 where p.kind = 'member' and exists (select 1 from rehearsal.people s where s.kind = 'solo' and private.current_buddy((select id from public.spaces where slug = 'wmt'), s.id) = p.id);
update rehearsal.people p set kind = 'paired across families'
  from public.buddy_pairs bp where bp.kind = 'buddy' and bp.ended_on is null and bp.family_id is null and p.id in (bp.member_a, bp.member_b) and p.kind = 'member';
commit;
analyze;
select kind, count(*) from rehearsal.people group by kind order by kind;
