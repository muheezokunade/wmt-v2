-- public.attend_quran_meeting(p_meeting uuid)
-- Can run it: authenticated, service_role
-- Migrations that create or patch it:
--   20270101090000_quran_circle.sql

CREATE OR REPLACE FUNCTION public.attend_quran_meeting(p_meeting uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare m public.quran_meetings;
begin
  select * into m from public.quran_meetings
    where id = p_meeting and starts_at <= private.rules_now() and private.quran_role(circle_id) is not null;
  if not found then raise exception 'meeting_not_available' using errcode = '42501'; end if;
  insert into public.quran_attendance (meeting_id,circle_id,space_id,user_id)
  values (m.id,m.circle_id,m.space_id,private.current_user_id()) on conflict do nothing;
end $function$;
