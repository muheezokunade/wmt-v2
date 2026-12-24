-- KEEP-TICK (Reviewer, 24 Dec). Until noon on the 1st a member can change the new month's plan, and that day already counts.
-- save_goal replaced a changed action with a new one, so a tick already on it was deleted: changing only the time of a MUST
-- made a fully ticked day a missed one. The action now changes in place and keeps its id, so everything on it stays: the tick
-- and the time it was really made, a tick still waiting on a phone, reactions, and a request to change it.
-- An action that's dropped still takes its tick with it.
-- An admin can approve a change or a removal that same morning. It counts from the 2nd, so the action then has two copies:
-- today's, and one from tomorrow (none for a removal). The app shows and sends back only the newest, so save_goal took today's
-- for one the member had left out, and removed it with its tick. Today's copy now stays unless the action itself is dropped.
-- It replaces one function and holds no table.
do $$
declare
  fn constant regprocedure := 'public.save_goal(jsonb)'::regprocedure;
  def text := pg_get_functiondef(fn);
  c record;
begin
  for c in select * from (values
    ($a$    v_had_old := false;
$a$, $b$    v_had_old := false;
    v_new_id := null;
$b$),
    ($a$        delete from public.tasks where id = v_old.id;              -- not started yet: replace in place
$a$, $b$        v_new_id := v_old.id;              -- KEEP-TICK: nothing before this version to keep, so it changes in place
$b$),
    ($a$    insert into public.tasks
    select c.* from private.task_copy(v_old, v_goal, v_start, v_fields) c
    returning id into v_new_id;
$a$, $b$    if v_new_id is not null then
      -- The insert below is refused by a trigger while the group is paused; so is this.
      if exists (select 1 from public.spaces where id = v_space and status = 'suspended') then
        raise exception 'space_paused' using errcode = 'P0001';
      end if;
      -- Every field v_fields can hold, and what private.task_copy sets itself, but for the id.
      update public.tasks t
         set title = c.title, schedule = c.schedule, days = c.days, anchor = c.anchor, at_time = c.at_time, must = c.must,
             amount = c.amount, target = c.target, excused = c.excused,
             -- Tomorrow's copy still starts tomorrow while today's counts.
             effective_from = case when exists (
                 select 1 from public.tasks e
                  where e.goal_id = v_goal and e.owner_id = v_user and e.series_id = v_old.series_id
                    and e.effective_from < v_old.effective_from and e.effective_to >= v_start)
               then v_old.effective_from else c.effective_from end,
             effective_to = c.effective_to, created_at = c.created_at
        from private.task_copy(v_old, v_goal, v_start, v_fields) c
       where t.id = v_new_id;
    else
      insert into public.tasks
      select c.* from private.task_copy(v_old, v_goal, v_start, v_fields) c
      returning id into v_new_id;
    end if;
$b$),
    ($a$  delete from public.tasks
   where goal_id = v_goal and owner_id = v_user and not (id = any (v_keep)) and effective_from >= v_start;
$a$, $b$  delete from public.tasks x
   where x.goal_id = v_goal and x.owner_id = v_user and not (x.id = any (v_keep)) and x.effective_from >= v_start
     -- KEEP-TICK: not the other copy of an action that was sent, on days the sent one doesn't cover ...
     and not exists (select 1 from public.tasks k
                      where k.goal_id = v_goal and k.owner_id = v_user and k.series_id = x.series_id and k.id = any (v_keep)
                        and (k.effective_to < x.effective_from or k.effective_from > x.effective_to))
     -- ... nor today's copy of one whose removal was approved: the app doesn't show it, so it wasn't left out.
     and (coalesce(x.effective_to, 'infinity') >= (v_month + interval '1 month')::date - 1
          or exists (select 1 from public.tasks o
                      where o.goal_id = v_goal and o.owner_id = v_user and o.series_id = x.series_id and o.id <> x.id));
$b$)) x (was, now)
  loop
    if length(def) - length(replace(def, c.was, '')) <> length(c.was) then
      raise exception 'KEEP-TICK: % has changed; update this migration', fn;
    end if;
    def := replace(def, c.was, c.now);
  end loop;
  execute def;
end $$;
