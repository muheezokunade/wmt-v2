-- private.free_space_priced()
-- Can run it: only other database functions
-- Trigger: space_settings_price_notice on space_settings
-- Migrations that create or patch it:
--   20270221540000_mt05_platform_console.sql

CREATE OR REPLACE FUNCTION private.free_space_priced()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if old.membership_fee_kobo = 0 and new.membership_fee_kobo > 0 then
    update public.spaces set priced_at = private.rules_now() where id = new.space_id;
    perform private.give_price_notice(new.space_id, m.user_id) from public.memberships m
      where m.space_id = new.space_id and m.status = 'active' and m.role not in ('owner', 'admin');
  elsif old.membership_fee_kobo > 0 and new.membership_fee_kobo = 0 then
    -- Free again: nobody who never paid owes anything, and nobody stays blocked over it.
    update public.subscriptions set status = 'ended', ended_at = private.rules_now()
     where space_id = new.space_id and status in ('trialing', 'past_due', 'blocked') and current_period_end is null;
    update public.spaces set priced_at = null where id = new.space_id;
  end if;
  return null;
end;
$function$;
