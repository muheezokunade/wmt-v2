-- public.cancel_booked_pause(p_pause uuid)
-- Can run it: authenticated, service_role
-- Migrations that create or patch it:
--   20270221960000_pause_followups.sql

CREATE OR REPLACE FUNCTION public.cancel_booked_pause(p_pause uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_user uuid := private.current_user_id();
  p public.pauses;
begin
  select * into p from public.pauses where id = p_pause and user_id = v_user for update;
  if p.id is null or not private.is_member(p.space_id) or p.cancelled_at is not null
     or exists (select 1 from public.pause_requests r where r.pause_id = p.id) then
    raise exception 'not_found' using errcode = 'P0002';
  end if;
  if p.start_day <= private.member_date(p.space_id, v_user) then
    raise exception 'already_started' using errcode = 'P0001';
  end if;
  update public.pauses set cancelled_at = now() where id = p.id;
  insert into public.audit_log (space_id, actor_id, action, target_table, target_id, details)
  values (p.space_id, v_user, 'pause.cancelled', 'pauses', p.id, jsonb_build_object('start', p.start_day, 'end', p.end_day, 'was', 'booked'));
end;
$function$;
