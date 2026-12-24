-- private.may_hear_family_note(p_file uuid)
-- Can run it: authenticated
-- Migrations that create or patch it:
--   20270222470000_hide_messages.sql

CREATE OR REPLACE FUNCTION private.may_hear_family_note(p_file uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select exists (select 1 from public.family_posts m where m.voice_file_id=p_file and m.author_id is not null and m.hidden_at is null
    and (private.is_family_member(m.family_id)
      or (private.has_role(m.space_id,'{owner,admin,moderator}')
          and exists (select 1 from public.family_reports r where r.message_id=m.id and r.reviewed_at is null))))
$function$;
