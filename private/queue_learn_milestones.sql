-- private.queue_learn_milestones()
-- Can run it: only other database functions
-- Migrations that create or patch it:
--   20261231090000_learn.sql

CREATE OR REPLACE FUNCTION private.queue_learn_milestones()
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare m record;
begin
  for m in
    select lm.* from public.learn_milestones lm
    join public.space_settings s on s.space_id = lm.space_id and s.module_courses
    join public.memberships ms on ms.space_id = lm.space_id and ms.user_id = lm.user_id and ms.status = 'active'
    where lm.due_on between (private.rules_now() at time zone 'UTC')::date - 1
                        and (private.rules_now() at time zone 'UTC')::date + 2
      and lm.due_on = (private.rules_now() at time zone private.member_time_zone(lm.space_id, lm.user_id))::date + 1
  loop
    perform private.queue_notification(m.space_id, m.user_id, 'system', 'Course milestone tomorrow',
      m.title, '/grow/learn/' || m.course_id, 'learn-milestone:' || m.id);
  end loop;
end;
$function$;
