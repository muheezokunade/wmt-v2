-- ONBOARDING-NOTICE undo (20270223020000), by itself. Staging first; on production only with Muheez.
-- What it does, in one transaction: the hourly job, the two triggers, the seven functions, the two tables (every notice row
-- with them) and the switch's rows go. Nothing else was changed by the update, so nothing else is put back: no existing
-- function was patched, and memberships and onboarding keep every row.
-- The switch's name stays allowed in the flag tables' check (harmless, as for every other switch).
-- The Worker needs nothing: with the functions gone its claim fails and it logs "notify onboarding: … failed" each minute
-- while ONBOARDING_NOTICE_SEND is "true", so set that back to off as well.
-- TO PUT IT BACK: take the line 20270223020000 out of supabase_migrations.schema_migrations, then apply the update again.
-- Prints counts only. A second run stops at the first check.
begin;

do $$
begin
  if to_regclass('private.onboarding_notices') is null then
    raise exception 'ONBOARDING-NOTICE undo: 20270223020000 is not here, so there is nothing to undo';
  end if;
end $$;

select 'ONBOARDING-NOTICE undo: notices before: ' || count(*) from private.onboarding_notices;

select 'Hourly job removed: ' || cron.unschedule('wmt-onboarding-notices') where exists (select 1 from cron.job where jobname = 'wmt-onboarding-notices');
drop trigger memberships_onboarding_notice on public.memberships;
drop trigger onboarding_onboarding_notice on public.onboarding;
drop function public.claim_onboarding_notices(integer);
drop function public.report_onboarding_notice(uuid, text, text);
drop function private.onboarding_notice_hourly();
drop function private.onboarding_notice_joined();
drop function private.onboarding_notice_finished();
drop function private.onboarding_notice_event(uuid, uuid, text);
drop function private.onboarding_notice_last4(uuid, uuid);
drop function private.onboarding_notice_since(uuid);
drop function private.onboarding_notice_day();
drop table private.onboarding_notices;
drop table private.onboarding_notice_days;
delete from public.feature_flags where key = 'onboarding_notice';
delete from public.platform_flags where key = 'onboarding_notice';

do $$
begin
  if exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
              where n.nspname in ('public', 'private') and p.proname like '%onboarding_notice%')
     or exists (select 1 from cron.job where jobname = 'wmt-onboarding-notices')
     or exists (select 1 from pg_trigger where tgname in ('memberships_onboarding_notice', 'onboarding_onboarding_notice')) then
    raise exception 'ONBOARDING-NOTICE undo: something is left; nothing changed';
  end if;
end $$;

select 'ONBOARDING-NOTICE undo: done';
commit;
