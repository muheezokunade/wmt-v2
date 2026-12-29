-- ONBOARDING-NOTICE: turns the notices off (`onboarding_notice`), with a line in the audit log. Off: no new rows, and
-- nothing waiting is claimed (it stays, and goes after 90 days or with the account). A second run changes nothing.
-- Turning it on again later starts from that moment: nobody who joined while it was off gets a notice.
begin;
do $$
declare
  v_space uuid := (select id from public.spaces where slug = 'wmt');
begin
  if v_space is null then raise exception 'ONBOARDING-NOTICE: the WMT Space was not found'; end if;
  update public.platform_flags set enabled = false, reason = 'Off: notices to the community assistant', updated_at = now()
   where key = 'onboarding_notice' and enabled;
  if found then
    insert into public.audit_log (space_id, actor_id, action, target_table, details)
    values (v_space, null, 'platform_flag.set', 'platform_flags',
            jsonb_build_object('key', 'onboarding_notice', 'from', true, 'to', false, 'by', 'one-off'));
  end if;
end $$;
commit;
select public.feature_enabled('onboarding_notice', (select id from public.spaces where slug = 'wmt')) as notices_on,
       (select count(*) from private.onboarding_notices where status in ('waiting', 'claimed')) as still_waiting;
