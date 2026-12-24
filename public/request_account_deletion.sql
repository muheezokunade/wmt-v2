-- public.request_account_deletion()
-- Can run it: authenticated, service_role
-- Migrations that create or patch it:
--   20261208090000_you_account.sql
--   20270221122000_f11_export_limit.sql
--   20270222230000_delete_stops_payments.sql

CREATE OR REPLACE FUNCTION public.request_account_deletion()
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_user uuid := private.current_user_id();
begin
  if v_user is null then raise exception 'not_signed_in' using errcode = '42501'; end if;
  update public.profiles set deletion_requested_at = now() where id = v_user and deletion_requested_at is null;
  if found then
    insert into public.audit_log (space_id, actor_id, action, target_table, target_id, details)
    values (null, v_user, 'account.deletion_requested', 'profiles', v_user, '{}'::jsonb);
  end if;
  perform private.stop_payments_for_deletion(v_user);
end;
$function$;
