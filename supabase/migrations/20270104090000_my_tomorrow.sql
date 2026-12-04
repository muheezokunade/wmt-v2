-- D-16: a lively Today for a new member or an empty day (issue #27, 3 Dec). When the open day has
-- no actions, Today previews tomorrow instead of a bare 0%: the actions that start tomorrow (the
-- five built-in prayers and the starter plan) with their times, and a welcome on the first day.
--
-- my_tomorrow(space): the day after the member's open day (the same open day as my_day), its
-- actions, and whether the member has never had a day with actions
-- (first_day; empty days closed as no_tasks don't count). Read only.

create function public.my_tomorrow(p_space uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_user uuid := private.current_user_id();
  v_now timestamptz := private.rules_now();
  v_tz text;
  v_day date;
  v_tasks jsonb;
begin
  if v_user is null then raise exception 'not_signed_in' using errcode = '42501'; end if;
  if not private.is_member(p_space) then raise exception 'not_allowed' using errcode = '42501'; end if;

  -- The open day, exactly as my_day finds it; tomorrow is the day after.
  v_tz := private.member_time_zone(p_space, v_user);
  v_day := (v_now at time zone v_tz)::date;
  if v_now < private.lock_at(p_space, v_user, v_day - 1) then
    v_day := v_day - 1;
  end if;
  v_day := v_day + 1;

  select coalesce(jsonb_agg(jsonb_build_object(
           'id', t.id, 'title', t.title, 'anchor', t.anchor, 'at_time', to_char(t.at_time, 'HH24:MI'),
           'must', t.must, 'goal_id', t.goal_id, 'pillar', coalesce(g.pillar, 'faith'), 'builtin', t.builtin,
           'done', false)
           order by t.title), '[]'::jsonb)
    into v_tasks
    from private.tasks_on(p_space, v_user, v_day) t
    left join public.goals g on g.id = t.goal_id;

  return jsonb_build_object(
    'day', v_day,
    'tasks', v_tasks,
    'first_day', not exists (select 1 from public.day_results r where r.space_id = p_space and r.user_id = v_user
                                                 and r.status <> 'no_tasks')
  );
end;
$$;

revoke execute on function public.my_tomorrow(uuid) from public, anon;
grant execute on function public.my_tomorrow(uuid) to authenticated;
