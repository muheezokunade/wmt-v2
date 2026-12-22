-- public.save_month_review(p_space uuid, p_month date, p_worked text, p_fell_short text, p_change text)
-- Can run it: authenticated, service_role
-- Migrations that create or patch it:
--   20270128091000_month_review.sql

CREATE OR REPLACE FUNCTION public.save_month_review(p_space uuid, p_month date, p_worked text, p_fell_short text, p_change text)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_user uuid := private.current_user_id();
  v_month date := date_trunc('month', p_month)::date;
  v_today date;
  v_on_time boolean;
begin
  if v_user is null then raise exception 'not_signed_in' using errcode = '42501'; end if;
  if not private.is_member(p_space) then raise exception 'not_allowed' using errcode = '42501'; end if;
  v_today := private.member_date(p_space, v_user);
  -- From the last 3 days of the month; on time until the end of the 3rd of the next.
  if v_today < (v_month + interval '1 month - 3 days')::date then raise exception 'too_early' using errcode = 'P0001'; end if;
  v_on_time := v_today <= (v_month + interval '1 month + 2 days')::date;
  insert into public.month_reviews (space_id, user_id, month, worked, fell_short, change, saved_at)
  values (p_space, v_user, v_month, nullif(left(btrim(p_worked), 1000), ''), nullif(left(btrim(p_fell_short), 1000), ''),
          nullif(left(btrim(p_change), 1000), ''), private.rules_now())
  on conflict (space_id, user_id, month) do update
    set worked = excluded.worked, fell_short = excluded.fell_short, change = excluded.change, saved_at = excluded.saved_at;
  if v_on_time then
    perform private.award_xp(p_space, v_user, 'month_review', 'month-review:' || v_month, v_today);
  end if;
  return v_on_time;
end;
$function$;
