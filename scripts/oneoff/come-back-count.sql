-- COME-BACK's count (Reviewer, #830 28 Dec 23:38): of the missed days in WMT in a window, how many were followed by
-- another missed day the next day, and the same by member. Read-only, counts only, no names. Run it before COME-BACK goes
-- live and again after, over windows of the same length. By hand: -v from=YYYY-MM-DD -v to=YYYY-MM-DD (the missed days'
-- dates; default 19 to 28 December 2026, where the Reviewer counted 21 of 50).
\set ON_ERROR_STOP 1
\set QUIET 1
\pset tuples_only on
\pset format unaligned
\if :{?from}
\else
  \set from 2026-12-19
\endif
\if :{?to}
\else
  \set to 2026-12-28
\endif
begin transaction read only;
set local statement_timeout = '30s';
with m as (
  select r.user_id, r.day, n.status as next_status
    from public.day_results r join public.spaces s on s.id = r.space_id and s.slug = 'wmt'
    left join public.day_results n on n.space_id = r.space_id and n.user_id = r.user_id and n.day = r.day + 1
   where r.status = 'missed' and r.day between :'from'::date and :'to'::date
)
select 'COME-BACK count ' || :'from' || ' to ' || :'to' || ' · missed days: ' || count(*)
       || ' · the next day closed: ' || count(next_status)
       || ' · missed again the next day: ' || count(*) filter (where next_status = 'missed')
       || ' · members who missed: ' || count(distinct user_id)
       || ' · of them, missed again the next day at least once: ' || count(distinct user_id) filter (where next_status = 'missed')
  from m;
commit;
