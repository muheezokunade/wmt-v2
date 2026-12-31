-- UNDO-WEDNESDAY, the days closed again (the page's AFTER, 3): every WMT day from 1 January that closed missed is closed
-- again by the old rule, oldest first, in one transaction. Only after the Solah part is undone (it refuses before), and
-- only with Muheez. A day the old rule also misses stays missed and asks nothing new; a day it meets (every prayer but
-- one ticked, say, 7 of 8) becomes met, and the notes and pledge it asked are cancelled. A day a member couldn't tick,
-- because they owed notes, stays missed: that can't be given back (the page's WHAT CAN'T COME BACK).
-- Prints counts only: how many days, and how many went from missed to each status; how many open items were cancelled.
\set ON_ERROR_STOP 1
\set QUIET 1
\pset tuples_only on
\pset format unaligned
begin;
set local statement_timeout = '300s';
do $$ begin
  if to_regprocedure('private.prayers_apart_on(uuid, date)') is not null then
    raise exception 'UNDO-WEDNESDAY recount: the Solah rule is still in; undo it first (undo-wednesday-solah.sql or -everything.sql). Nothing was changed.';
  end if;
end $$;
create temp table recount on commit drop as
select r.space_id, r.user_id, r.day from public.day_results r join public.spaces s on s.id = r.space_id
 where s.slug = 'wmt' and r.day >= date '2027-01-01' and r.status = 'missed';
create temp table items_before on commit drop as
select i.id from public.miss_items i join recount c on c.space_id = i.space_id and c.user_id = i.member_id and c.day = i.day where i.status <> 'void';
do $$ declare r record; begin
  for r in select * from recount order by day, user_id loop perform private.close_member_day(r.space_id, r.user_id, r.day); end loop;
end $$;
select 'UNDO-WEDNESDAY recount ' || to_char(now() at time zone 'Africa/Lagos', 'YYYY-MM-DD HH24:MI') || ' Lagos · days closed again: ' || count(*) from recount;
select 'missed -> ' || coalesce(r.status::text, 'no result') || ': ' || count(*)
  from recount c left join public.day_results r on r.space_id = c.space_id and r.user_id = c.user_id and r.day = c.day
 group by r.status order by 1;
select 'open notes and pledges cancelled: ' || count(*) from items_before b join public.miss_items i on i.id = b.id where i.status = 'void';
commit;
