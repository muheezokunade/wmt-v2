-- public.weekly_review(p_space uuid)
-- Can run it: authenticated, service_role
-- Migrations that create or patch it:
--   20270221560000_gwr_weekly_review.sql

CREATE OR REPLACE FUNCTION public.weekly_review(p_space uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_user uuid := private.current_user_id();
  v_today date;
  v_week date;
  v_shown date;
  v_prev jsonb;
  v_saved public.weekly_reviews;
begin
  if v_user is null then raise exception 'not_signed_in' using errcode = '42501'; end if;
  if not private.is_member(p_space) then raise exception 'not_allowed' using errcode = '42501'; end if;
  if not coalesce((select weekly_review from public.space_settings where space_id = p_space), false) then
    return jsonb_build_object('enabled', false);
  end if;
  v_today := private.member_date(p_space, v_user);
  v_week := private.weekly_review_week(p_space, v_user);
  -- When it's closed, the week so far (Monday to today), so the card has something to say.
  v_shown := coalesce(v_week, v_today - (extract(isodow from v_today)::int - 1));
  select aims into v_prev from public.weekly_reviews where space_id = p_space and user_id = v_user and week = v_shown - 7;
  select * into v_saved from public.weekly_reviews where space_id = p_space and user_id = v_user and week = v_shown;
  return jsonb_build_object(
    'enabled', true,
    'open', v_week is not null,
    'week', v_shown,
    'opens_on', v_shown + 6,
    'closes_at', private.lock_at(p_space, v_user, v_shown + 7),
    'goals', coalesce((
      select jsonb_agg(jsonb_build_object(
               'id', g.id, 'title', g.title, 'pillar', g.pillar,
               'planned', coalesce(w.planned, 0), 'done', coalesce(w.done, 0),
               'pct', case when coalesce(w.planned, 0) > 0 then round(w.done * 100.0 / w.planned)::int end,
               -- The aim set in last week's review (for this goal, or the goal it was kept from).
               'aim', (select (a ->> 'days')::int from jsonb_array_elements(coalesce(v_prev, '[]')) a
                        where a ->> 'goal_id' in (g.id::text, g.kept_from::text) limit 1),
               -- The aim set in this week's review, for next week.
               'next_aim', (select (a ->> 'days')::int from jsonb_array_elements(coalesce(v_saved.aims, '[]')) a
                             where a ->> 'goal_id' = g.id::text limit 1))
             order by g.month, g.position)
        from public.goals g
        left join private.weekly_goal_days(p_space, v_user, v_shown) w on w.goal_id = g.id
       where g.space_id = p_space and g.owner_id = v_user
         and g.month in (date_trunc('month', v_shown)::date, date_trunc('month', v_shown + 6)::date)
         and (g.dropped_from is null or g.dropped_from > v_shown)
         and (g.month = date_trunc('month', v_shown + 6)::date
              or not exists (select 1 from public.goals k where k.kept_from = g.id and k.month = date_trunc('month', v_shown + 6)::date))), '[]'::jsonb),
    'review', case when v_saved.week is null then null
                   else jsonb_build_object('aims', v_saved.aims, 'reflection', v_saved.reflection, 'saved_at', v_saved.saved_at) end
  );
end;
$function$;
