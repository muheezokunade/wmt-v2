-- F-14: retention for files in R2 (01 Engineering Design 9).
--   Voice notes: deleted 90 days after upload unless the owner starred them (set by F-07).
--   Donation proofs: deleted 90 days after an admin confirms them; A-01 sets retention_until
--   with private.set_file_retention_from_confirmation() when it confirms.
--
-- The nightly job (scripts/retention/run.sh) asks for what is due, deletes those objects from
-- R2, then deletes the rows here. Each deleted row leaves a line in the audit log.
-- None of these functions are callable through the API: only the database owner runs them.

create function private.files_due_for_deletion(p_limit integer default 500)
returns table (id uuid, space_id uuid, r2_key text, kind text, retention_until timestamptz)
language sql
stable
set search_path = ''
as $$
  select f.id, f.space_id, f.r2_key, f.kind, f.retention_until
    from public.files f
   where f.retention_until is not null
     and f.retention_until <= now()
     and not (f.starred and f.kind <> 'donation_proof')   -- starred voice notes are kept
   order by f.retention_until
   limit greatest(1, least(p_limit, 5000))
$$;

-- Deletes the rows for objects already removed from R2. Re-checks that each is still due, so a
-- note starred after the list was read is kept. Returns the ids actually deleted.
create function private.delete_expired_files(p_ids uuid[])
returns setof uuid
language plpgsql
set search_path = ''
as $$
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
$$;

-- For A-01: a confirmed donation proof is kept 90 days from confirmation.
create function private.set_file_retention_from_confirmation(p_file_id uuid, p_confirmed_at timestamptz default now())
returns void
language sql
set search_path = ''
as $$
  update public.files
     set retention_until = p_confirmed_at + interval '90 days'
   where id = p_file_id and kind = 'donation_proof'
$$;

revoke execute on function
  private.files_due_for_deletion(integer),
  private.delete_expired_files(uuid[]),
  private.set_file_retention_from_confirmation(uuid, timestamptz)
from public, anon, authenticated;
