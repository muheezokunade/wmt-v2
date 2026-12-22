-- public.tomorrow_actions(p_space uuid)
-- Can run it: authenticated, service_role
-- Migrations that create or patch it:
--   20261216120000_evening_close.sql

CREATE OR REPLACE FUNCTION public.tomorrow_actions(p_space uuid)
 RETURNS TABLE(title text, anchor time_anchor, at_time time without time zone, must boolean)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select t.title, t.anchor, t.at_time, t.must
    from private.tasks_on(p_space, private.current_user_id(),
           (private.rules_now() at time zone private.member_time_zone(p_space, private.current_user_id()))::date + 1) t
   where private.is_member(p_space)
   order by coalesce(t.at_time, case t.anchor when 'after_fajr' then time '05:40' when 'morning' then time '07:00'
                                   when 'after_zuhr' then time '13:15' when 'after_asr' then time '16:30'
                                   when 'after_maghrib' then time '18:45' when 'after_isha' then time '20:15'
                                   when 'evening' then time '21:00' else time '14:00' end), t.title
$function$;
