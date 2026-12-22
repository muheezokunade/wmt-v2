-- public.create_uploaded_file(p_id uuid, p_owner uuid, p_space uuid, p_kind text, p_mime text, p_size integer, p_seconds smallint, p_visibility text)
-- Can run it: service_role
-- Migrations that create or patch it:
--   20270221455000_aud02_files_by_worker.sql

CREATE OR REPLACE FUNCTION public.create_uploaded_file(p_id uuid, p_owner uuid, p_space uuid, p_kind text, p_mime text, p_size integer, p_seconds smallint, p_visibility text DEFAULT 'private'::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_row public.files;
begin
  if not exists (select 1 from public.memberships m
                  where m.space_id = p_space and m.user_id = p_owner and m.status = 'active') then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  insert into public.files (id, space_id, owner_id, kind, mime, size_bytes, duration_seconds, visibility, stored_at)
  values (p_id, p_space, p_owner, p_kind, p_mime, p_size, p_seconds, coalesce(p_visibility, 'private'), null)
  returning * into v_row;
  return jsonb_build_object('id', v_row.id, 'kind', v_row.kind, 'mime', v_row.mime, 'size_bytes', v_row.size_bytes,
                            'duration_seconds', v_row.duration_seconds, 'r2_key', v_row.r2_key, 'created_at', v_row.created_at);
end;
$function$;
