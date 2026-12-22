-- public.log_quran_hifdh(p_space uuid, p_id uuid, p_day date, p_portion text, p_units integer, p_unit text, p_firmness integer, p_revises uuid)
-- Can run it: authenticated, service_role
-- Migrations that create or patch it:
--   20270101090000_quran_circle.sql

CREATE OR REPLACE FUNCTION public.log_quran_hifdh(p_space uuid, p_id uuid, p_day date, p_portion text, p_units integer, p_unit text, p_firmness integer, p_revises uuid DEFAULT NULL::uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  u uuid := private.current_user_id();
  v_day date := private.quran_day(p_space,u);
  original public.quran_hifdh_logs;
  v_focus text;
begin
  if not private.can_use_quran(p_space) then raise exception 'quran_not_available' using errcode = '42501'; end if;
  if p_day is null or p_day not between v_day - 30 and v_day then raise exception 'quran_log_date' using errcode = '22023'; end if;
  if p_revises is not null then
    select * into original from public.quran_hifdh_logs h
      where h.space_id = p_space and h.user_id = u and h.id = p_revises and h.revises is null and h.day <= p_day;
    if not found then raise exception 'portion_not_available' using errcode = '42501'; end if;
    p_portion := original.portion;
    p_unit := original.unit;
    p_units := original.units;
  end if;
  select focus into v_focus from public.quran_profiles where space_id = p_space and user_id = u;
  insert into public.quran_hifdh_logs (id,space_id,user_id,day,portion,units,unit,firmness,revises,focus)
  values (p_id,p_space,u,p_day,btrim(p_portion),p_units,btrim(p_unit),p_firmness,p_revises,coalesce(original.focus,v_focus,''))
  on conflict (id) do nothing;
end $function$;
