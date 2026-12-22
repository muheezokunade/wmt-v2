-- private.delete_expired_files(p_ids uuid[])
-- Can run it: only other database functions
-- Migrations that create or patch it:
--   20261203090000_file_retention.sql

CREATE OR REPLACE FUNCTION private.delete_expired_files(p_ids uuid[])
 RETURNS SETOF uuid
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare
  v_row record;
begin
  for v_row in
    delete from public.files f
     where f.id = any (p_ids)
       and f.retention_until is not null
       and f.retention_until <= now()
       and not (f.starred and f.kind <> 'donation_proof')
    returning f.id, f.space_id, f.owner_id, f.kind, f.retention_until
  loop
    insert into public.audit_log (space_id, actor_id, action, target_table, target_id, details)
    values (v_row.space_id, null, 'file.retention_delete', 'files', v_row.id,
            jsonb_build_object('kind', v_row.kind, 'owner_id', v_row.owner_id, 'retention_until', v_row.retention_until));
    return next v_row.id;
  end loop;
end;
$function$;
