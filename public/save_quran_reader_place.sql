-- public.save_quran_reader_place(p_space uuid, p_page integer, p_ayah text)
-- Can run it: authenticated, service_role
-- Migrations that create or patch it:
--   20270221091000_quran_reader_place.sql

CREATE OR REPLACE FUNCTION public.save_quran_reader_place(p_space uuid, p_page integer, p_ayah text DEFAULT NULL::text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare u uuid := private.current_user_id();
begin
  if not private.can_use_quran(p_space) then raise exception 'quran_not_available' using errcode = '42501'; end if;
  if p_page is null or p_page not between 1 and 604
     or (p_ayah is not null and not private.valid_quran_reader_ayah(p_ayah))
  then raise exception 'invalid_quran_reader_place' using errcode = '22023'; end if;

  insert into public.quran_profiles as p (space_id, user_id, reader_page, reader_ayah)
  values (p_space, u, p_page, p_ayah)
  on conflict (space_id, user_id) do update set reader_page = excluded.reader_page, reader_ayah = excluded.reader_ayah
  where (p.reader_page, p.reader_ayah) is distinct from (excluded.reader_page, excluded.reader_ayah);
end $function$;
