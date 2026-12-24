-- MOVED-DAY-OFF, 2 of 2. Run on the night of 24 December, AFTER the release and that night's move, and before 23:00 Lagos on
-- the 25th. Needs Muheez's yes. Whoever was moved that night gets 25 December off, as the 29th's group gets the 30th. It uses
-- none of their own leave. Anyone who has already ticked something on the 25th keeps their day. Safe to run twice.
begin;
-- File 1 ran before the release, when a day couldn't yet be marked as given by WMT. Only the days it gave.
with given as (
  update public.leave_days l set given = 'move'
   where l.day = date '2026-12-24' and l.status = 'booked' and l.given is null
     and exists (select 1 from public.audit_log a where a.action = 'leave.given' and a.target_id = l.user_id and a.space_id = l.space_id
                    and a.details ->> 'day' = '2026-12-24')
  returning 1)
select count(*) as marked_as_given_for_the_24th from given;
with moved as (
  select m.new_id as user_id from migration.id_map m
   where m.old_table = 'users' and m.moved_at >= timestamptz '2026-12-24 22:00+00' and m.moved_at < timestamptz '2026-12-25 07:00+00'),
wmt as (select id from public.spaces where slug = 'wmt'),
off as (
  insert into public.leave_days (space_id, user_id, day, given)
  select w.id, m.user_id, date '2026-12-25', 'move'
    from moved m cross join wmt w
    join public.memberships ms on ms.space_id = w.id and ms.user_id = m.user_id and ms.status = 'active'
   where now() < timestamptz '2026-12-25 22:00+00'
     and not exists (select 1 from public.task_days d where d.owner_id = m.user_id and d.day = date '2026-12-25' and d.done)
     and not exists (select 1 from public.day_results r where r.space_id = w.id and r.user_id = m.user_id and r.day = date '2026-12-25')
     and not exists (select 1 from public.leave_days l where l.space_id = w.id and l.user_id = m.user_id and l.day = date '2026-12-25' and l.status = 'booked')
  returning space_id, user_id),
logged as (
  insert into public.audit_log (space_id, actor_id, action, target_table, target_id, details)
  select space_id, null, 'leave.given', 'leave_days', user_id, jsonb_build_object('day', '2026-12-25', 'why', 'moved from the old app') from off returning 1)
select (select count(*) from moved) as moved_on_the_24th, (select count(*) from logged) as given_the_25th_off;
commit;
