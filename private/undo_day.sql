-- private.undo_day(p_space uuid, p_user uuid, p_day date, p_reason text, p_by uuid, p_batch uuid, p_followed boolean)
-- Can run it: only other database functions
-- Migrations that create or patch it:
--   20270222060000_undo_missed_day.sql

CREATE OR REPLACE FUNCTION private.undo_day(p_space uuid, p_user uuid, p_day date, p_reason text, p_by uuid, p_batch uuid, p_followed boolean)
 RETURNS date[]
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_next record;
  v_blocked jsonb;
  v_kept date[] := '{}';
begin
  -- Which days this one blocked, before its items are cancelled: whoever owed something for it (the member, and the
  -- buddy for the buddy note), on a missed day whose lock found that item overdue.
  select coalesce(jsonb_agg(jsonb_build_object('user', r.user_id, 'day', r.day) order by r.day, r.user_id), '[]'::jsonb) into v_blocked
    from (select distinct owner_id from public.miss_items where space_id = p_space and member_id = p_user and day = p_day) o
    join public.day_results r on r.space_id = p_space and r.user_id = o.owner_id and r.day > p_day and r.status = 'missed' and r.blocked
   where exists (select 1 from private.overdue_items(p_space, r.user_id, private.lock_at(p_space, r.user_id, r.day)) i
                   join public.miss_items m on m.id = i.id
                  where m.member_id = p_user and m.day = p_day);

  insert into public.missed_day_undos (space_id, user_id, day, undone_at, batch, followed)
  values (p_space, p_user, p_day, private.rules_now(), p_batch, p_followed);
  perform private.close_member_day(p_space, p_user, p_day);
  insert into public.audit_log (space_id, actor_id, action, target_table, target_id, details)
  values (p_space, p_by, 'missed_day.undone', 'day_results', p_user,
          jsonb_build_object('day', p_day, 'followed', p_followed, 'batch', p_batch)
            || case when p_followed then '{}'::jsonb else jsonb_build_object('reason', p_reason) end);

  for v_next in select (x ->> 'user')::uuid as user_id, (x ->> 'day')::date as day from jsonb_array_elements(v_blocked) x loop
    -- Already undone on the way here, still blocked by something else, or with the pardon panel: left alone.
    continue when not exists (select 1 from public.day_results where space_id = p_space and user_id = v_next.user_id and day = v_next.day and status = 'missed')
      or exists (select 1 from private.overdue_items(p_space, v_next.user_id, private.lock_at(p_space, v_next.user_id, v_next.day)))
      or exists (select 1 from public.pardon_requests where space_id = p_space and member_id = v_next.user_id and day = v_next.day and status = 'open');
    if v_next.user_id = p_by then
      v_kept := v_kept || v_next.day;                        -- nobody undoes their own, not even this way
    else
      v_kept := v_kept || private.undo_day(p_space, v_next.user_id, v_next.day, p_reason, p_by, p_batch, true);
    end if;
  end loop;
  return v_kept;
end;
$function$;
