-- WAITING-PAUSES (Reviewer, #830 28 Dec 15:57): how many pause requests are still waiting for an admin's answer. One
-- approved after midnight on Thursday is made under the new fee rule, so this should be 0 by then. ONE NUMBER, so the
-- output can go in a public log. Who, which days and when: waiting-pauses.private.sql, never in a public log.
-- Read-only: functions in pg_temp, then a read-only transaction with a 30-second limit. It answers nothing: that's for admins.
-- Run as a one-off (scripts/oneoff/waiting-pauses.sql, no variables).
\set ON_ERROR_STOP 1
\set QUIET 1
\pset tuples_only on
\pset format unaligned
\ir ../waiting-pauses/checks.sql
begin transaction read only;
set local statement_timeout = '30s';
select 'WAITING-PAUSES ' || to_char(now() at time zone 'Africa/Lagos', 'YYYY-MM-DD HH24:MI') || ' Lagos';
select 'waiting: ' || count(*) from pg_temp.waiting_pauses();
commit;
