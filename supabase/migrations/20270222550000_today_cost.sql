-- TODAY-COST (#27, the 1,000-member audit): opening Today got slower as ticks and members grew.
--
-- 1. private.tasks_on returns a member's actions for one day: about ten. Postgres assumed 1,000, so it read a month of
--    ticks to match them instead of looking up each one. (A later "create or replace" of tasks_on must keep "rows 10".)
alter function private.tasks_on(uuid, uuid, date) rows 10;

-- 2. private.shares_family asked who the reader is once for every row of buddy_family_members it passed: about 8,500
--    times for one opening of Today with 1,000 members. It now asks once. The rule itself is unchanged.
do $$
declare
  v_def text := pg_get_functiondef('private.shares_family(uuid, uuid)'::regprocedure);
  v_old constant text := 'mine.user_id = private.current_user_id()';
begin
  if (length(v_def) - length(replace(v_def, v_old, ''))) / length(v_old) <> 1 then
    raise exception 'shares_family is not as expected: read it before changing it';
  end if;
  execute replace(v_def, v_old, 'mine.user_id = (select private.current_user_id())');
end $$;
