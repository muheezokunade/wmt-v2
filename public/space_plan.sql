-- public.space_plan(p_space uuid)
-- Can run it: authenticated, service_role
-- Migrations that create or patch it:
--   20270221460000_mt04_platform_plans.sql
--   20270222800000_owner_only.sql

CREATE OR REPLACE FUNCTION public.space_plan(p_space uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if not (private.has_role(p_space, '{owner}') or private.is_platform_operator()) then /* OWNER-ONLY */
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  if not private.is_platform_operator() and not exists (select 1 from public.platform_flags where key = 'platform_plans' and enabled) then
    return null;
  end if;
  return (select jsonb_build_object(
      'plan', s.plan_key, 'name', p.name, 'amount_kobo', p.amount_kobo, 'currency', p.currency, 'interval_months', p.interval_months,
      'status', s.status, 'exempt', s.exempt, 'current_period_end', s.current_period_end,
      'max_members', p.max_members, 'max_admins', p.max_admins,
      'members', (select count(*) from public.memberships m where m.space_id = p_space and m.status = 'active'),
      'admins', (select count(*) from public.memberships m where m.space_id = p_space and m.status = 'active' and m.role = 'admin'))
    from public.space_platform_plans s left join public.platform_plans p on p.key = s.plan_key
   where s.space_id = p_space);
end;
$function$;
