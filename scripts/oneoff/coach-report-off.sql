-- COACH-REPORT: turns off "This answer isn''t right" (`coach_report`), with a line in the audit log. The coach itself stays as it is.
-- READ WHAT IS WAITING FIRST (Admin > Problems > Coach answers, the owner's account): the owner's part goes with the switch, and
-- each report is still deleted after 30 days. It shows again only if this is turned back on in time. The counts say what's left.
-- It works at any time, and a second run changes nothing. Prints counts only. To turn it on again: coach-report-on.sql.
begin;
do $$
declare
  v_space uuid := (select id from public.spaces where slug = 'wmt');
begin
  update public.platform_flags set enabled = false, reason = 'Off again: "This answer isn''t right"', updated_at = now()
   where key = 'coach_report' and enabled;
  if found then
    insert into public.audit_log (space_id, actor_id, action, target_table, details)
    values (v_space, null, 'platform_flag.set', 'platform_flags',
            jsonb_build_object('key', 'coach_report', 'from', true, 'to', false, 'by', 'one-off'));
  end if;
  if public.feature_enabled('coach_report', v_space) then raise exception 'COACH-REPORT: still on'; end if;
end $$;
commit;
select public.feature_enabled('coach_report', (select id from public.spaces where slug = 'wmt')) as coach_report_on,
       (select count(*) from public.coach_reports) as reports_kept,
       (select count(*) from public.coach_reports where handled_at is null) as reports_not_handled,
       (select count(*) from public.audit_log where action = 'platform_flag.set' and details ->> 'key' = 'coach_report') as audit_lines;
