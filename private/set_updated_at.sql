-- private.set_updated_at()
-- Can run it: only other database functions
-- Trigger: goals_updated_at on goals, journal_entries_updated_at on journal_entries, memberships_updated_at on memberships, onboarding_updated_at on onboarding, payments_updated_at on payments, platform_plans_updated_at on platform_plans, prayer_locations_touch on prayer_locations, profiles_updated_at on profiles, space_settings_updated_at on space_settings, store_orders_updated_at on store_orders, store_products_updated_at on store_products, subscriptions_updated_at on subscriptions
-- Migrations that create or patch it:
--   20261201130000_spaces_core.sql
--   20261206090000_goals.sql
--   20261207090000_payments.sql
--   20261213090000_onboarding.sql
--   20261216120000_evening_close.sql
--   20270221460000_mt04_platform_plans.sql
--   20270221500000_g05b_store.sql
--   20270221710000_salah_loc_prayer_location.sql

CREATE OR REPLACE FUNCTION private.set_updated_at()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
begin
  new.updated_at := now();
  return new;
end;
$function$;
