-- private.full_pause_replaces_some(p_space uuid, p_user uuid, p_start date, p_end date, p_by uuid)
-- Can run it: only other database functions
-- Migrations that create or patch it:
--   20270222897000_pause_prayers.sql

CREATE OR REPLACE FUNCTION private.full_pause_replaces_some(p_space uuid, p_user uuid, p_start date, p_end date, p_by uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  r public.pause_requests;
  v_after uuid;
begin
  for r in select * from public.pause_requests
            where space_id = p_space and user_id = p_user and status = 'approved' and not all_actions
              and effective_from <= p_end and end_day >= p_start
            order by effective_from
            for update
  loop
    if r.end_day > p_end then
      insert into public.pause_requests (space_id, user_id, start_day, end_day, all_actions, task_ids, series_ids, reason,
                                         photo_file_id, status, effective_from, created_by, decided_by, decided_at, note)
      values (r.space_id, r.user_id, p_end + 1, r.end_day, false, r.task_ids, r.series_ids, r.reason,
              r.photo_file_id, 'approved', p_end + 1, r.created_by, p_by, now(), r.note)
      returning id into v_after;
      insert into public.audit_log (space_id, actor_id, action, target_table, target_id, details)
      values (p_space, p_by, 'pause.kept_after_full', 'pause_requests', v_after,
              jsonb_build_object('member', p_user, 'from_request', r.id, 'from', p_end + 1, 'end', r.end_day));
    end if;
    if r.effective_from >= p_start then
      update public.pause_requests set status = 'cancelled' where id = r.id;
    else
      update public.pause_requests set end_day = p_start - 1 where id = r.id;
    end if;
    insert into public.audit_log (space_id, actor_id, action, target_table, target_id, details)
    values (p_space, p_by, 'pause.replaced_by_full', 'pause_requests', r.id,
            jsonb_build_object('member', p_user, 'from', p_start, 'was_end', r.end_day));
  end loop;
end;
$function$;
