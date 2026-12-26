-- OLD-COPY: every table's exact row count, "schema.table,count", one snapshot. Read on the source and on the restored copy.
-- Only names and counts: nothing from inside a row.
begin transaction isolation level repeatable read read only;
select format('%I.%I', n.nspname, c.relname),
       (xpath('/row/c/text()', query_to_xml(format('select count(*) as c from only %I.%I', n.nspname, c.relname), false, true, '')))[1]::text::bigint
  from pg_class c
  join pg_namespace n on n.oid = c.relnamespace
 where c.relkind in ('r', 'p')
   and n.nspname not in ('pg_catalog', 'information_schema', 'pg_toast')
   and n.nspname not like 'pg_temp%' and n.nspname not like 'pg_toast_temp%'
   -- An extension's own tables (cron.job, …) belong to the extension, not to the app: the restore's extension brings its own.
   and not exists (select 1 from pg_depend d where d.classid = 'pg_class'::regclass and d.objid = c.oid and d.deptype = 'e')
 order by 1;
commit;
