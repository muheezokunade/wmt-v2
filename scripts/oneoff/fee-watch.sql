-- FEE-WATCH (Reviewer, #830 28 Dec 14:45): every morning from 1 to 16 January, whether the fees did what the rules say,
-- for the real members. COUNTS ONLY, so its output can go in a public log: one line per kind, then "0 to look at" or the
-- total. The names behind a count that isn't 0: fee-watch.private.sql, never in a public log.
-- Read-only: it makes only functions in pg_temp, then reads in a read-only transaction with a 30-second limit.
-- Run as a one-off (scripts/oneoff/fee-watch.sql, no variables needed). By hand you may add -v from=YYYY-MM-DD and -v same_from=...
--   from: the watch's first day (default 1 January, Lagos midnight); same_from: when SAME-DATE (20270222996500) went live
--   (default 23:10 Lagos on Wednesday 30 December). The checks themselves: scripts/fee-watch/checks.sql; their test is beside them.
\set ON_ERROR_STOP 1
\set QUIET 1
\pset tuples_only on
\pset format unaligned
\if :{?from}
\else
  \set from 2027-01-01
\endif
\if :{?same_from}
\else
  \set same_from '2026-12-30 22:10+00'
\endif
\ir ../fee-watch/checks.sql
begin transaction read only;
set local statement_timeout = '30s';
select 'FEE-WATCH ' || to_char(private.rules_now() at time zone 'Africa/Lagos', 'YYYY-MM-DD HH24:MI') || ' Lagos, from ' || :'from';
select pg_temp.fee_watch_looked(private.rules_now(), (:'from'::date)::timestamp at time zone 'Africa/Lagos');
with found as (select * from pg_temp.fee_watch(private.rules_now(), (:'from'::date)::timestamp at time zone 'Africa/Lagos', :'same_from'::timestamptz))
select k || ': ' || (select count(*) from found f where f.kind = k) from pg_temp.fee_watch_kinds() k
union all
select case when (select count(*) from found) = 0 then '0 to look at' else (select count(*) from found) || ' to look at' end;
commit;
