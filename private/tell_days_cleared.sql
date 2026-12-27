-- private.tell_days_cleared(p_space uuid, p_days jsonb, p_owed uuid[], p_key text)
-- Can run it: only other database functions
-- Migrations that create or patch it:
--   20270222895000_sync_later.sql

CREATE OR REPLACE FUNCTION private.tell_days_cleared(p_space uuid, p_days jsonb, p_owed uuid[], p_key text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  -- One notice each, however many days.
  perform private.queue_notification(p_space, d.user_id, 'system', 'A missed day was undone',
            left(case when d.n = 1 then to_char(d.first_day, 'Dy FMDD Mon') || ' no longer counts as missed'
                      else d.n || ' days from ' || to_char(d.first_day, 'Dy FMDD Mon') || ' no longer count as missed' end
                 || '. Your streak is kept, and what was owed for ' || case when d.n = 1 then 'it' else 'them' end || ' is cancelled.', 200),
            '/today', 'miss-undone:' || p_key || ':' || d.user_id, true)
     from (select (x ->> 'user')::uuid as user_id, count(distinct (x ->> 'day')::date) as n, min((x ->> 'day')::date) as first_day
             from jsonb_array_elements(p_days) x group by 1) d;

  -- UNDO-TELLS-BUDDY: and whoever still owed a voice note for one of those days.
  perform private.queue_notification(p_space, d.owner_id, 'system',
            case when d.n = 1 then 'Voice note cleared for ' || to_char(d.first_day, 'Dy FMDD Mon') else d.n || ' voice notes cleared' end,
            case when d.n = 1 then 'You no longer owe it. It was for your buddy''s missed day.'
                 else 'You no longer owe them. They were for missed days from ' || to_char(d.first_day, 'Dy FMDD Mon') || '.' end,
            '/today', 'miss-undone-note:' || p_key || ':' || d.owner_id)
     from (select i.owner_id, count(*) as n, min(i.day) as first_day
             from public.miss_items i
            where i.id = any (p_owed) and i.status = 'void' and i.submitted_at is null
            group by i.owner_id) d;
end;
$function$;
