-- COACH-RAMADAN: turns off a plan for Ramadan, with the coach (`coach_ramadan`), with a line in the audit log. The coach itself stays as it is.
-- The way in goes from the coach's first screen, and an open chat of this kind ends at the next message. Plans already saved stay, keep their days,
-- and still end with Ramadan.
-- It works at any time, and a second run changes nothing. Prints counts only. To turn it on again: coach-ramadan-on.sql.
begin;
do $$
declare
  v_space uuid := (select id from public.spaces where slug = 'wmt');
begin
  update public.platform_flags set enabled = false, reason = 'Off again: a plan for Ramadan, with the coach', updated_at = now()
   where key = 'coach_ramadan' and enabled;
  if found then
    insert into public.audit_log (space_id, actor_id, action, target_table, details)
    values (v_space, null, 'platform_flag.set', 'platform_flags',
            jsonb_build_object('key', 'coach_ramadan', 'from', true, 'to', false, 'by', 'one-off'));
  end if;
  if public.feature_enabled('coach_ramadan', v_space) then raise exception 'COACH-RAMADAN: still on'; end if;
end $$;
commit;
select public.feature_enabled('coach_ramadan', (select id from public.spaces where slug = 'wmt')) as coach_ramadan_on,
       (select count(*) from public.audit_log where action = 'platform_flag.set' and details ->> 'key' = 'coach_ramadan') as audit_lines;
