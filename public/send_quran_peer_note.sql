-- public.send_quran_peer_note(p_circle uuid, p_recipient uuid, p_kind text, p_body text)
-- Can run it: authenticated, service_role
-- Migrations that create or patch it:
--   20270101090000_quran_circle.sql

CREATE OR REPLACE FUNCTION public.send_quran_peer_note(p_circle uuid, p_recipient uuid, p_kind text, p_body text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if private.quran_role(p_circle) is null then raise exception 'circle_role_required' using errcode = '42501'; end if;
  insert into public.quran_peer_notes (circle_id,space_id,sender_id,recipient_id,kind,body)
  select m.circle_id,m.space_id,private.current_user_id(),m.user_id,p_kind,btrim(p_body)
  from public.quran_circle_members m
  join public.memberships s on s.space_id = m.space_id and s.user_id = m.user_id and s.status = 'active'
  where m.circle_id = p_circle and m.user_id = p_recipient and m.status = 'active';
  if not found then raise exception 'circle_member_not_available' using errcode = '42501'; end if;
end $function$;
