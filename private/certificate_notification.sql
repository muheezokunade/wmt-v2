-- private.certificate_notification()
-- Can run it: only other database functions
-- Trigger: certificates_notify on certificates
-- Migrations that create or patch it:
--   20270221730000_notif45_celebrations_replies.sql

CREATE OR REPLACE FUNCTION private.certificate_notification()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_topic text;
  v_title text;
  v_body text;
  v_url text;
begin
  if new.revoked_at is not null
     or new.issued_at < private.rules_now() - interval '1 day'
     or new.detail = 'Reached in WMT before the new app' then
    return null;
  end if;
  if new.kind = 'belt' then
    v_topic := 'belt';
    v_title := 'You''ve earned your ' || initcap(new.subject) || ' belt 🎉';
    v_body := coalesce(new.detail, 'Open Today to see it.');
    v_url := '/today';
  else
    if not public.feature_enabled('medals', new.space_id) then
      return null;
    end if;
    v_topic := 'medal';
    v_title := 'New medal: ' || case when new.kind = 'streak' then new.subject || '-day streak' else new.title end;
    v_body := coalesce(new.detail, 'Open your medals to see it.');
    v_url := '/you/medals/' || new.id;
  end if;
  perform private.queue_notification(new.space_id, new.user_id, 'system', left(v_title, 80), left(v_body, 200), v_url,
                                     v_topic || ':' || new.kind || ':' || new.subject, false, v_topic);
  return null;
end;
$function$;
