-- private.files_before_insert()
-- Can run it: anon, authenticated, service_role
-- Trigger: files_before_insert on files
-- Migrations that create or patch it:
--   20261202090000_files.sql

CREATE OR REPLACE FUNCTION private.files_before_insert()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
begin
  -- A member is always the owner of what they upload. With no signed-in user (the database
  -- owner, migrations, tests) the given owner stands; members cannot set owner_id at all.
  new.owner_id := coalesce(private.current_user_id(), new.owner_id);
  new.r2_key := new.space_id::text || '/' || new.kind || '/' || new.id::text;
  new.starred := false;
  -- Voice notes: 90 days unless starred. Donation proofs: 90 days after confirmation (set by A-01).
  new.retention_until := case when new.kind = 'donation_proof' then null else now() + interval '90 days' end;
  return new;
end;
$function$;
