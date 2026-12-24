-- MOVED-DAY-OFF, 1 of 2. Run on 24 December, BEFORE 23:00 Lagos, on the version that's live then. Needs Muheez's yes.
-- Whoever was moved on the night of 23 December gets the 24th off, as the 29th's group gets the 30th: they first hear about
-- v2 that day, and a day counts for them even before they've opened it. Anyone who has already ticked something today keeps
-- their day. Safe to run twice. File 2 makes it a day WMT gives, so it uses none of their own leave.
with moved as (
  select m.new_id as user_id from migration.id_map m
   where m.old_table = 'users' and m.moved_at >= timestamptz '2026-12-23 22:00+00' and m.moved_at < timestamptz '2026-12-24 07:00+00'),
wmt as (select id from public.spaces where slug = 'wmt'),
off as (
  insert into public.leave_days (space_id, user_id, day)
  select w.id, m.user_id, date '2026-12-24'
    from moved m cross join wmt w
    join public.memberships ms on ms.space_id = w.id and ms.user_id = m.user_id and ms.status = 'active'
   where now() < timestamptz '2026-12-24 22:00+00'
     and not exists (select 1 from public.task_days d where d.owner_id = m.user_id and d.day = date '2026-12-24' and d.done)
     and not exists (select 1 from public.day_results r where r.space_id = w.id and r.user_id = m.user_id and r.day = date '2026-12-24')
     and not exists (select 1 from public.leave_days l where l.space_id = w.id and l.user_id = m.user_id and l.day = date '2026-12-24' and l.status = 'booked')
  returning space_id, user_id),
logged as (
  insert into public.audit_log (space_id, actor_id, action, target_table, target_id, details)
  select space_id, null, 'leave.given', 'leave_days', user_id, jsonb_build_object('day', '2026-12-24', 'why', 'moved from the old app') from off returning 1)
select (select count(*) from moved) as moved_on_the_23rd, (select count(*) from logged) as given_the_24th_off;
