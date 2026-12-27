-- private.first_prayers_judge(p_space uuid, p_user uuid, p_day date)
-- Can run it: only other database functions
-- Migrations that create or patch it:
--   20270222898000_first_prayers.sql

CREATE OR REPLACE FUNCTION private.first_prayers_judge(p_space uuid, p_user uuid, p_day date)
 RETURNS TABLE(status text, total integer, done integer, pct integer, must_missed boolean)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_std integer;
  v_rule boolean;
  a_total integer; a_done integer; a_prayers_done integer;
  b_total integer; b_done integer;
  v_must boolean;   -- own MUSTs only: an unticked prayer marked MUST doesn't count today, either way
  a_status text;
  b_status text;
begin
  select s.daily_standard_pct, s.non_negotiable_miss_is_missed_day into v_std, v_rule
    from public.space_settings s where s.space_id = p_space;
  v_std := coalesce(v_std, 80);
  v_rule := coalesce(v_rule, true);
  select count(*), count(*) filter (where x.done), count(*) filter (where x.prayer and x.done),
         count(*) filter (where not x.prayer), count(*) filter (where x.done and not x.prayer),
         coalesce(bool_or(x.must and not x.done and not x.prayer), false)
    into a_total, a_done, a_prayers_done, b_total, b_done, v_must
    from (select t.builtin is not null as prayer, coalesce(d.done, false) as done, t.must
            from private.tasks_on(p_space, p_user, p_day) t
            left join public.task_days d on d.task_id = t.id and d.day = p_day) x;
  a_status := private.day_status_of(a_total, a_done, v_must, v_std, v_rule);
  b_status := private.day_status_of(b_total, b_done, v_must, v_std, v_rule);

  if b_total = 0 then                                    -- no actions of their own: today's rule, but never missed for prayers alone
    if a_status = 'missed' and a_prayers_done = 0 then
      return query select 'no_tasks'::text, 0, 0, 0, false;
    else
      return query select a_status, a_total, a_done, floor(a_done * 100.0 / nullif(a_total, 0))::integer, v_must;
    end if;
    return;
  end if;
  if array_position(array['missed', 'met', 'perfect'], b_status) > array_position(array['missed', 'met', 'perfect'], a_status) then
    return query select b_status, b_total, b_done, floor(b_done * 100.0 / b_total)::integer, v_must;
  else
    return query select a_status, a_total, a_done, floor(a_done * 100.0 / nullif(a_total, 0))::integer, v_must;
  end if;
end;
$function$;
