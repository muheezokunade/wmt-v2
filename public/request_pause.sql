-- public.request_pause(p_space uuid, p_start date, p_end date, p_all_actions boolean, p_task_ids uuid[], p_reason text, p_photo uuid)
-- Can run it: authenticated, service_role
-- Migrations that create or patch it:
--   20270221900000_pause_requests.sql
--   20270221935000_pause_overlap.sql

CREATE OR REPLACE FUNCTION public.request_pause(p_space uuid, p_start date, p_end date, p_all_actions boolean, p_task_ids uuid[], p_reason text, p_photo uuid DEFAULT NULL::uuid)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_user uuid := private.current_user_id();
  v_series uuid[] := '{}';
  v_id uuid;
begin
  if v_user is null or not private.is_member(p_space) then raise exception 'not_allowed' using errcode = '42501'; end if;
  if p_start is null or p_end is null or p_start <= private.member_date(p_space, v_user) then
    raise exception 'start_tomorrow' using errcode = '22023';
  end if;
  if p_end < p_start or p_end - p_start + 1 > 30 then raise exception 'one_to_thirty' using errcode = '22023'; end if;
  if char_length(btrim(coalesce(p_reason, ''))) < 20 then raise exception 'reason_too_short' using errcode = '22023'; end if;
  if char_length(btrim(p_reason)) > 1000 then raise exception 'reason_too_long' using errcode = '22023'; end if;
  if not coalesce(p_all_actions, false) then
    v_series := private.pause_series(p_space, v_user, p_task_ids, p_start, p_end);
  end if;
  if p_photo is not null and not exists (
       select 1 from public.files f
        where f.id = p_photo and f.owner_id = v_user and f.space_id = p_space and f.kind = 'pause_photo'
          and f.stored_at is not null and f.removed_at is null) then
    raise exception 'bad_photo' using errcode = '22023';
  end if;
  perform private.lock_pauses(p_space, v_user);  -- PAUSE-OVERLAP
  if private.pause_overlaps(p_space, v_user, p_start, p_end) then raise exception 'overlaps_pause' using errcode = 'P0001'; end if;

  insert into public.pause_requests (space_id, user_id, start_day, end_day, all_actions, task_ids, series_ids, reason, photo_file_id, created_by)
  values (p_space, v_user, p_start, p_end, coalesce(p_all_actions, false),
          case when coalesce(p_all_actions, false) then '{}' else p_task_ids end, v_series, btrim(p_reason), p_photo, v_user)
  returning id into v_id;
  insert into public.audit_log (space_id, actor_id, action, target_table, target_id, details)
  values (p_space, v_user, 'pause.requested', 'pause_requests', v_id,
          jsonb_build_object('start', p_start, 'end', p_end, 'all_actions', coalesce(p_all_actions, false),
                             'actions', cardinality(v_series), 'photo', p_photo is not null));
  return v_id;
end;
$function$;
