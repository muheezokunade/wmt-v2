-- AP-05 (#279): the slowest queries on staging since pg_stat_statements last started counting. Reads only.
-- The run's log is public, so a query's text is never returned: only our own function's or table's name, found in the
-- catalog, or "other". Migrations, backups and dumps run as postgres and are counted as jobs, not as the app.
begin read only;
set local statement_timeout = '20s';
set local search_path = extensions, public;
with s as (
  select st.queryid, r.rolname in ('authenticator', 'authenticated', 'anon', 'service_role') as app, st.query,
         st.calls, st.total_exec_time as total_ms, st.mean_exec_time as mean_ms, st.max_exec_time as max_ms
    from pg_stat_statements st
    join pg_roles r on r.oid = st.userid
   where st.dbid = (select oid from pg_database where datname = current_database())
     and st.query !~* '^\s*(copy|begin|commit|rollback|set|reset|show|deallocate|discard|listen|fetch|close|declare|explain|vacuum|analyze|create|alter|drop|grant|revoke|comment|do)\M'
), slow as (
  -- The slowest on average, and the ones that take the most time altogether.
  (select * from s where calls >= 20 order by mean_ms desc limit 15)
  union
  (select * from s order by total_ms desc limit 15)
)
select json_build_object(
  'since', (select stats_reset from pg_stat_statements_info),
  'statements', (select count(*) from s),
  'total_ms', (select coalesce(sum(total_ms), 0) from s),
  'rows', coalesce((select json_agg(json_build_object(
      'name', coalesce(n.name, 'other'), 'kind', coalesce(n.kind, 'other'), 'app', q.app, 'calls', q.calls,
      'total_ms', round(q.total_ms::numeric, 1), 'mean_ms', round(q.mean_ms::numeric, 1), 'max_ms', round(q.max_ms::numeric, 1))
      order by q.mean_ms desc) from slow q
    left join lateral (
      select c.kind, c.name
        from regexp_matches(q.query, '"?(public|private)"?\s*\.\s*"?([a-z_][a-z0-9_]*)"?\s*(\()?', 'gi') with ordinality m (part, n)
        join lateral (
          select 'function' as kind, p.proname::text as name from pg_proc p
           where m.part[3] is not null and p.proname = m.part[2] and p.pronamespace = to_regnamespace(lower(m.part[1]))
          union all
          select 'table', t.relname::text from pg_class t
           where m.part[3] is null and t.relname = m.part[2] and t.relnamespace = to_regnamespace(lower(m.part[1])) and t.relkind in ('r', 'v', 'm', 'p')
        ) c on true
       order by c.kind, m.n limit 1
    ) n on true), '[]'::json)
);
commit;
