-- FEE-WATCH, PRIVATE: what it looked at (with the numbers the public file leaves out), then the names behind any count
-- in fee-watch.sql that isn't 0, or "0 to look at". This file alone is enough for the morning. Never in a public log or on
-- the board: run it where only the Reviewer reads it. Same variables, same read-only transaction and limit.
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
  \set same_from '2026-12-30 23:30+00'
\endif
\ir ../fee-watch/checks.sql
begin transaction read only;
set local statement_timeout = '30s';
select 'FEE-WATCH ' || to_char(private.rules_now() at time zone 'Africa/Lagos', 'YYYY-MM-DD HH24:MI') || ' Lagos, from ' || :'from';
select pg_temp.fee_watch_looked(private.rules_now(), (:'from'::date)::timestamp at time zone 'Africa/Lagos');
select f.kind || ' · ' || coalesce(p.first_name, '?') || ' · ' || coalesce(u.email, '?') || ' · ' || coalesce(s.slug, '?') || ' · ' || f.detail
  from pg_temp.fee_watch(private.rules_now(), (:'from'::date)::timestamp at time zone 'Africa/Lagos', :'same_from'::timestamptz) f
  left join public.profiles p on p.id = f.user_id
  left join auth.users u on u.id = f.user_id
  left join public.spaces s on s.id = f.space_id
 order by f.kind, p.first_name;
select '0 to look at' where not exists (select 1 from pg_temp.fee_watch(private.rules_now(), (:'from'::date)::timestamp at time zone 'Africa/Lagos', :'same_from'::timestamptz));
commit;
