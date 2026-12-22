-- private.put_season_open(p_season text, p_open boolean, p_actor uuid)
-- Can run it: only other database functions
-- Migrations that create or patch it:
--   20270221980000_season_signups.sql

CREATE OR REPLACE FUNCTION private.put_season_open(p_season text, p_open boolean, p_actor uuid)
 RETURNS boolean
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare v_space uuid; v_was text[];
begin
  if p_open is null or p_season is null or p_season !~ '^20[0-9]{2}$' then raise exception 'bad_season' using errcode = '22023'; end if;
  select ss.space_id, ss.open_seasons into v_space, v_was
    from public.space_settings ss join public.spaces sp on sp.id = ss.space_id where sp.slug = 'wmt' for update of ss;
  if v_space is null then raise exception 'no_space' using errcode = 'P0002'; end if;
  if (p_season = any (v_was)) is distinct from p_open then
    update public.space_settings
       set open_seasons = case when p_open then array_append(v_was, p_season) else array_remove(v_was, p_season) end
     where space_id = v_space;
    insert into public.audit_log (space_id, actor_id, action, target_table, target_id, details)
    values (v_space, p_actor, case when p_open then 'season.opened' else 'season.closed' end, 'space_settings', v_space, jsonb_build_object('season', p_season));
  end if;
  -- Say so if it still isn't open (WMT is paused, or another Space has the season).
  if p_open and not public.season_open(p_season) then raise exception 'season_unavailable' using errcode = 'P0001'; end if;
  return p_open;
end;
$function$;
