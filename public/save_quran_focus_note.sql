-- public.save_quran_focus_note(p_space uuid, p_ayah text, p_body text)
-- Can run it: authenticated, service_role
-- Migrations that create or patch it:
--   20270221090000_quran_focus.sql

CREATE OR REPLACE FUNCTION public.save_quran_focus_note(p_space uuid, p_ayah text, p_body text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare u uuid := private.current_user_id();
begin
  if not private.can_use_quran(p_space) then raise exception 'quran_not_available' using errcode = '42501'; end if;
  insert into public.quran_focus_notes (space_id, user_id, ayah, body, updated_at)
  values (p_space, u, p_ayah, btrim(p_body), private.rules_now())
  on conflict (space_id, user_id, ayah) do update set body = excluded.body, updated_at = excluded.updated_at;
end $function$;
