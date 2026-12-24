-- public.report_family_message(p_message uuid, p_reason text)
-- Can run it: authenticated, service_role
-- Migrations that create or patch it:
--   20270222470000_hide_messages.sql

CREATE OR REPLACE FUNCTION public.report_family_message(p_message uuid, p_reason text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare m public.family_posts;
begin
  select * into m from public.family_posts where id=p_message and kind='text' and hidden_at is null;
  if m.id is null or m.author_id=private.current_user_id() or not coalesce(private.is_family_member(m.family_id),false) then
    raise exception 'message_unavailable' using errcode='42501';
  end if;
  if exists (select 1 from public.family_reports where message_id=m.id and reporter_id=private.current_user_id() and reviewed_at is not null) then
    raise exception 'already_reviewed' using errcode='22023';
  end if;
  insert into public.family_reports(message_id,reporter_id,reason)
  values (m.id,private.current_user_id(),btrim(p_reason)) on conflict do nothing;
end $function$;
