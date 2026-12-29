-- OWN-PRAYERS (Reviewer, #830 28 Dec 15:57): how many active members have an action of their own that only repeats one of
-- the five daily prayers ("Pray Fajr"), running on 1 January or later. From Friday WMT asks for the five itself, so each one
-- asks for the same prayer twice and counts twice in the member's own 80%. COUNTS ONLY, so the output can go in a public
-- log: members, actions, and how many of those actions are a MUST, in two parts. "January, already set": actions in a
-- January goal running on the 1st or later. "December, may be carried over": actions in force today under a December goal
-- that isn't in January yet (many carry December over, or set January on Wednesday night). Never in both.
-- Who and which: own-prayers.private.sql, never in a public log. What to do about them is for Muheez and each member:
-- this changes nothing.
-- Read-only: functions in pg_temp, then a read-only transaction with a 30-second limit. Nothing here reads or shows
-- excused days, ticks, day results, dates or status. The rule and its test: scripts/own-prayers/.
-- Run as a one-off (scripts/oneoff/own-prayers.sql, no variables needed). By hand: -v from=YYYY-MM-DD (default 2027-01-01)
-- and -v today=YYYY-MM-DD (default today in Lagos, by the rules' clock).
\set ON_ERROR_STOP 1
\set QUIET 1
\pset tuples_only on
\pset format unaligned
\if :{?from}
\else
  \set from 2027-01-01
\endif
\if :{?today}
\else
  \set today ''
\endif
\ir ../own-prayers/checks.sql
begin transaction read only;
set local statement_timeout = '30s';
select coalesce(nullif(:'today', ''), ((private.rules_now() at time zone 'Africa/Lagos')::date)::text) as today \gset
select 'OWN-PRAYERS ' || to_char(now() at time zone 'Africa/Lagos', 'YYYY-MM-DD HH24:MI') || ' Lagos, from ' || :'from' || ', today ' || :'today';
select line from pg_temp.own_prayers_counts(:'from'::date, :'today'::date) line;
commit;
