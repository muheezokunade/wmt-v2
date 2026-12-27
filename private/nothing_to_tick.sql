-- private.nothing_to_tick(p_space uuid, p_user uuid, p_day date)
-- Can run it: only other database functions
-- Migrations that create or patch it:
--   20270222897600_members_filters.sql

CREATE OR REPLACE FUNCTION private.nothing_to_tick(p_space uuid, p_user uuid, p_day date)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_excused boolean;
  v_partial boolean;
  v_aside text[];
  v_starts date;
begin
  -- Their first counted day is still to come (RULES-FIRST): nothing shows yet.
  if not private.shows_on(p_space, p_user, p_day) then
    return jsonb_build_object('why', 'starts', 'on', (select r.first_day from private.rules_first r
                                                       where r.space_id = p_space and r.user_id = p_user and p_day >= r.since
                                                       order by r.since desc limit 1));
  end if;
  -- What today holds before anything is set aside, as private.tasks_on reads it (kept in step with it), and why each one
  -- is set aside. Read once per member: most have neither excused days nor a partial pause, and then nothing is set aside.
  v_excused := private.is_excused(p_user, p_day);
  v_partial := exists (select 1 from public.pause_requests r
                        where r.space_id = p_space and r.user_id = p_user and r.status = 'approved' and not r.all_actions
                          and p_day between r.effective_from and r.end_day);
  select array_agg(case when not v_excused and not v_partial then null
                        else private.set_aside_reason(p_space, p_user, t.series_id, t.excused, p_day) end) into v_aside
    from public.tasks t
    left join public.goals g on g.id = t.goal_id
   where t.space_id = p_space and t.owner_id = p_user
     and t.builtin is distinct from 'taraweeh'
     and (case when t.builtin is not null
               then coalesce((select s.salah_built_in from public.space_settings s where s.space_id = p_space), false)
               else g.month = date_trunc('month', p_day)::date and (g.dropped_from is null or p_day < g.dropped_from)
          end)
     and p_day >= t.effective_from and (t.effective_to is null or p_day <= t.effective_to)
     and case t.schedule
           when 'daily' then true
           when 'weekdays' then extract(isodow from p_day) between 1 and 5
           else extract(dow from p_day)::smallint = any (t.days)
         end;
  if array_position(v_aside, null) is not null then return null; end if;   -- something to tick
  if 'excused' = any (v_aside) then return null; end if;   -- their own excused days: not in the list, and nothing hints at it
  if 'paused' = any (v_aside) then return jsonb_build_object('why', 'paused'); end if;
  -- Actions that start on a later day.
  select min(t.effective_from) into v_starts
    from public.tasks t
    left join public.goals g on g.id = t.goal_id
   where t.space_id = p_space and t.owner_id = p_user and t.effective_from > p_day
     and t.builtin is distinct from 'taraweeh'
     and (t.builtin is not null or (g.month >= date_trunc('month', p_day)::date and g.dropped_from is null));
  if v_starts is not null then return jsonb_build_object('why', 'starts', 'on', v_starts); end if;
  if not exists (select 1 from public.goals g
                  where g.space_id = p_space and g.owner_id = p_user and g.month = date_trunc('month', p_day)::date
                    and (g.dropped_from is null or p_day < g.dropped_from)) then
    return jsonb_build_object('why', 'no_goals');
  end if;
  return jsonb_build_object('why', null);
end;
$function$;
