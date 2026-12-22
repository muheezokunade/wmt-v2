-- public.discard_pause_photo(p_file uuid)
-- Can run it: authenticated, service_role
-- Migrations that create or patch it:
--   20270221960000_pause_followups.sql
--   20270222000000_action_requests.sql

CREATE OR REPLACE FUNCTION public.discard_pause_photo(p_file uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_user uuid := private.current_user_id();
begin
  if v_user is null then raise exception 'not_signed_in' using errcode = '42501'; end if;
  update public.files f set removed_at = now(), retention_until = now()
   where f.id = p_file and f.owner_id = v_user and f.kind = 'pause_photo' and f.removed_at is null
     and not exists (select 1 from public.pause_requests r where r.photo_file_id = f.id)
     and not exists (select 1 from public.action_requests r where r.photo_file_id = f.id);
end;
$function$;
