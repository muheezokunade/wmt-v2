-- private.block_lapsed_memberships()
-- Can run it: only other database functions
-- Migrations that create or patch it:
--   20270120090000_renewals.sql
--   20270222940000_fee_deadline.sql

CREATE OR REPLACE FUNCTION private.block_lapsed_memberships()
 RETURNS integer
 LANGUAGE sql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
  with b as (
    update public.subscriptions set status = 'blocked'
     where status = 'past_due' and grace_ends_at is not null and grace_ends_at < private.rules_now()
    returning id, space_id
  )
  select count(*)::integer from b
$function$;
