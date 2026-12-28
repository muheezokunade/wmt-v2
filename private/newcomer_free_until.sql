-- private.newcomer_free_until(p_space uuid, p_user uuid)
-- Can run it: only other database functions
-- Migrations that create or patch it:
--   20270222255000_free_days.sql
--   20270222930000_no_fee.sql

CREATE OR REPLACE FUNCTION private.newcomer_free_until(p_space uuid, p_user uuid)
 RETURNS timestamp with time zone
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_plan public.member_plans;
begin
  if exists (select 1 from public.subscriptions where space_id = p_space and user_id = p_user)
     or exists (select 1 from migration.id_map where old_table = 'users' and new_id = p_user)
     or not exists (select 1 from public.memberships where space_id = p_space and user_id = p_user and status = 'active' and role = 'member')
     or private.pays_no_fee(p_space, p_user) then  -- NO-FEE (930000)
    return null;
  end if;
  select * into v_plan from public.member_plans where space_id = p_space and active order by created_at desc limit 1;
  if v_plan.id is null or v_plan.amount_kobo = 0 or v_plan.trial_days = 0 then return null; end if;
  return private.lock_at(p_space, p_user, private.member_date(p_space, p_user) + v_plan.trial_days - 1);
end;
$function$;
