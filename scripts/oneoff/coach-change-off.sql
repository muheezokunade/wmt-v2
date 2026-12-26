-- COACH-CHANGE: turns off new actions for a goal, from the coach (`coach_change`), with a line in the audit log. The coach itself stays as it is.
-- The way in goes from the goal's page, and an open chat about a goal ends at the next message. Actions already added stay.
-- It works at any time, and a second run changes nothing. Prints counts only. To turn it on again: coach-change-on.sql.
begin;
do $$
declare
  v_space uuid := (select id from public.spaces where slug = 'wmt');
begin
  update public.platform_flags set enabled = false, reason = 'Off again: new actions for a goal, from the coach', updated_at = now()
   where key = 'coach_change' and enabled;
  if found then
    insert into public.audit_log (space_id, actor_id, action, target_table, details)
    values (v_space, null, 'platform_flag.set', 'platform_flags',
            jsonb_build_object('key', 'coach_change', 'from', true, 'to', false, 'by', 'one-off'));
  end if;
  if public.feature_enabled('coach_change', v_space) then raise exception 'COACH-CHANGE: still on'; end if;
end $$;
commit;
select public.feature_enabled('coach_change', (select id from public.spaces where slug = 'wmt')) as coach_change_on,
       (select count(*) from public.audit_log where action = 'platform_flag.set' and details ->> 'key' = 'coach_change') as audit_lines;
