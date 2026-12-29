-- Undo QUESTION-REPORT (20270223019000). Run as one transaction. It takes out the five functions, the admin home's
-- 'questions' count, Download my data's 'question_reports' section, and both tables. The tables hold only this feature's
-- rows (members' reports about Know a surah questions, and which questions are withdrawn); they go with it, so run this only
-- with the owner's yes. While it's undone, reports aren't kept and nothing is withdrawn: every question in the app's file shows.
begin;
drop function if exists public.report_question(uuid, integer, text, text, text);
drop function if exists public.question_reports_for_admin(uuid);
drop function if exists public.question_looked_at(uuid, text);
drop function if exists public.withdraw_question(uuid, integer, text);
drop function if exists public.restore_question(uuid, text);
do $$
declare
  v_old text := pg_get_functiondef('private.admin_waiting(uuid, uuid)'::regprocedure);
  v_start int := position('    -- QUESTION-REPORT: Know a surah questions with a report nobody has looked at (not yet withdrawn).' in v_old);
  v_end int := position($m$    'problems', ($m$ in v_old);
begin
  if v_start = 0 or v_end <= v_start then raise exception 'QUESTION-REPORT undo: admin_waiting has changed; update this file'; end if;
  execute substr(v_old, 1, v_start - 1) || substr(v_old, v_end);
end $$;
do $$
declare
  v_old text := pg_get_functiondef('public.export_my_data()'::regprocedure);
  v_start int := position('  -- QUESTION-REPORT: what the member told us about Know a surah questions.' in v_old);
  v_end int := position(E'  return v_out;\nend;' in v_old);
begin
  if v_start = 0 or v_end <= v_start then raise exception 'QUESTION-REPORT undo: export_my_data has changed; update this file'; end if;
  execute substr(v_old, 1, v_start - 1) || substr(v_old, v_end);
end $$;
drop table if exists public.withdrawn_questions;
drop table if exists private.question_reports;
commit;
