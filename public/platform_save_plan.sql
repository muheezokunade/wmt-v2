-- public.platform_save_plan(p_key text, p_name text, p_amount_kobo bigint, p_interval_months integer, p_max_members integer, p_max_admins integer, p_active boolean)
-- Can run it: authenticated, service_role
-- Migrations that create or patch it:
--   20270221460000_mt04_platform_plans.sql

CREATE OR REPLACE FUNCTION public.platform_save_plan(p_key text, p_name text, p_amount_kobo bigint, p_interval_months integer, p_max_members integer, p_max_admins integer, p_active boolean DEFAULT true)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_old jsonb;
begin
  if not private.is_platform_operator() then raise exception 'not_allowed' using errcode = '42501'; end if;
  if p_amount_kobo is null then raise exception 'price_needed' using errcode = 'P0001'; end if;
  select to_jsonb(p) into v_old from public.platform_plans p where key = p_key for update;
  insert into public.platform_plans (key, name, amount_kobo, interval_months, max_members, max_admins, active)
  values (p_key, btrim(p_name), p_amount_kobo, p_interval_months, p_max_members, p_max_admins, p_active)
  on conflict (key) do update set name = excluded.name, amount_kobo = excluded.amount_kobo, interval_months = excluded.interval_months,
    max_members = excluded.max_members, max_admins = excluded.max_admins, active = excluded.active, placeholder = false;
  insert into public.audit_log (space_id, actor_id, action, target_table, target_id, details)
  values (null, private.current_user_id(), 'platform_plan.saved', 'platform_plans', null,
          jsonb_build_object('key', p_key, 'from', v_old, 'amount_kobo', p_amount_kobo, 'max_members', p_max_members, 'max_admins', p_max_admins, 'active', p_active));
end;
$function$;
