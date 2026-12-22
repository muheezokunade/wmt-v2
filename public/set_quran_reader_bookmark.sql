-- public.set_quran_reader_bookmark(p_space uuid, p_page integer, p_ayah text, p_saved boolean)
-- Can run it: authenticated, service_role
-- Migrations that create or patch it:
--   20270221091000_quran_reader_place.sql

CREATE OR REPLACE FUNCTION public.set_quran_reader_bookmark(p_space uuid, p_page integer, p_ayah text, p_saved boolean)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare u uuid := private.current_user_id();
begin
  if not private.can_use_quran(p_space) then raise exception 'quran_not_available' using errcode = '42501'; end if;
  if p_page is null or p_page not between 1 and 604 or not private.valid_quran_reader_ayah(p_ayah) or p_saved is null
  then raise exception 'invalid_quran_reader_bookmark' using errcode = '22023'; end if;

  if p_saved then
    insert into public.quran_profiles as p (space_id, user_id, reader_bookmarks)
    values (p_space, u, jsonb_build_object(p_ayah, p_page))
    on conflict (space_id, user_id) do update set reader_bookmarks = p.reader_bookmarks || excluded.reader_bookmarks;
  else
    update public.quran_profiles set reader_bookmarks = reader_bookmarks - p_ayah
    where space_id = p_space and user_id = u and reader_bookmarks ? p_ayah;
  end if;
end $function$;
