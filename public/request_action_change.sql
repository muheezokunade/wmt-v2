-- public.request_action_change(p_task uuid, p_kind text, p_after jsonb, p_reason text, p_photo uuid)
-- Can run it: authenticated, service_role
-- Migrations that create or patch it:
--   20270222000000_action_requests.sql

CREATE OR REPLACE FUNCTION public.request_action_change(p_task uuid, p_kind text, p_after jsonb, p_reason text, p_photo uuid DEFAULT NULL::uuid)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_user uuid := private.current_user_id();
  t public.tasks;
  g public.goals;
  v_today date;
  v_before jsonb;
  v_after jsonb;
  v_id uuid;
begin
  if v_user is null then raise exception 'not_allowed' using errcode = '42501'; end if;
  select * into t from public.tasks where id = p_task and owner_id = v_user and builtin is null and goal_id is not null;
  if t.id is null or not private.is_member(t.space_id) then raise exception 'not_found' using errcode = 'P0002'; end if;
  v_today := private.member_date(t.space_id, v_user);
  select * into g from public.goals where id = t.goal_id;
  -- Hers, still counting today or later, on a goal she hasn't dropped.
  if coalesce(t.effective_to, v_today) < v_today or (g.dropped_from is not null and g.dropped_from <= v_today + 1) then
    raise exception 'not_found' using errcode = 'P0002';
  end if;
  if p_kind not in ('edit', 'delete') then raise exception 'bad_kind' using errcode = '22023'; end if;
  -- In the month-end window (noon on the last day to noon on the 1st) she changes her plan herself, as now.
  if private.goal_window_open(g.month, v_user) or private.goal_window_open((g.month + interval '1 month')::date, v_user) then
    raise exception 'edit_directly' using errcode = 'P0001';
  end if;
  if exists (select 1 from public.action_requests a where a.series_id = t.series_id and a.status = 'waiting') then
    raise exception 'already_waiting' using errcode = 'P0001';
  end if;
  if char_length(btrim(coalesce(p_reason, ''))) < 20 then raise exception 'reason_too_short' using errcode = '22023'; end if;
  if char_length(btrim(p_reason)) > 1000 then raise exception 'reason_too_long' using errcode = '22023'; end if;
  if p_photo is not null and not exists (
       select 1 from public.files f
        where f.id = p_photo and f.owner_id = v_user and f.space_id = t.space_id and f.kind = 'pause_photo'
          and f.stored_at is not null and f.removed_at is null) then
    raise exception 'bad_photo' using errcode = '22023';
  end if;

  v_before := private.action_snapshot(t);
  if p_kind = 'edit' then
    v_after := private.action_after(v_before, p_after);
    if v_after = v_before then raise exception 'no_change' using errcode = '22023'; end if;
  end if;

  insert into public.action_requests (space_id, user_id, kind, task_id, series_id, goal_id, before, after, reason, photo_file_id)
  values (t.space_id, v_user, p_kind, t.id, t.series_id, t.goal_id, v_before, v_after, btrim(p_reason), p_photo)
  returning id into v_id;
  insert into public.audit_log (space_id, actor_id, action, target_table, target_id, details)
  values (t.space_id, v_user, 'action_change.requested', 'action_requests', v_id,
          jsonb_build_object('kind', p_kind, 'series', t.series_id, 'photo', p_photo is not null));
  return v_id;
end;
$function$;
