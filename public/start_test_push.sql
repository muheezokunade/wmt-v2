-- public.start_test_push(p_user uuid, p_space uuid)
-- Can run it: service_role
-- Migrations that create or patch it:
--   20270221320000_d08_test_push.sql

CREATE OR REPLACE FUNCTION public.start_test_push(p_user uuid, p_space uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_devices jsonb;
  v_id uuid;
  v_title constant text := 'One hour to the lock';
  v_body constant text := 'A test from Settings. On a real day this comes in the last hour before 11pm, if today isn''t on track yet.';
begin
  if not exists (select 1 from public.memberships where space_id = p_space and user_id = p_user and status = 'active') then
    raise exception 'not_a_member' using errcode = '42501';
  end if;
  perform private.rate_limit_hit('test_push_member', p_user::text);
  if not coalesce((select push_enabled from public.profiles where id = p_user), false) then
    return jsonb_build_object('id', null, 'devices', '[]'::jsonb, 'error', 'push_off');
  end if;
  select coalesce(jsonb_agg(jsonb_build_object('endpoint', p.endpoint, 'p256dh', p.p256dh, 'auth', p.auth)), '[]'::jsonb)
    into v_devices from public.push_subscriptions p where p.user_id = p_user;
  if jsonb_array_length(v_devices) = 0 then
    return jsonb_build_object('id', null, 'devices', '[]'::jsonb, 'error', 'no_device');
  end if;
  insert into public.notifications (space_id, user_id, kind, title, body, url, dedupe_key, urgent, send_after, push_status)
  values (p_space, p_user, 'system', v_title, v_body, '/today', 'test:' || gen_random_uuid(), true, private.rules_now(), 'sending')
  returning id into v_id;
  return jsonb_build_object('id', v_id, 'title', v_title, 'body', v_body, 'url', '/today', 'devices', v_devices);
end;
$function$;
