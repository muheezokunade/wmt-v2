-- WHATSAPP-NUMBERS (#830, 27 Dec): read-only, on the OLD app. Writes old_numbers.csv into the current directory (the
-- runner's temp folder): the person's old id, where the number came from and the number, and nothing else. The file
-- never leaves the runner; go-live.yml deletes it when the step ends. Loaded by numbers-load.sql.
--   psql "$OLD_APP_DB_URL" -q -f numbers-export.sql
\set ON_ERROR_STOP on
set default_transaction_read_only = on;
set statement_timeout = '60s';
\copy (select o.user_id::text as old_id, 'old_app_whatsapp' as source, o.whatsapp_number as phone from public.member_onboarding_profiles o where nullif(btrim(o.whatsapp_number), '') is not null union all select o.user_id::text, 'old_app_onboarding_phone', o.phone_number from public.member_onboarding_profiles o where nullif(btrim(o.phone_number), '') is not null union all select p.user_id::text, 'old_app_profile_phone', p.phone_number from public.user_profiles p where nullif(btrim(p.phone_number), '') is not null) to 'old_numbers.csv' csv header
