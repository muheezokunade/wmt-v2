-- Undo COME-BACK (20270223016000) by itself. Run as a one-off: psql -v ON_ERROR_STOP=1 -1 -f. Afterwards remove its row
-- from supabase_migrations.schema_migrations if it should be applied again later. Staging first; on production only with
-- Muheez.
-- refresh_streak and streak_xp get their bodies from before it, wrapped's longest run goes back, my_day loses its one key (found exactly once, or it
-- stops), the two functions and the rule date go, and member_stats.streak_from goes. Then every streak is counted again
-- the old way: one that had come back drops to the days since its miss. Nothing paid is taken back, the missed days stay
-- as they are, and nothing else is touched.
do $$
declare
  v_def text := pg_get_functiondef('public.wrapped(uuid,integer)'::regprocedure);
  c_old constant text := $o$             sum(case when r.status = 'missed' then 1 else 0 end) over (order by r.day) as breaks
        from public.day_results r
$o$;
  c_new constant text := $n$             sum(case when r.status = 'missed' and not r.day = any (b.bridged) then 1 else 0 end) over (order by r.day) as breaks
        from public.day_results r, (select x.bridged from private.streak_run(p_space, v_user) x) b   -- COME-BACK
$n$;
begin
  if (length(v_def) - length(replace(v_def, c_new, ''))) / length(c_new) <> 1 then
    raise exception 'COME-BACK undo: wrapped is not as COME-BACK left it; nothing was changed';
  end if;
  execute replace(v_def, c_new, c_old);
end $$;

do $$
declare
  v_def text := pg_get_functiondef('public.my_day(uuid)'::regprocedure);
  c_new constant text := E'    ''come_back'', private.come_back(p_space, v_user, v_day),   -- COME-BACK\n';
begin
  if (length(v_def) - length(replace(v_def, c_new, ''))) / length(c_new) <> 1 then
    raise exception 'COME-BACK undo: my_day is not as COME-BACK left it; nothing was changed';
  end if;
  execute replace(v_def, c_new, '');
end $$;

CREATE OR REPLACE FUNCTION private.refresh_streak(p_space uuid, p_user uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_streak integer;
  v_last date;
  v_missed date;
  v_carry integer;
  v_carry_at date;
begin
  select carried_streak, carried_at into v_carry, v_carry_at
    from public.member_stats where space_id = p_space and user_id = p_user;
  select coalesce(max(day), '-infinity') into v_missed
    from public.day_results where space_id = p_space and user_id = p_user and status = 'missed';
  if v_carry_at is not null and v_missed <= v_carry_at then
    select v_carry + count(*) filter (where status in ('met', 'perfect') and day > v_carry_at), max(day)
      into v_streak, v_last
      from public.day_results where space_id = p_space and user_id = p_user;
  else
    select count(*) filter (where status in ('met', 'perfect') and day > v_missed), max(day)
      into v_streak, v_last
      from public.day_results where space_id = p_space and user_id = p_user;
  end if;
  insert into public.member_stats as m (space_id, user_id, streak, best_streak, last_closed_day)
  values (p_space, p_user, v_streak, v_streak, v_last)
  on conflict (space_id, user_id) do update
    set streak = excluded.streak, best_streak = greatest(m.best_streak, excluded.streak),
        last_closed_day = excluded.last_closed_day, updated_at = now();
end;
$function$

;

CREATE OR REPLACE FUNCTION private.streak_xp()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  n integer;
begin
  foreach n in array array[7, 30, 100, 365] loop
    if new.streak >= n and coalesce(old.streak, 0) < n then
      perform private.award_xp(new.space_id, new.user_id, 'streak_' || n,
        format('streak-%s:%s', n, coalesce(new.last_closed_day, private.member_date(new.space_id, new.user_id)) - (new.streak - 1)),
        new.last_closed_day);
    end if;
  end loop;
  return null;
end;
$function$

;

drop function private.come_back(uuid, uuid, date);
drop function private.streak_run(uuid, uuid);
delete from private.rule_dates where rule = 'come_back';
alter table public.member_stats drop column streak_from;

do $$ declare r record; begin
  for r in select space_id, user_id from public.member_stats loop perform private.refresh_streak(r.space_id, r.user_id); end loop;
end $$;
