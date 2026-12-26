-- COACH-BACK: turns off "Back on track", from the coach (`coach_back`), with a line in the audit log. The coach itself stays as it is.
-- The way in goes from the coach's first screen, and an open chat of this kind ends at the next message. A step already added to a goal stays.
-- It works at any time, and a second run changes nothing. Prints counts only. To turn it on again: coach-back-on.sql.
begin;
do $$
declare
  v_space uuid := (select id from public.spaces where slug = 'wmt');
begin
  update public.platform_flags set enabled = false, reason = 'Off again: "Back on track", from the coach', updated_at = now()
   where key = 'coach_back' and enabled;
  if found then
    insert into public.audit_log (space_id, actor_id, action, target_table, details)
    values (v_space, null, 'platform_flag.set', 'platform_flags',
            jsonb_build_object('key', 'coach_back', 'from', true, 'to', false, 'by', 'one-off'));
  end if;
  if public.feature_enabled('coach_back', v_space) then raise exception 'COACH-BACK: still on'; end if;
end $$;
commit;
select public.feature_enabled('coach_back', (select id from public.spaces where slug = 'wmt')) as coach_back_on,
       (select count(*) from public.audit_log where action = 'platform_flag.set' and details ->> 'key' = 'coach_back') as audit_lines;
