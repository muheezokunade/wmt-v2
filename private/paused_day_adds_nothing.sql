-- private.paused_day_adds_nothing(p_space uuid, p_user uuid, p_day date, p_blocked boolean)
-- Can run it: only other database functions
-- Migrations that create or patch it:
--   20270222610000_paused_days_add_nothing.sql

CREATE OR REPLACE FUNCTION private.paused_day_adds_nothing(p_space uuid, p_user uuid, p_day date, p_blocked boolean)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_lock timestamptz := private.lock_at(p_space, p_user, p_day);
begin
  if exists (select 1 from private.free_missed_days where space_id = p_space and user_id = p_user and day = p_day) then return true; end if;
  if not p_blocked
     or v_lock < (select starts_at from private.rule_dates where rule = 'paused_days_add_nothing')
     or exists (select 1 from public.miss_items where space_id = p_space and member_id = p_user and day = p_day) then
    return false;
  end if;
  if not exists (                                                             -- only the fee paused ticking
       select 1 from private.overdue_items(p_space, p_user, v_lock) o
        where not exists (select 1 from public.subscriptions s where s.id = o.id))
     or exists (
       select 1 from private.overdue_items(p_space, p_user, v_lock) o
         join public.miss_items i on i.id = o.id
        where (i.member_id = p_user and i.day < p_day)                        -- still owed for their own earlier missed day
           or exists (select 1 from public.day_results r                      -- or the same note already cost them a day
                       where r.space_id = p_space and r.user_id = p_user and r.day < p_day and r.status = 'missed' and r.blocked
                         and private.lock_at(p_space, p_user, r.day) >=
                             coalesce((select min(q.due_before) from private.deadlines_moved q where q.item_id = i.id), i.due_at))) then
    insert into private.free_missed_days (space_id, user_id, day) values (p_space, p_user, p_day) on conflict do nothing;
    return true;
  end if;
  return false;
end $function$;
