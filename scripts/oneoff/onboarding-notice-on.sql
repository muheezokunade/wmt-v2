-- ONBOARDING-NOTICE: turns on the notices to the community assistant's mailbox (`onboarding_notice`), with a line in the
-- audit log. On production it needs Muheez's explicit yes to the staging test results. Nobody who joined before this
-- moment gets a notice: the switch's own time is the start. A second run changes nothing (and keeps that time).
-- The Worker sends only with its own switch on too (ONBOARDING_NOTICE_SEND), and to the pretend transport until its three
-- secrets are set. To turn it off again: onboarding-notice-off.sql.
begin;
do $$
declare
  v_space uuid := (select id from public.spaces where slug = 'wmt');
begin
  if v_space is null then raise exception 'ONBOARDING-NOTICE: the WMT Space was not found'; end if;
  if not exists (select 1 from public.platform_flags where key = 'onboarding_notice') then
    raise exception 'ONBOARDING-NOTICE: the switch is missing (20270223020000 is not here)';
  end if;
  update public.platform_flags set enabled = true, reason = 'On: notices to the community assistant (Muheez)', updated_at = now()
   where key = 'onboarding_notice' and not enabled;
  if found then
    insert into public.audit_log (space_id, actor_id, action, target_table, details)
    values (v_space, null, 'platform_flag.set', 'platform_flags',
            jsonb_build_object('key', 'onboarding_notice', 'from', false, 'to', true, 'reason', 'Muheez', 'by', 'one-off'));
  end if;
  if not public.feature_enabled('onboarding_notice', v_space) then
    raise exception 'ONBOARDING-NOTICE: still off for WMT: its own switch (feature_flags) says off';
  end if;
end $$;
commit;
select public.feature_enabled('onboarding_notice', (select id from public.spaces where slug = 'wmt')) as notices_on,
       to_char((select updated_at from public.platform_flags where key = 'onboarding_notice') at time zone 'Africa/Lagos', 'YYYY-MM-DD HH24:MI') as from_lagos;
