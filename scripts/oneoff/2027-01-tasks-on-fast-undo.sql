-- Undo TASKS-ON-FAST (supabase/migrations/20270223025000_tasks_on_fast.sql): private.tasks_on asks set_aside_reason for
-- every action again, as before. Changed in place, text checked to appear exactly once, so other updates' parts of the
-- function stay; run a second time it stops ("has changed (found 0 times)") and changes nothing. Afterwards the function is
-- byte for byte as before the update. Run as postgres:
--   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -1 -f scripts/oneoff/2027-01-tasks-on-fast-undo.sql
-- The notices job and the close are slower again afterwards (4.1 s a notices run with 1,000 members).

create function pg_temp.tf_unpatch(p_fn regprocedure, p_old text, p_new text)
returns void
language plpgsql
as $$
declare
  v_def text := pg_get_functiondef(p_fn);
  v_n integer := (length(v_def) - length(replace(v_def, p_old, ''))) / greatest(length(p_old), 1);
begin
  if v_n <> 1 then
    raise exception 'TASKS-ON-FAST undo: % has changed (found % times): %', p_fn, v_n, left(p_old, 80);
  end if;
  execute replace(v_def, p_old, p_new);
end;
$$;

select pg_temp.tf_unpatch('private.tasks_on(uuid, uuid, date)',
$n$     -- TASKS-ON-FAST: whether a partial pause covers the day, and whether the member is excused that day, once each; only
     -- then is set_aside_reason asked, for this action. With neither, nothing is set aside.
     and ((not (select exists (select 1 from public.pause_requests r
                                where r.space_id = p_space and r.user_id = p_user and r.status = 'approved' and not r.all_actions
                                  and p_day between r.effective_from and r.end_day))
           and not (t.excused and (select private.is_excused(p_user, p_day))))
          or private.set_aside_reason(p_space, p_user, t.series_id, t.excused, p_day) is null)
$n$,
$o$     and private.set_aside_reason(p_space, p_user, t.series_id, t.excused, p_day) is null
$o$);

drop function pg_temp.tf_unpatch(regprocedure, text, text);
