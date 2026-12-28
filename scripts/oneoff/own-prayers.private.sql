-- OWN-PRAYERS, PRIVATE: the members and the actions behind own-prayers.sql's counts, under the same two headings
-- ("January, already set" and "December, may be carried over"): the member, their Space, the action's name as they typed
-- it, and whether it's a MUST. "0 found" under a heading with none. Never in a public log or on the board:
-- run it where only the Reviewer reads it. Nothing about excused days, ticks, dates or status, here either.
-- Same variables, same read-only transaction and limit.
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
with a as (select 1 as part, f.* from pg_temp.own_prayers(:'from'::date) f
           union all select 2, c.* from pg_temp.own_prayers_carry(:'from'::date, :'today'::date) c)
select line from (
  select part, n, '' as k, line from pg_temp.own_prayers_count_rows(:'from'::date, :'today'::date)
  union all
  select a.part, 4, coalesce(s.slug, '') || ' ' || coalesce(p.first_name, '') || ' ' || coalesce(u.email, '') || ' ' || a.title,
         '  ' || coalesce(p.first_name, '?') || ' · ' || coalesce(u.email, '?') || ' · ' || coalesce(s.slug, '?') || ' · ' || a.title
         || case when a.must then ' · MUST' else '' end
    from a
    left join public.profiles p on p.id = a.user_id
    left join auth.users u on u.id = a.user_id
    left join public.spaces s on s.id = a.space_id
  union all
  select x.part, 4, '', '  0 found' from (values (1), (2)) x (part) where not exists (select 1 from a where a.part = x.part)) r
 order by part, n, k;
commit;
