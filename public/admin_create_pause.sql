-- public.admin_create_pause(p_space uuid, p_member uuid, p_start date, p_end date, p_all_actions boolean, p_task_ids uuid[], p_reason text)
-- Can run it: authenticated, service_role
-- Migrations that create or patch it:
--   20270221900000_pause_requests.sql
--   20270221935000_pause_overlap.sql
--   20270222897000_pause_prayers.sql

CREATE OR REPLACE FUNCTION public.admin_create_pause(p_space uuid, p_member uuid, p_start date, p_end date, p_all_actions boolean, p_task_ids uuid[], p_reason text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_admin uuid := private.current_user_id();
  v_series uuid[] := '{}';
  r public.pause_requests;
begin
  perform private.require_admin(p_space);
  if not exists (select 1 from public.memberships m where m.space_id = p_space and m.user_id = p_member and m.status = 'active') then
    raise exception 'not_a_member' using errcode = '22023';
  end if;
  if p_start is null or p_end is null or p_start < private.member_date(p_space, p_member) then
    raise exception 'start_today' using errcode = '22023';
  end if;
  if p_end < p_start or p_end - p_start + 1 > 30 then raise exception 'one_to_thirty' using errcode = '22023'; end if;
  if char_length(btrim(coalesce(p_reason, ''))) < 20 then raise exception 'reason_too_short' using errcode = '22023'; end if;
  if char_length(btrim(p_reason)) > 1000 then raise exception 'reason_too_long' using errcode = '22023'; end if;
  if not coalesce(p_all_actions, false) then
    v_series := private.pause_series(p_space, p_member, p_task_ids, p_start, p_end);
  end if;
  perform private.lock_pauses(p_space, p_member);  -- PAUSE-OVERLAP
  if coalesce(p_all_actions, false) then perform private.full_pause_replaces_some(p_space, p_member, p_start, p_end, v_admin); end if;  -- PAUSE-PRAYERS
  if private.pause_overlaps(p_space, p_member, p_start, p_end) then raise exception 'overlaps_pause' using errcode = 'P0001'; end if;

  insert into public.pause_requests (space_id, user_id, start_day, end_day, all_actions, task_ids, series_ids, reason, created_by)
  values (p_space, p_member, p_start, p_end, coalesce(p_all_actions, false),
          case when coalesce(p_all_actions, false) then '{}' else p_task_ids end, v_series, btrim(p_reason), v_admin)
  returning * into r;
  r := private.apply_pause_request(r.id, p_start, v_admin, null);
  perform private.queue_notification(p_space, p_member, 'system', 'An admin paused you',
    left(case when r.all_actions then 'Paused ' else 'Some of your actions are paused ' end
         || private.pause_dates(r.effective_from, r.end_day) || '. Your streak is safe.', 200),
    '/you/grace/pause', 'pause-decided:' || r.id);
  insert into public.audit_log (space_id, actor_id, action, target_table, target_id, details)
  values (p_space, v_admin, 'pause.created_by_admin', 'pause_requests', r.id,
          jsonb_build_object('member', p_member, 'from', r.effective_from, 'end', r.end_day, 'all_actions', r.all_actions));
  return r.id;
end;
$function$;
