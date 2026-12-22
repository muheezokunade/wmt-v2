-- public.save_weekly_review(p_space uuid, p_week date, p_aims jsonb, p_reflection text)
-- Can run it: authenticated, service_role
-- Migrations that create or patch it:
--   20270221560000_gwr_weekly_review.sql

CREATE OR REPLACE FUNCTION public.save_weekly_review(p_space uuid, p_week date, p_aims jsonb, p_reflection text)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_user uuid := private.current_user_id();
  v_aims jsonb := coalesce(p_aims, '[]'::jsonb);
  v_week date;
begin
  if v_user is null then raise exception 'not_signed_in' using errcode = '42501'; end if;
  if not private.is_member(p_space) then raise exception 'not_allowed' using errcode = '42501'; end if;
  if not coalesce((select weekly_review from public.space_settings where space_id = p_space), false) then
    raise exception 'weekly_review_off' using errcode = 'P0001';
  end if;
  v_week := private.weekly_review_week(p_space, v_user);
  if v_week is null or v_week <> p_week then raise exception 'not_open' using errcode = 'P0001'; end if;
  -- Aims: 1 to 7 days, for her own goals of that week, at most one each.
  if jsonb_typeof(v_aims) <> 'array' or jsonb_array_length(v_aims) > 20
     or exists (select 1 from jsonb_array_elements(v_aims) a
                 where jsonb_typeof(a -> 'days') is distinct from 'number'
                    or (a ->> 'days')::numeric not in (1, 2, 3, 4, 5, 6, 7)
                    or not exists (select 1 from public.goals g where g.id::text = a ->> 'goal_id' and g.space_id = p_space and g.owner_id = v_user
                                     and g.month in (date_trunc('month', v_week)::date, date_trunc('month', v_week + 6)::date)))
     or (select count(distinct a ->> 'goal_id') from jsonb_array_elements(v_aims) a) <> jsonb_array_length(v_aims) then
    raise exception 'bad_aim' using errcode = 'P0001';
  end if;
  insert into public.weekly_reviews (space_id, user_id, week, aims, reflection, saved_at)
  values (p_space, v_user, v_week,
          (select coalesce(jsonb_agg(jsonb_build_object('goal_id', a ->> 'goal_id', 'days', (a ->> 'days')::int)), '[]') from jsonb_array_elements(v_aims) a),
          nullif(left(btrim(p_reflection), 500), ''), private.rules_now())
  on conflict (space_id, user_id, week) do update
    set aims = excluded.aims, reflection = excluded.reflection, saved_at = excluded.saved_at;
  return private.award_xp(p_space, v_user, 'weekly_review', 'weekly-review:' || v_week, private.member_date(p_space, v_user));
end;
$function$;
