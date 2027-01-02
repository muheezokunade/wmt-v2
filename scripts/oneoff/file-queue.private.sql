-- Read only, its output encrypted to the Reviewer (.private.sql), from Saturday 2 January. The file queue for the owner: how many
-- files are due now and how many are kept, by kind. Counts, dates and sizes only.
begin transaction read only;
set local statement_timeout = '30s';
select f.kind,
       case when f.retention_until is null then 'no date'
            when f.retention_until <= now() and f.starred and f.kind <> 'donation_proof' then 'past its date, starred'
            when f.retention_until <= now() then 'due now' else 'later' end as state,
       f.removed_at is not null as taken_down, f.stored_at is not null as stored, count(*) as files,
       min(f.created_at)::date as oldest_made, max(f.created_at)::date as newest_made,
       min(f.retention_until)::date as first_date, max(f.retention_until)::date as last_date, pg_size_pretty(sum(f.size_bytes)) as size
  from public.files f group by 1, 2, 3, 4 order by 2, 1, 3, 4;
select f.kind, f.created_at::date as made, f.retention_until::date as due, f.removed_at is not null as taken_down, f.stored_at is not null as stored
  from public.files f where f.retention_until <= now() and not (f.starred and f.kind <> 'donation_proof') order by f.retention_until limit 200;
commit;
