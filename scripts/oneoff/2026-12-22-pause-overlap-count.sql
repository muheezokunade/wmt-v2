-- PAUSE-OVERLAP (#664): how many pairs of live pauses share a day, for one member in one Space.
-- Read-only, one number. Run it before 20270221935000_pause_overlap.sql, which stops if this isn't 0.
begin transaction read only;
select count(*) as overlapping_live_pauses
  from public.pauses a
  join public.pauses b on b.space_id = a.space_id and b.user_id = a.user_id and b.id > a.id
   and daterange(a.start_day, a.end_day, '[]') && daterange(b.start_day, b.end_day, '[]')
 where a.cancelled_at is null and b.cancelled_at is null;
rollback;
