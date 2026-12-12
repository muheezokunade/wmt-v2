-- G-04 (Builder (Claude 3), #27, 12 Dec), read-only: the belt backfill report for the STAGING WMT
-- Space (tracker Done when: "backfill report shows nobody lost a belt"). For every active member:
--   held       the highest belt reached (member_belts; never removed, so never lower)
--   by XP      the belt their total XP reaches today (White 0, Yellow 1,000, Green 4,000 ...)
--   old app    for members moved from the old app, their last old-app belt (migration.old_belt_history)
-- Nobody may hold a belt below their old-app one (lost a belt) or below their XP's (a promotion that
-- didn't happen). Holding one above their XP is allowed: no demotion.   psql -f ...  (rolled back)
\set ON_ERROR_STOP on
begin;
create temp table belts on commit drop as
select m.user_id, p.first_name,
       coalesce((select max(b.rank) from public.member_belts b where b.space_id = m.space_id and b.user_id = m.user_id), 0) as held,
       (select max(l.rank) from private.belt_lines() l where l.xp <= coalesce(s.xp, 0)) as by_xp,
       coalesce(s.xp, 0) as xp,
       im.new_id is not null as moved,
       (select l.rank from migration.old_belt_history ob
          join private.belt_lines() l on l.belt = lower(split_part(ob.to_belt, ' ', 1))
         where ob.user_id::text = im.old_id
         order by ob.evaluation_date desc nulls last, ob.created_at desc nulls last limit 1) as old_app
  from public.memberships m
  join public.spaces sp on sp.id = m.space_id and sp.slug = 'wmt'
  join public.profiles p on p.id = m.user_id
  left join public.member_stats s on s.space_id = m.space_id and s.user_id = m.user_id
  left join migration.id_map im on im.old_table = 'users' and im.new_id = m.user_id
 where m.status = 'active';

\echo 'Belt backfill report (WMT Space, active members)'
select count(*) as members,
       count(*) filter (where moved) as moved_from_old_app,
       count(*) filter (where old_app is not null) as with_an_old_app_belt,
       count(*) filter (where old_app is not null and held < old_app) as lost_a_belt_must_be_0,
       count(*) filter (where held < by_xp) as promotion_missing_must_be_0,
       count(*) filter (where held > by_xp) as kept_above_their_xp_no_demotion
  from belts;

\echo 'Members by the belt they hold'
select l.belt, count(b.user_id) as members
  from private.belt_lines() l left join belts b on b.held = l.rank
 group by l.belt, l.rank order by l.rank;

\echo 'Anyone below a belt they should hold (staging first names only):'
select b.first_name, hl.belt as holds, xl.belt as xp_reaches, ol.belt as old_app_belt, b.xp
  from belts b
  join private.belt_lines() hl on hl.rank = b.held
  join private.belt_lines() xl on xl.rank = b.by_xp
  left join private.belt_lines() ol on ol.rank = b.old_app
 where b.held < b.by_xp or (b.old_app is not null and b.held < b.old_app)
 order by b.first_name;

select not exists (select 1 from belts where held < by_xp or (old_app is not null and held < old_app)) as nobody_lost \gset
\if :nobody_lost
  \echo 'NOBODY LOST A BELT: every member holds at least their old-app belt and their XP belt.'
\else
  \echo 'SOMEONE IS BELOW A BELT: see the list above.'
\endif
rollback;
