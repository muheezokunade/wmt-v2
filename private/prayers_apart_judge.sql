-- private.prayers_apart_judge(p_space uuid, p_user uuid, p_day date, p_blocked boolean)
-- Can run it: only other database functions
-- Migrations that create or patch it:
--   20270222997500_prayers_apart.sql
--   20270222997597_solah_perfect.sql

CREATE OR REPLACE FUNCTION private.prayers_apart_judge(p_space uuid, p_user uuid, p_day date, p_blocked boolean)
 RETURNS TABLE(status text, total integer, done integer, pct integer, must_missed boolean, due integer, prayers_done integer, prayers_left text[], compulsory boolean)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  c record;
  v_std integer;
  v_rule boolean;
  v_left boolean;
  v_status text;
begin
  select s.daily_standard_pct, s.non_negotiable_miss_is_missed_day into v_std, v_rule
    from public.space_settings s where s.space_id = p_space;
  v_std := coalesce(v_std, 80);
  v_rule := coalesce(v_rule, true);
  select * into c from private.prayers_apart_counts(p_space, p_user, p_day);
  v_left := c.compulsory and c.prayers_done < c.due;
  v_status := case
    when p_blocked then 'missed'                                   -- DEC-21, as before
    when v_left then 'missed'                                      -- a due prayer left unticked
    when c.own_must_missed and v_rule then 'missed'                -- an own MUST
    when c.own_total = 0 then case                                 -- no own action: the prayers decide it
      when c.due > 0 and c.prayers_done = c.due then 'perfect'
      when c.due > 0 and c.prayers_done > 0 then 'met'             -- only on the prayers' first day (v_left is false)
      when c.due > 0 then 'no_tasks'                               -- the first day, nothing ticked (FIRST-PRAYERS)
      when c.excused then 'perfect'                                -- excused, nothing of her own: the same row as all five
      else 'no_tasks' end
    when c.own_done = c.own_total and (c.prayers_done = c.due or not c.compulsory) then 'perfect'   -- SOLAH-PERFECT (the first day too)
    when c.own_done * 100 >= v_std * c.own_total then 'met'
    else 'missed'
  end;
  return query select v_status, c.own_total, c.own_done,
    case when c.own_total > 0 then floor(c.own_done * 100.0 / c.own_total)::integer
         when v_status in ('met', 'perfect') then 100 else 0 end,
    v_left or c.own_must_missed, c.due, c.prayers_done, c.prayers_left, c.compulsory;
end;
$function$;
