-- What each made-up member has, owes and has ticked, kept before the undo and compared after it, at the same moment.
-- psql -v stage=before (keeps it) or -v stage=after (compares, and prints only what differs).
create function pg_temp.state() returns table (who text, what text, value text) language sql as $$
  select right(m.user_id::text, 2), 'fee and owes', pg_temp.owes(right(m.user_id::text, 2)) from public.memberships m where m.space_id = pg_temp.s()
  union all
  select right(m.user_id::text, 2), 'ticks', (select count(*) filter (where d.done)::text || ' ticked of ' || count(*) from public.task_days d where d.space_id = pg_temp.s() and d.owner_id = m.user_id)
    from public.memberships m where m.space_id = pg_temp.s()
  union all
  select right(r.user_id::text, 2), 'day ' || r.day, r.status || ' ' || r.tasks_done || '/' || r.tasks_total || ' ' || r.pct || '%' || case when r.must_missed then ' must' else '' end
    from public.day_results r where r.space_id = pg_temp.s() and r.day >= '2026-12-28'
  union all
  select right(p.user_id::text, 2), 'pause ' || p.start_day || ' to ' || p.end_day, case when p.cancelled_at is null then 'on' else 'cancelled' end
    from public.pauses p where p.space_id = pg_temp.s()
  union all
  select right(c.user_id::text, 2), 'rules ' || c.version, 'accepted' from public.covenant_acceptances c where c.space_id = pg_temp.s()
  union all
  select 'coach', 'reports kept', count(*)::text from public.coach_reports $$;
\if :{?stage}
\else
  \set stage before
\endif
select :'stage' = 'before' as keeping \gset
\if :keeping
drop table if exists life.before;
create table life.before as select * from pg_temp.state();
select 'kept: ' || count(*) || ' lines' from life.before;
\else
select 'after the undo, lines that differ: ' || count(*) from (select * from life.before except select * from pg_temp.state() union all select * from pg_temp.state() except select * from life.before) d;
select '  before: ' || b.who || ' · ' || b.what || ' · ' || b.value from (select * from life.before except select * from pg_temp.state()) b
union all
select '  after:  ' || a.who || ' · ' || a.what || ' · ' || a.value from (select * from pg_temp.state() except select * from life.before) a order by 1;
\endif
