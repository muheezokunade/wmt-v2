-- public.platform_set_space_plan(p_space uuid, p_plan text, p_status text, p_period_end timestamp with time zone, p_note text)
-- Can run it: authenticated, service_role
-- Migrations that create or patch it:
--   20270221460000_mt04_platform_plans.sql

CREATE OR REPLACE FUNCTION public.platform_set_space_plan(p_space uuid, p_plan text, p_status text DEFAULT 'active'::text, p_period_end timestamp with time zone DEFAULT NULL::timestamp with time zone, p_note text DEFAULT NULL::text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_old public.space_platform_plans;
begin
  if not private.is_platform_operator() then raise exception 'not_allowed' using errcode = '42501'; end if;
  if not exists (select 1 from public.spaces where id = p_space) then raise exception 'space_not_found' using errcode = 'P0001'; end if;
  if p_status is null or p_status not in ('trialing', 'active', 'past_due', 'ended') then raise exception 'invalid_status' using errcode = '22023'; end if;
  if not exists (select 1 from public.platform_plans where key = p_plan and active) then raise exception 'plan_not_found' using errcode = 'P0001'; end if;
  select * into v_old from public.space_platform_plans where space_id = p_space for update;
  if v_old.exempt then raise exception 'space_exempt' using errcode = 'P0001'; end if;
  insert into public.space_platform_plans (space_id, plan_key, status, current_period_end, note, updated_by)
  values (p_space, p_plan, p_status, p_period_end, nullif(btrim(p_note), ''), private.current_user_id())
  on conflict (space_id) do update
    set plan_key = excluded.plan_key, status = excluded.status, current_period_end = excluded.current_period_end,
        note = excluded.note, updated_by = excluded.updated_by, updated_at = now();
  insert into public.audit_log (space_id, actor_id, action, target_table, target_id, details)
  values (p_space, private.current_user_id(), 'platform_plan.set', 'space_platform_plans', p_space,
          jsonb_build_object('from', v_old.plan_key, 'from_status', v_old.status, 'to', p_plan, 'status', p_status, 'period_end', p_period_end));
end;
$function$;
