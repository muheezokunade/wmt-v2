-- public.save_quran_revision_ayah(p_space uuid, p_ayah text, p_page integer)
-- Can run it: authenticated, service_role
-- Migrations that create or patch it:
--   20270220091000_quran_ayahs.sql

CREATE OR REPLACE FUNCTION public.save_quran_revision_ayah(p_space uuid, p_ayah text, p_page integer)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare u uuid := private.current_user_id();
begin
  if not private.can_use_quran(p_space) then raise exception 'quran_not_available' using errcode = '42501'; end if;
  if p_ayah is null or p_ayah !~ '^[1-9][0-9]{0,2}:[1-9][0-9]{0,2}$' or p_page is null or p_page not between 1 and 604 then
    raise exception 'invalid_quran_ayah' using errcode = '22023';
  end if;
  if split_part(p_ayah, ':', 1)::integer > 114 or split_part(p_ayah, ':', 2)::integer > 286 then
    raise exception 'invalid_quran_ayah' using errcode = '22023';
  end if;
  insert into public.quran_revision_ayahs (space_id, user_id, ayah_key, page) values (p_space, u, p_ayah, p_page)
  on conflict (space_id, user_id, ayah_key) do nothing;
end $function$;
