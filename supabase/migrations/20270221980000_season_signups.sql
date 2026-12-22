-- JOIN-SWITCH (Muheez, 22 Dec): sign-ups on /join/2027 open at launch (30 December), not before. The switch is live:
-- space_settings.open_seasons, which register_website_season already checks, so nothing gets past it (an old tab, an old
-- Worker). This adds the two missing halves: the page can ask, and WMT's owner can change it from the app.
-- Nothing is opened or closed by this migration, and no saved sign-up is touched.

-- What the public pages ask. The same rule as register_website_season: exactly one active Space has the season open.
create function public.season_open(p_season text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select count(*) = 1
    from public.spaces sp join public.space_settings ss on ss.space_id = sp.id
   where sp.status = 'active' and p_season = any (ss.open_seasons)
$$;
revoke execute on function public.season_open(text) from public;
grant execute on function public.season_open(text) to anon, authenticated, service_role;

-- Opens or closes a season for WMT's own Space, logged. For set_season_open and the Go live workflow.
create function private.put_season_open(p_season text, p_open boolean, p_actor uuid)
returns boolean
language plpgsql
set search_path = ''
as $$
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
$$;
revoke execute on function private.put_season_open(text, boolean, uuid) from public, anon, authenticated;

-- WMT's owner, after the second sign-in step.
create function public.set_season_open(p_season text, p_open boolean)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not private.is_platform_operator() then raise exception 'not_allowed' using errcode = '42501'; end if;
  return private.put_season_open(p_season, p_open, private.current_user_id());
end;
$$;
revoke execute on function public.set_season_open(text, boolean) from public, anon;
grant execute on function public.set_season_open(text, boolean) to authenticated;
