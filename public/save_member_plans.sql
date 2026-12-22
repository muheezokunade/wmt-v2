-- public.save_member_plans(p_space uuid, p_plans jsonb)
-- Can run it: authenticated, service_role
-- Migrations that create or patch it:
--   20270221570000_plans01_long_plans.sql

CREATE OR REPLACE FUNCTION public.save_member_plans(p_space uuid, p_plans jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_user uuid := private.current_user_id();
  v_monthly public.member_plans;
  v_old public.member_plans;
  v_item jsonb;
  v_months integer;
  v_kobo bigint;
  v_changes jsonb := '[]'::jsonb;
begin
  if v_user is null then raise exception 'not_signed_in' using errcode = '42501'; end if;
  if not private.has_role(p_space, '{owner}') then raise exception 'owner_required' using errcode = '42501'; end if;
  if p_plans is null or jsonb_typeof(p_plans) <> 'array' or jsonb_array_length(p_plans) not between 1 and 3 then
    raise exception 'bad_plans' using errcode = '22023';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('member_plans:' || p_space::text, 0));
  select * into v_monthly from public.member_plans where space_id = p_space and active order by created_at limit 1;
  if v_monthly.id is null or v_monthly.amount_kobo <= 0 then raise exception 'no_monthly_plan' using errcode = 'P0001'; end if;

  for v_item in select * from jsonb_array_elements(p_plans) loop
    if jsonb_typeof(v_item) <> 'object' or jsonb_typeof(v_item -> 'months') <> 'number'
       or (v_item ? 'amount_kobo' and jsonb_typeof(v_item -> 'amount_kobo') not in ('number', 'null')) then
      raise exception 'bad_plans' using errcode = '22023';
    end if;
    v_months := (v_item ->> 'months')::integer;
    v_kobo := nullif((v_item ->> 'amount_kobo')::numeric, 0)::bigint;
    if v_months not in (3, 6, 12) or (v_item ->> 'months')::numeric <> v_months then raise exception 'bad_plans' using errcode = '22023'; end if;
    -- Whole naira, and no more than paying monthly for the same months: a longer plan is a saving.
    if v_kobo is not null and (v_kobo < 100 or v_kobo % 100 <> 0 or v_kobo > v_monthly.amount_kobo * v_months) then
      raise exception 'bad_price' using errcode = '22023';
    end if;
    if v_changes @> jsonb_build_array(jsonb_build_object('months', v_months)) then raise exception 'bad_plans' using errcode = '22023'; end if;

    select * into v_old from public.member_plans where space_id = p_space and offered and interval_months = v_months;
    if v_old.amount_kobo is not distinct from v_kobo then
      v_changes := v_changes || jsonb_build_array(jsonb_build_object('months', v_months, 'unchanged', true));
      continue;
    end if;
    update public.member_plans set offered = false where id = v_old.id;
    if v_kobo is not null then
      insert into public.member_plans (space_id, name, amount_kobo, currency, interval_months, trial_days, active, offered)
      values (p_space, v_monthly.name || ', ' || v_months || ' months', v_kobo, v_monthly.currency, v_months, v_monthly.trial_days,
              false, true);
    end if;
    v_changes := v_changes || jsonb_build_array(jsonb_build_object('months', v_months, 'from_kobo', v_old.amount_kobo, 'to_kobo', v_kobo));
    insert into public.audit_log (space_id, actor_id, action, target_table, target_id, details)
    values (p_space, v_user, 'member_plan.saved', 'member_plans', v_old.id,
            jsonb_build_object('months', v_months, 'from_kobo', v_old.amount_kobo, 'to_kobo', v_kobo, 'currency', v_monthly.currency));
  end loop;
  return v_changes;
end;
$function$;
