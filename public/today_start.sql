-- public.today_start(p_space uuid, p_slug text)
-- Can run it: authenticated, service_role
-- Migrations that create or patch it:
--   20270221940000_today_start.sql

CREATE OR REPLACE FUNCTION public.today_start(p_space uuid DEFAULT NULL::uuid, p_slug text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE
 SET search_path TO ''
AS $function$
declare
  v_user uuid := private.current_user_id();
  v_spaces jsonb;
  v_space jsonb;
  v_id uuid;
  v_day jsonb;
  v_out jsonb;
begin
  if v_user is null then raise exception 'not_signed_in' using errcode = '42501'; end if;

  select coalesce(jsonb_agg(jsonb_build_object('id', s.id, 'slug', s.slug, 'name', s.name, 'status', s.status, 'role', m.role)
                            order by m.created_at), '[]'::jsonb)
    into v_spaces
    from public.memberships m
    join public.spaces s on s.id = m.space_id
   where m.user_id = v_user and m.status = 'active';

  if p_slug is not null then
    select e into v_space from jsonb_array_elements(v_spaces) e where e ->> 'slug' = p_slug;
  else
    select e into v_space from jsonb_array_elements(v_spaces) with ordinality as x(e, n)
     order by (e ->> 'id' = p_space::text) desc nulls last, n limit 1;
  end if;

  v_out := jsonb_build_object(
    'spaces', v_spaces,
    'space_id', v_space ->> 'id',
    'profile', (select to_jsonb(x) from (
        select p.id, p.first_name, p.gender, p.time_zone, p.time_zone_next, p.time_zone_from, p.time_zone_changed_at,
               p.prayer_city, p.prayer_country, p.prayer_method, p.adult_confirmed_at, p.family_visibility_at,
               p.deletion_requested_at, p.created_at
          from public.profiles p where p.id = v_user) x),
    'location', (select jsonb_build_object('lat', l.lat, 'lng', l.lng, 'label', l.label, 'tz', l.tz)
                   from public.prayer_locations l where l.user_id = v_user),
    'unread', (select count(*) from public.notifications n where n.read_at is null and n.send_after <= now()));

  -- No Space, or one that WMT has paused or closed (MT-05): the app shows that page, and there is no day to read.
  if v_space is null or v_space ->> 'status' <> 'active' then return v_out; end if;

  v_id := (v_space ->> 'id')::uuid;
  v_day := public.my_day(v_id);
  return v_out || jsonb_build_object(
    'onboarding', (select to_jsonb(o) from public.onboarding o where o.space_id = v_id and o.user_id = v_user),
    'day', v_day,
    'must_rule', (select st.non_negotiable_miss_is_missed_day is distinct from false
                    from public.space_settings st where st.space_id = v_id),
    'belt', public.my_belt(v_id),
    'overdue', (select coalesce(jsonb_agg(to_jsonb(i)), '[]'::jsonb) from public.my_overdue_items(v_id) i),
    -- GOAL-REF: the daily target under each action's name.
    'targets', (select coalesce(jsonb_object_agg(t.id, t.target), '{}'::jsonb) from public.tasks t
                 where t.target is not null
                   and t.id in (select (e ->> 'id')::uuid from jsonb_array_elements(v_day -> 'tasks') e
                                 where e ->> 'builtin' is null)));
end;
$function$;
