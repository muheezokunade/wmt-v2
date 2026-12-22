-- public.delete_voice_note(p_file uuid)
-- Can run it: authenticated, service_role
-- Migrations that create or patch it:
--   20270221420000_voice_notes_page.sql

CREATE OR REPLACE FUNCTION public.delete_voice_note(p_file uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_user uuid := private.current_user_id();
  f public.files;
begin
  select * into f from public.files where id = p_file and kind in ('reflection_note', 'buddy_note') for update;
  -- The same answer for a note that isn't there, one from another Space, and someone else's.
  if f.id is null or v_user is null or not private.is_member(f.space_id)
     or not (f.owner_id = v_user or (f.visibility = 'space' and private.has_role(f.space_id, '{owner,admin}'))) then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  if f.removed_at is not null then return; end if;
  update public.files set removed_at = now(), starred = false, retention_until = now() where id = f.id;
  update public.miss_items set file_id = null where file_id = f.id;
  insert into public.audit_log (space_id, actor_id, action, target_table, target_id, details)
  values (f.space_id, v_user, case when f.owner_id = v_user then 'voice_note.deleted' else 'voice_note.removed' end, 'files', f.id,
          jsonb_build_object('kind', f.kind, 'owner_id', f.owner_id));
end;
$function$;
