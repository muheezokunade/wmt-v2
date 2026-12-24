-- private.tell_family_ready()
-- Can run it: only other database functions
-- Trigger: family_ready on buddy_family_members
-- Migrations that create or patch it:
--   20270222440000_family_and_buddy_ready.sql

CREATE OR REPLACE FUNCTION private.tell_family_ready()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_name text := (select name from public.buddy_families where id = new.family_id);
begin
  -- Not to an admin who placed themselves.
  if private.current_user_id() is null or private.current_user_id() = new.user_id or v_name is null then return null; end if;
  perform private.queue_notification(new.space_id, new.user_id, 'system', left('You''re in the ' || v_name || ' family', 80),
    case when new.joined_on > private.member_today(new.user_id) then 'You join them tomorrow. ' else '' end
      || 'They''re the people you''ll do WMT with. See who they are and say salam.',
    '/community/family', 'family-ready:' || new.id);
  return null;
end $function$;
