-- G-04 operator report. Use only against a disposable local or approved synthetic staging DB.
-- Per-Space membership IDs identify rows without exposing names or addresses.
\set ON_ERROR_STOP on
begin read only;

select r.membership_id, m.space_id, r.old_belt, r.new_belt, r.xp
  from private.g04_belt_backfill_report r
  join public.memberships m on m.id = r.membership_id
 order by m.space_id, r.membership_id;

select count(*) as memberships,
       count(*) filter (where n.rank > o.rank) as promoted,
       count(*) filter (where n.rank < o.rank) as demoted_should_be_zero
  from private.g04_belt_backfill_report r
  join private.belt_lines() o on o.belt = r.old_belt
  join private.belt_lines() n on n.belt = r.new_belt;

rollback;
