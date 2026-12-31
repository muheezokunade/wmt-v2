-- UNDO-WEDNESDAY, the counts after it (the page's AFTER, 2 and 3). Read-only, counts only: whether the Solah rule is still
-- in; how many members accepted the rules as '2027-01' only and haven't finished Welcome (they'll be asked to press
-- "I commit" again); and WMT's days from 1 January by how they closed, with how many closed missed, day by day. Those are
-- what undo-wednesday-recount.sql would close again.
\set ON_ERROR_STOP 1
\set QUIET 1
\pset tuples_only on
\pset format unaligned
begin transaction read only;
set local statement_timeout = '30s';
select 'UNDO-WEDNESDAY counts ' || to_char(now() at time zone 'Africa/Lagos', 'YYYY-MM-DD HH24:MI') || ' Lagos · the Solah rule is '
       || case when to_regprocedure('private.prayers_apart_on(uuid, date)') is not null then 'still in' else 'undone' end;
select 'rules ''2027-01'' only, Welcome not finished: ' || count(*)
  from public.covenant_acceptances a join public.onboarding o on o.space_id = a.space_id and o.user_id = a.user_id
 where a.version = '2027-01' and o.completed_at is null
   and not exists (select 1 from public.covenant_acceptances b where b.space_id = a.space_id and b.user_id = a.user_id and b.version <> '2027-01');
select 'rules ''2027-01'' only, no Welcome row yet: ' || count(*)
  from public.covenant_acceptances a
 where a.version = '2027-01' and not exists (select 1 from public.onboarding o where o.space_id = a.space_id and o.user_id = a.user_id)
   and not exists (select 1 from public.covenant_acceptances b where b.space_id = a.space_id and b.user_id = a.user_id and b.version <> '2027-01');
select 'WMT days from 1 January: ' || coalesce(string_agg(to_char(x.day, 'DD Mon') || ' ' || x.line, '; ' order by x.day), 'none closed yet')
  from (select r.day, string_agg(r.status::text || ' ' || r.n, ', ' order by r.status::text) as line
          from (select r.day, r.status, count(*) as n from public.day_results r join public.spaces s on s.id = r.space_id
                 where s.slug = 'wmt' and r.day >= date '2027-01-01' group by 1, 2) r group by r.day) x;
select 'closed missed from 1 January (what the recount would close again): ' || count(*)
  from public.day_results r join public.spaces s on s.id = r.space_id where s.slug = 'wmt' and r.day >= date '2027-01-01' and r.status = 'missed';
commit;
