-- F-12 (#265): WMT-only assumptions in active product paths. The full list, with what was removed
-- and why the rest stays, is docs/security/f12-wmt-assumptions.md.
--
-- 1. Website season registration no longer looks up the Space by the slug 'wmt' or accepts only
--    the season '2027'. A Space opens seasons in its settings (open_seasons); a registration goes to
--    the one active Space that has that season open. Two Spaces with the same season open is
--    refused (season_unavailable) rather than guessed. WMT keeps 2027 open.
alter table public.space_settings add column open_seasons text[] not null default '{}'
  check (array_ndims(open_seasons) is null or array_ndims(open_seasons) = 1);
comment on column public.space_settings.open_seasons is
  'Seasons this Space takes public website registrations for (G-14). Set by the platform, not by owners.';
update public.space_settings ss set open_seasons = '{2027}'
  from public.spaces sp where sp.id = ss.space_id and sp.slug = 'wmt';   -- one-off: today's value, moved into data

create or replace function public.register_website_season(p_season text,p_name text,p_email text,p_whatsapp text,p_focus text[])
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_space uuid;
  v_email text := lower(btrim(p_email));
  v_name text := btrim(p_name);
begin
  select case when count(*) = 1 then min(sp.id::text)::uuid end into v_space
    from public.spaces sp join public.space_settings ss on ss.space_id = sp.id
   where sp.status = 'active' and p_season = any (ss.open_seasons);
  if v_space is null then
    raise exception 'season_unavailable' using errcode = '22023';
  end if;
  if v_name is null or length(v_name) not between 1 and 80
    or v_email is null or length(v_email) > 254 or v_email !~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$'
    or p_whatsapp is null or p_whatsapp !~ '^\+[1-9][0-9]{7,14}$'
    or coalesce(cardinality(p_focus),0) not between 1 and 10
    or array_ndims(p_focus) is distinct from 1
    or exists (select 1 from unnest(p_focus) v where v is null or v not in ('Pray on time','Qur’an','Fitness','Study','Career','Business','Finances','Family','Sleep','Character'))
    or (select count(distinct v) from unnest(p_focus) v) <> cardinality(p_focus)
  then raise exception 'invalid_registration' using errcode = '22023';
  end if;
  -- Public submitters get the same response whether or not an email has already registered.
  insert into public.website_registrations (space_id,season,first_name,email,whatsapp,focus)
  values (v_space,p_season,v_name,v_email,p_whatsapp,p_focus)
  on conflict (space_id,season,email) do nothing;
end $$;
-- Unchanged: only the rate-limited registration Worker (service role) may call it.
revoke execute on function public.register_website_season(text,text,text,text,text[]) from public, anon, authenticated;
grant execute on function public.register_website_season(text,text,text,text,text[]) to service_role;

-- 2. The year Wrapped counted XP and belts by their Lagos date. It now uses the member's own zone in
--    this Space (the same zone the day engine uses), so a Karachi or Los Angeles member's 31
--    December and 1 January land in the right year.
create or replace function public.wrapped(p_space uuid, p_year integer)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_user uuid := private.current_user_id();
  v_from date := make_date(p_year, 1, 1);
  v_to date := make_date(p_year, 12, 31);
  v_zone text;
  v_best integer;
  v_goals integer;
  v_hit integer;
  g record;
begin
  if v_user is null then raise exception 'not_signed_in' using errcode = '42501'; end if;
  if not private.is_member(p_space) then raise exception 'not_allowed' using errcode = '42501'; end if;
  v_zone := private.member_time_zone(p_space, v_user);

  -- The longest run of days on track (leave, free, paused and no-task days neither break nor add).
  select coalesce(max(run_len), 0) into v_best from (
    select count(*) as run_len from (
      select r.day, r.status,
             sum(case when r.status = 'missed' then 1 else 0 end) over (order by r.day) as breaks
        from public.day_results r
       where r.space_id = p_space and r.user_id = v_user and r.day between v_from and v_to) x
     where x.status in ('met', 'perfect')
     group by x.breaks) runs;

  v_goals := 0; v_hit := 0;
  for g in select id, month, target_value from public.goals
            where space_id = p_space and owner_id = v_user and month between v_from and v_to and dropped_from is null loop
    v_goals := v_goals + 1;
    if coalesce((select p.ticks from public.my_goal_progress(p_space, g.month) p where p.goal_id = g.id), 0) * 100 >= 80 * g.target_value then
      v_hit := v_hit + 1;
    end if;
  end loop;

  return jsonb_build_object(
    'year', p_year,
    'days_on_track', (select count(*) from public.day_results r where r.space_id = p_space and r.user_id = v_user
                       and r.day between v_from and v_to and r.status in ('met', 'perfect')),
    'days_counted', (select count(*) from public.day_results r where r.space_id = p_space and r.user_id = v_user
                      and r.day between v_from and v_to and r.status in ('met', 'perfect', 'missed')),
    'perfect_days', (select count(*) from public.day_results r where r.space_id = p_space and r.user_id = v_user
                      and r.day between v_from and v_to and r.status = 'perfect'),
    'best_streak', v_best,
    'xp', (select coalesce(sum(amount), 0) from public.xp_ledger x where x.space_id = p_space and x.user_id = v_user
            and coalesce(x.day, (x.created_at at time zone v_zone)::date) between v_from and v_to),
    'belts', coalesce((select jsonb_agg(b.belt order by b.rank) from public.member_belts b
                        where b.space_id = p_space and b.user_id = v_user and b.rank > 0
                          and (b.reached_at at time zone v_zone)::date between v_from and v_to), '[]'::jsonb),
    'goals_set', v_goals,
    'goals_hit', v_hit
  );
end;
$$;

revoke execute on function public.wrapped(uuid, integer) from public, anon;
grant execute on function public.wrapped(uuid, integer) to authenticated;
