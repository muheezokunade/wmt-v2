-- private.undo_day(p_space uuid, p_user uuid, p_day date, p_reason text, p_by uuid, p_batch uuid, p_followed boolean)
-- Can run it: only other database functions
-- Migrations that create or patch it:
--   20270222060000_undo_missed_day.sql
--   20270222895000_sync_later.sql

CREATE OR REPLACE FUNCTION private.undo_day(p_space uuid, p_user uuid, p_day date, p_reason text, p_by uuid, p_batch uuid, p_followed boolean)
 RETURNS date[]
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_blocked jsonb := private.days_blocked_by(p_space, p_user, p_day);   -- before its items are cancelled
begin
  insert into public.missed_day_undos (space_id, user_id, day, undone_at, batch, followed)
  values (p_space, p_user, p_day, private.rules_now(), p_batch, p_followed);
  perform private.close_member_day(p_space, p_user, p_day);
  insert into public.audit_log (space_id, actor_id, action, target_table, target_id, details)
  values (p_space, p_by, 'missed_day.undone', 'day_results', p_user,
          jsonb_build_object('day', p_day, 'followed', p_followed, 'batch', p_batch)
            || case when p_followed then '{}'::jsonb else jsonb_build_object('reason', p_reason) end);
  return private.follow_blocked(p_space, v_blocked, p_reason, p_by, p_batch);
end;
$function$;
