-- public.coach_turn_end(p_call uuid, p_turn uuid, p_reply jsonb, p_cost bigint, p_result text, p_input integer, p_output integer, p_cached integer, p_ms integer)
-- Can run it: service_role
-- Migrations that create or patch it:
--   20270222893000_coach.sql
--   20270222997000_coach_reports.sql

CREATE OR REPLACE FUNCTION public.coach_turn_end(p_call uuid, p_turn uuid, p_reply jsonb, p_cost bigint, p_result text, p_input integer DEFAULT NULL::integer, p_output integer DEFAULT NULL::integer, p_cached integer DEFAULT NULL::integer, p_ms integer DEFAULT NULL::integer)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_turn public.coach_turns;
  v_done integer;
begin
  update private.coach_calls set ended_at = now(), cost_micros = p_cost, result = p_result, input_tokens = p_input,
         output_tokens = p_output, cached_tokens = p_cached, ms = p_ms
   where id = p_call and ended_at is null;
  if not found then raise exception 'no_such_call' using errcode = '22023'; end if;

  if p_reply is null then
    delete from public.coach_turns where id = p_turn and reply is null returning * into v_turn;
    delete from public.coach_sessions c where c.id = v_turn.session_id
       and not exists (select 1 from public.coach_turns t where t.session_id = c.id);
    return '{}'::jsonb;
  end if;

  -- They said they're under 18: the chats and the agreement go, and nothing they typed stays.
  if p_reply ->> 'kind' = 'minor' then
    select * into v_turn from public.coach_turns where id = p_turn and reply is null;
    if not found then return jsonb_build_object('error', 'ended'); end if;
    delete from public.coach_reports where user_id = v_turn.user_id;
    delete from public.coach_sessions where user_id = v_turn.user_id;
    update public.coach_consents set stopped_at = now(), young = true where user_id = v_turn.user_id and stopped_at is null;
    return jsonb_build_object('session_id', v_turn.session_id, 'turns_left', 0);
  end if;

  update public.coach_turns set reply = p_reply, said = case when p_reply ->> 'kind' = 'distress' then '' else said end
   where id = p_turn and reply is null returning * into v_turn;
  -- They stopped, or deleted their account, while the coach was answering.
  if not found then return jsonb_build_object('error', 'ended'); end if;
  update public.coach_sessions set changed_at = now(), state = case when p_reply ->> 'kind' = 'distress' then 'ended' else state end
   where id = v_turn.session_id;
  select count(*) into v_done from public.coach_turns where session_id = v_turn.session_id and reply is not null;
  return jsonb_build_object('session_id', v_turn.session_id, 'turns_left', greatest(0, (select max_turns from private.coach_settings) - v_done));
end;
$function$;
