-- private.queue_notification(p_space uuid, p_user uuid, p_kind text, p_title text, p_body text, p_url text, p_key text, p_urgent boolean, p_topic text)
-- Can run it: only other database functions
-- Migrations that create or patch it:
--   20261214090000_notifications.sql
--   20270221118000_f20_notifications.sql
--   20270221191500_f07_jobs_no_member.sql
--   20270221720000_notif_123.sql
--   20270222166000_deactivate_member.sql

CREATE OR REPLACE FUNCTION private.queue_notification(p_space uuid, p_user uuid, p_kind text, p_title text, p_body text, p_url text, p_key text, p_urgent boolean DEFAULT false, p_topic text DEFAULT NULL::text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if p_user is null then
    return;
  end if;
  -- DEACTIVATE: nothing goes to someone who is away.
  if exists (select 1 from public.memberships ms where ms.space_id = p_space and ms.user_id = p_user and ms.status = 'deactivated') then
    return;
  end if;
  -- NOTIF: a topic she turned off sends nothing.
  if p_topic is not null and exists (select 1 from public.notification_settings s
                                      where s.user_id = p_user and s.topic = p_topic and not s.enabled) then
    return;
  end if;
  insert into public.notifications (space_id, user_id, kind, title, body, url, dedupe_key, urgent, send_after, push_status, topic)
  values (p_space, p_user, p_kind, p_title, p_body, coalesce(p_url, '/today'), p_key, p_urgent,
          case when p_urgent then private.rules_now() else private.after_quiet_hours(p_space, p_user, private.rules_now()) end,
          case when (select push_enabled from public.profiles where id = p_user) then 'queued' else 'off' end, p_topic)
  on conflict (space_id, user_id, dedupe_key) do nothing;
end;
$function$;
