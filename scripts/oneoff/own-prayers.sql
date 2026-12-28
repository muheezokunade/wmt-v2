-- OWN-PRAYERS (Reviewer, #830 28 Dec 15:57): how many active members have an action of their own that only repeats one of
-- the five daily prayers ("Pray Fajr"), running on 1 January or later. From Friday WMT asks for the five itself, so each one
-- asks for the same prayer twice and counts twice in the member's own 80%. COUNTS ONLY, so the output can go in a public
-- log: members, actions, and how many of those actions are a MUST. Who and which: own-prayers.private.sql, never in a
-- public log. What to do about them is for Muheez and each member: this changes nothing.
-- Read-only: functions in pg_temp, then a read-only transaction with a 30-second limit. Nothing here reads or shows
-- excused days, ticks, day results, dates or status. The rule and its test: scripts/own-prayers/.
-- Run as a one-off (scripts/oneoff/own-prayers.sql, no variables needed). By hand: -v from=YYYY-MM-DD (default 2027-01-01).
\set ON_ERROR_STOP 1
\set QUIET 1
\pset tuples_only on
\pset format unaligned
\if :{?from}
\else
  \set from 2027-01-01
\endif
\ir ../own-prayers/checks.sql
begin transaction read only;
set local statement_timeout = '30s';
select 'OWN-PRAYERS ' || to_char(now() at time zone 'Africa/Lagos', 'YYYY-MM-DD HH24:MI') || ' Lagos, actions running from ' || :'from';
select line from pg_temp.own_prayers_counts(:'from'::date) line;
commit;
