-- OWN-PRAYERS, PRIVATE: the members and the actions behind own-prayers.sql's counts: the member, their Space, the action's
-- name as they typed it, and whether it's a MUST. Then "0 found" if there are none. Never in a public log or on the board:
-- run it where only the Reviewer reads it. Nothing about excused days, ticks, dates or status, here either.
-- Same variable, same read-only transaction and limit.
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
select coalesce(p.first_name, '?') || ' · ' || coalesce(u.email, '?') || ' · ' || coalesce(s.slug, '?') || ' · ' || f.title
       || case when f.must then ' · MUST' else '' end
  from pg_temp.own_prayers(:'from'::date) f
  left join public.profiles p on p.id = f.user_id
  left join auth.users u on u.id = f.user_id
  left join public.spaces s on s.id = f.space_id
 order by s.slug, p.first_name, u.email, f.title;
select '0 found' where not exists (select 1 from pg_temp.own_prayers(:'from'::date));
commit;
