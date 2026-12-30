-- public.my_coach()
-- Can run it: authenticated, service_role
-- Migrations that create or patch it:
--   20270222893000_coach.sql
--   20270222997000_coach_reports.sql

CREATE OR REPLACE FUNCTION public.my_coach()
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_user uuid := private.current_user_id();
  v_agreed text;
  v_session jsonb;
begin
  if v_user is null then raise exception 'not_signed_in' using errcode = '42501'; end if;
  select version into v_agreed from public.coach_consents where user_id = v_user and stopped_at is null;
  if v_agreed is not null then
    select jsonb_build_object('id', c.id, 'month', c.month,
             'turns', coalesce((select jsonb_agg(jsonb_build_object('id', t.id, 'said', t.said, 'reply', t.reply) order by t.created_at)
                                  from public.coach_turns t where t.session_id = c.id and t.reply is not null), '[]'::jsonb),
             'turns_left', greatest(0, (select max_turns from private.coach_settings)
                                       - (select count(*) from public.coach_turns t where t.session_id = c.id and t.reply is not null)))
      into v_session
      from public.coach_sessions c
     where c.user_id = v_user and c.state = 'open' and c.created_at > now() - interval '30 days'
       and exists (select 1 from public.coach_turns t where t.session_id = c.id and t.reply is not null)
     order by c.created_at desc limit 1;
  end if;
  return case when private.coach_open_for(v_user) and exists (select 1 from public.memberships m where m.user_id = v_user and m.status = 'active' and public.feature_enabled('coach_report', m.space_id))
              then '{"report":true}'::jsonb else '{}'::jsonb end ||
         jsonb_build_object('open', private.coach_open_for(v_user) and not private.coach_shut(v_user), 'shut', private.coach_shut(v_user), 'agreed', v_agreed,
                            'full', v_agreed is null and private.coach_full(), 'session', v_session);
end;
$function$;
