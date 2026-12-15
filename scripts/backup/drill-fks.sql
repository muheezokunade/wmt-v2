-- COPY used replica mode. Verify every non-null reference, including composite keys.
-- Generate only identifiers from the local catalog and never print a row.
select format('select %L where exists (select 1 from %s c where %s and not exists (select 1 from %s p where %s));',
              f.conname, f.conrelid::regclass,
              string_agg(format('c.%I is not null', a.attname), ' and '),
              f.confrelid::regclass,
              string_agg(format('p.%I = c.%I', b.attname, a.attname), ' and '))
from pg_constraint f
cross join lateral unnest(f.conkey, f.confkey) k(child, parent)
join pg_attribute a on a.attrelid=f.conrelid and a.attnum=k.child
join pg_attribute b on b.attrelid=f.confrelid and b.attnum=k.parent
where f.contype='f' and f.connamespace::regnamespace::text in
  ('public','private','auth','storage','migration','session_guard')
group by f.oid, f.conname, f.conrelid, f.confrelid
\gexec
