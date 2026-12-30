-- COACH-SUMS: turns off the simulator’s sums for the coach (`coach_sums`), with a line in the audit log. The coach itself stays as it is.
-- Nothing of the simulator is offered or sent from then on, also in a chat that's open. Each member's own choice stays as it was.
-- It works at any time, and a second run changes nothing. Prints counts only. To turn it on again: coach-sums-on.sql.
begin;
do $$
declare
  v_space uuid := (select id from public.spaces where slug = 'wmt');
begin
  update public.platform_flags set enabled = false, reason = 'Off again: the simulator’s sums for the coach', updated_at = now()
   where key = 'coach_sums' and enabled;
  if found then
    insert into public.audit_log (space_id, actor_id, action, target_table, details)
    values (v_space, null, 'platform_flag.set', 'platform_flags',
            jsonb_build_object('key', 'coach_sums', 'from', true, 'to', false, 'by', 'one-off'));
  end if;
  if public.feature_enabled('coach_sums', v_space) then raise exception 'COACH-SUMS: still on'; end if;
end $$;
commit;
select public.feature_enabled('coach_sums', (select id from public.spaces where slug = 'wmt')) as coach_sums_on,
       (select count(*) from public.audit_log where action = 'platform_flag.set' and details ->> 'key' = 'coach_sums') as audit_lines;
