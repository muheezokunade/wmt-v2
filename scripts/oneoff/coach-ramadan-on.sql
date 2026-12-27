-- COACH-RAMADAN: turns on a plan for Ramadan, with the coach (`coach_ramadan`), with a line in the audit log.
-- On production it needs Muheez's explicit yes. Run it after its database update, the coach's Worker and the app are live
-- (docs/runbooks/coach.md). It opens the coach for nobody: only people who have it already see the difference.
-- Members see the row only from the first day of the month Ramadan starts in, until its last day.
-- A second run changes nothing. Prints counts only. To turn it off again: coach-ramadan-off.sql.
begin;
do $$
declare
  v_space uuid := (select id from public.spaces where slug = 'wmt');
begin
  if v_space is null then raise exception 'COACH-RAMADAN: the WMT Space was not found'; end if;
  if not exists (select 1 from public.platform_flags where key = 'coach_ramadan') then
    raise exception 'COACH-RAMADAN: the switch is missing: its database update is not live yet';
  end if;
  update public.platform_flags set enabled = true, reason = 'On: a plan for Ramadan, with the coach (Muheez)', updated_at = now()
   where key = 'coach_ramadan' and not enabled;
  if found then
    insert into public.audit_log (space_id, actor_id, action, target_table, details)
    values (v_space, null, 'platform_flag.set', 'platform_flags',
            jsonb_build_object('key', 'coach_ramadan', 'from', false, 'to', true, 'reason', 'Muheez', 'by', 'one-off'));
  end if;
  if not public.feature_enabled('coach_ramadan', v_space) then
    raise exception 'COACH-RAMADAN: still off for WMT: its own switch (feature_flags) says off';
  end if;
end $$;
commit;
select public.feature_enabled('coach_ramadan', (select id from public.spaces where slug = 'wmt')) as coach_ramadan_on,
       public.feature_enabled('coach', (select id from public.spaces where slug = 'wmt')) as coach_on,
       (select count(*) from public.audit_log where action = 'platform_flag.set' and details ->> 'key' = 'coach_ramadan') as audit_lines;
