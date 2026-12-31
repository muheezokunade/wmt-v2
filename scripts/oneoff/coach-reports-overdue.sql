-- COACH-REPORT: only while its update is undone (2026-12-30-coach-reports-undo.sql). The undo keeps every report, and nothing deletes
-- them then. This does what the app promises (Privacy): it deletes the reports that are more than 30 days old, and those of anyone
-- who stopped the coach after sending them. Everything else stays. Only on production with Muheez's yes.
-- Run it every day the update stays undone. With the update in, the app does this itself, so it stops. Prints counts only.
begin;
do $$
begin
  if to_regclass('public.coach_reports') is null then raise exception 'COACH-REPORT: there is no table of reports here'; end if;
  if to_regprocedure('public.coach_report_save(uuid, uuid, uuid, text, text, text, text)') is not null then
    raise exception 'COACH-REPORT: the update is in, and the app deletes these itself; nothing was changed';
  end if;
end $$;
with gone as (
  delete from public.coach_reports r
   where r.created_at < now() - interval '30 days'
      -- A new version of the agreement also closes the old one, at the moment the new one opens. That isn't stopping.
      or exists (select 1 from public.coach_consents c
                  where c.user_id = r.user_id and c.stopped_at >= r.created_at
                    and not exists (select 1 from public.coach_consents n where n.user_id = c.user_id and n.id <> c.id and n.agreed_at = c.stopped_at))
  returning r.created_at < now() - interval '30 days' as old
)
select count(*) filter (where old) as past_30_days_deleted, count(*) filter (where not old) as stopped_since_deleted from gone;
commit;
select count(*) as reports_kept, count(*) filter (where handled_at is null) as reports_not_handled from public.coach_reports;
