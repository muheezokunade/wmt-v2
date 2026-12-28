-- private.no_fee_ends_on_leaving()
-- Can run it: only other database functions
-- Trigger: memberships_no_fee_leaving on memberships
-- Migrations that create or patch it:
--   20270222930000_no_fee.sql

CREATE OR REPLACE FUNCTION private.no_fee_ends_on_leaving()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if old.status = 'active' and new.status in ('left', 'removed')
     and exists (select 1 from private.fee_free f where f.space_id = new.space_id and f.user_id = new.user_id) then
    delete from private.fee_free where space_id = new.space_id and user_id = new.user_id;
    insert into public.audit_log (space_id, actor_id, action, target_table, target_id, details)
    values (new.space_id, null, 'membership.no_fee_ended', 'memberships', new.user_id, jsonb_build_object('left', new.status));
  end if;
  return new;
end;
$function$;
