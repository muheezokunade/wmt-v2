-- public.decide_action_request(p_request uuid, p_approve boolean, p_note text)
-- Can run it: authenticated, service_role
-- Migrations that create or patch it:
--   20270222000000_action_requests.sql

CREATE OR REPLACE FUNCTION public.decide_action_request(p_request uuid, p_approve boolean, p_note text DEFAULT NULL::text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_admin uuid := private.current_user_id();
  r public.action_requests;
  v_from date;
  v_title text;
begin
  select * into r from public.action_requests where id = p_request for update;
  if r.id is null then raise exception 'not_found' using errcode = 'P0002'; end if;
  perform private.require_admin(r.space_id);
  if r.status <> 'waiting' then raise exception 'already_decided' using errcode = 'P0001'; end if;
  v_title := left(r.before ->> 'title', 60);

  if p_approve then
    -- Never today or a past day: from her next day.
    v_from := private.member_date(r.space_id, r.user_id) + 1;
    perform private.apply_action_change(r.id, v_from);
    update public.action_requests
       set status = 'approved', effective_from = v_from, decided_by = v_admin, decided_at = now(),
           note = nullif(btrim(coalesce(p_note, '')), '')
     where id = r.id
    returning * into r;
    perform private.queue_notification(r.space_id, r.user_id, 'system',
      case when r.kind = 'delete' then 'Your action is removed' else 'Your change is approved' end,
      left(case when r.kind = 'delete' then '"' || v_title || '" stops from ' else '"' || v_title || '" changes from ' end
           || to_char(v_from, 'Dy FMDD Mon') || '.', 200),
      '/goals', 'action-change-decided:' || r.id);
  else
    if char_length(btrim(coalesce(p_note, ''))) = 0 then raise exception 'note_required' using errcode = '22023'; end if;
    update public.action_requests set status = 'not_approved', decided_by = v_admin, decided_at = now(), note = btrim(p_note)
     where id = r.id
    returning * into r;
    perform private.queue_notification(r.space_id, r.user_id, 'system',
      case when r.kind = 'delete' then 'Your removal wasn''t approved' else 'Your change wasn''t approved' end,
      left('An admin left a note. "' || v_title || '" counts as it is.', 200), '/goals', 'action-change-decided:' || r.id);
  end if;
  insert into public.audit_log (space_id, actor_id, action, target_table, target_id, details)
  values (r.space_id, v_admin, case when p_approve then 'action_change.approved' else 'action_change.not_approved' end,
          'action_requests', r.id, jsonb_build_object('member', r.user_id, 'kind', r.kind, 'from', r.effective_from));
end;
$function$;
