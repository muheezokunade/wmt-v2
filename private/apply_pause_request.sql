-- private.apply_pause_request(p_request uuid, p_from date, p_by uuid, p_note text)
-- Can run it: only other database functions
-- Migrations that create or patch it:
--   20270221900000_pause_requests.sql
--   20270221935000_pause_overlap.sql

CREATE OR REPLACE FUNCTION private.apply_pause_request(p_request uuid, p_from date, p_by uuid, p_note text)
 RETURNS pause_requests
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  r public.pause_requests;
  v_pause uuid;
begin
  select * into r from public.pause_requests where id = p_request for update;
  if p_from > r.end_day then raise exception 'too_late' using errcode = 'P0001'; end if;
  perform private.lock_pauses(r.space_id, r.user_id);  -- PAUSE-OVERLAP
  if private.pause_overlaps(r.space_id, r.user_id, p_from, r.end_day, r.id) then
    raise exception 'overlaps_pause' using errcode = 'P0001';
  end if;
  if r.all_actions then
    insert into public.pauses (space_id, user_id, start_day, end_day) values (r.space_id, r.user_id, p_from, r.end_day)
    returning id into v_pause;
  end if;
  update public.pause_requests
     set status = 'approved', effective_from = p_from, pause_id = v_pause, decided_by = p_by, decided_at = now(),
         note = nullif(btrim(coalesce(p_note, '')), '')
   where id = r.id
  returning * into r;
  return r;
end;
$function$;
