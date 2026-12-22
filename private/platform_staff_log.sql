-- private.platform_staff_log()
-- Can run it: only other database functions
-- Trigger: platform_staff_log on platform_staff
-- Migrations that create or patch it:
--   20270221470000_mt03_owner_payouts.sql

CREATE OR REPLACE FUNCTION private.platform_staff_log()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare r public.platform_staff := case when tg_op = 'INSERT' then new else old end;
begin
  insert into public.audit_log (space_id, actor_id, action, target_table, target_id, details)
  values ((select id from public.spaces where slug = 'wmt'), private.current_user_id(), case when tg_op = 'INSERT' then 'platform_staff.added' else 'platform_staff.removed' end,
          'platform_staff', r.user_id, jsonb_build_object('role', r.role));
  return null;
end;
$function$;
