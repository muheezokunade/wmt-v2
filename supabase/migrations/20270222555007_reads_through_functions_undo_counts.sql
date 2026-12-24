-- READS-THROUGH-FUNCTIONS, the last part: "Undo a missed day" shows the percentage.
do $$
declare
  v_fn regprocedure := 'public.missed_days_for_admin(uuid)'::regprocedure;
  def text := pg_get_functiondef(v_fn);
  v_old text := $o$'done', r.tasks_done, 'total', r.tasks_total, $o$;
begin
  if (length(def) - length(replace(def, v_old, ''))) <> length(v_old) then
    raise exception 'READS-THROUGH-FUNCTIONS: % has changed; update this migration', v_fn;
  end if;
  execute replace(def, v_old, '');
end $$;
