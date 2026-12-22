-- public.decide_pause_request(p_request uuid, p_approve boolean, p_note text)
-- Can run it: authenticated, service_role
-- Migrations that create or patch it:
--   20270221900000_pause_requests.sql

CREATE OR REPLACE FUNCTION public.decide_pause_request(p_request uuid, p_approve boolean, p_note text DEFAULT NULL::text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_admin uuid := private.current_user_id();
  r public.pause_requests;
  v_from date;
begin
  select * into r from public.pause_requests where id = p_request for update;
  if r.id is null then raise exception 'not_found' using errcode = 'P0002'; end if;
  perform private.require_admin(r.space_id);
  if r.status <> 'waiting' then raise exception 'already_decided' using errcode = 'P0001'; end if;

  if p_approve then
    -- Approved on or after the start day: the days before counted, so it starts tomorrow (her time).
    v_from := greatest(r.start_day, private.member_date(r.space_id, r.user_id) + 1);
    r := private.apply_pause_request(r.id, v_from, v_admin, p_note);
    perform private.queue_notification(r.space_id, r.user_id, 'system', 'Your pause is approved',
      left(case when r.all_actions then 'Paused ' else 'Your chosen actions are paused ' end
           || private.pause_dates(r.effective_from, r.end_day) || '. Your streak is safe.', 200),
      '/you/grace/pause', 'pause-decided:' || r.id);
  else
    if char_length(btrim(coalesce(p_note, ''))) = 0 then raise exception 'note_required' using errcode = '22023'; end if;
    update public.pause_requests set status = 'not_approved', decided_by = v_admin, decided_at = now(), note = btrim(p_note)
     where id = r.id
    returning * into r;
    perform private.queue_notification(r.space_id, r.user_id, 'system', 'Your pause wasn''t approved',
      left('An admin left a note. Your actions count as normal.', 200), '/you/grace/pause', 'pause-decided:' || r.id);
  end if;
  insert into public.audit_log (space_id, actor_id, action, target_table, target_id, details)
  values (r.space_id, v_admin, case when p_approve then 'pause.approved' else 'pause.not_approved' end, 'pause_requests', r.id,
          jsonb_build_object('member', r.user_id, 'from', r.effective_from, 'end', r.end_day, 'all_actions', r.all_actions));
end;
$function$;
