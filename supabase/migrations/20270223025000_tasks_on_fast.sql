-- TASKS-ON-FAST (Reviewer, #830 29 Dec 16:13; after 11 January, local until then): private.tasks_on asked
-- private.set_aside_reason for every action of every member and day (about four lookups each): 22,000 calls in one run of
-- the notices job with 1,000 members (4.1 s), and the same in the close. Most members have neither an excused period nor
-- an approved partial pause on a day, and then nothing is set aside.
--
-- Now both are found once for the member and the day (one-off subqueries), and set_aside_reason is asked only when one of
-- them applies: an excused action on an excused day, or any action on a day a partial pause covers. When neither applies,
-- set_aside_reason gives null (is_excused is false for this action, and action_paused's first test, "no approved partial
-- pause covers the day", gives false), so the answer is the same. A full pause (all_actions) is no partial pause, as
-- before: what it does is elsewhere. supabase/tests/database/tasks_on_fast.test.sql and scripts/perf/tasks-on-compare.sql
-- compare tasks_on's answer before and after for every member and every day.
--
-- Times (scripts/perf on #1035 with Thursday's six and LATE-FAST, 1,000 made-up members, 90 days, median of three):
--   the notices job (wmt-queue-notifications): 4.06 s, now 1.26 s
--   a close run (wmt-close-due-days, 200 member-days): 1.77 s, now 0.94 s
--   tasks_on for every member and every day of the 92 (93,012 calls): 354 s, now 15.6 s, the same answer for each
--     (scripts/perf/tasks-on-compare.sql, with members excused, partly paused, both, starting or ending on a day,
--     fully paused, with their prayers paused, and a request still waiting)
--
-- Changed in place: the text is checked to appear exactly once, so updates waiting to change other parts keep theirs.
-- Undo: scripts/oneoff/2027-01-tasks-on-fast-undo.sql (puts the old line back the same way).

create function pg_temp.tf_patch(p_fn regprocedure, p_old text, p_new text)
returns void
language plpgsql
as $$
declare
  v_def text := pg_get_functiondef(p_fn);
  v_n integer := (length(v_def) - length(replace(v_def, p_old, ''))) / greatest(length(p_old), 1);
begin
  if v_n <> 1 then
    raise exception 'TASKS-ON-FAST: % has changed (found % times): %', p_fn, v_n, left(p_old, 80);
  end if;
  execute replace(v_def, p_old, p_new);
end;
$$;

select pg_temp.tf_patch('private.tasks_on(uuid, uuid, date)',
$o$     and private.set_aside_reason(p_space, p_user, t.series_id, t.excused, p_day) is null
$o$,
$n$     -- TASKS-ON-FAST: whether a partial pause covers the day, and whether the member is excused that day, once each; only
     -- then is set_aside_reason asked, for this action. With neither, nothing is set aside.
     and ((not (select exists (select 1 from public.pause_requests r
                                where r.space_id = p_space and r.user_id = p_user and r.status = 'approved' and not r.all_actions
                                  and p_day between r.effective_from and r.end_day))
           and not (t.excused and (select private.is_excused(p_user, p_day))))
          or private.set_aside_reason(p_space, p_user, t.series_id, t.excused, p_day) is null)
$n$);

drop function pg_temp.tf_patch(regprocedure, text, text);
