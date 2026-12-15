-- D-08: "Send a test" in You → Settings → Notifications. The Done when is a phone test ("a lock
-- reminder arrives once on Android and on an installed iPhone"). Waiting for the real one means waiting
-- for the last hour before 11pm on a day that isn't on track, and on staging (no Worker crons since
-- A-03) for someone to run the sender. So a member can ask the notify Worker to push the lock reminder
-- to their own devices now (POST /v1/test). That runs the same path as the real one: VAPID, encryption,
-- the phone's push service and the service worker.
--
-- public.start_test_push(user, space): service role only. The Worker checks the member's token with
-- Supabase Auth and passes the user it got back, never one the browser names. It records the test as
-- an urgent 'system' notification (urgent, so it doesn't count toward the 4 a day) being sent now, and
-- returns its id, wording and the member's devices. The Worker then reports back with
-- report_notification, which also removes devices that are gone. 3 tests an hour per member
-- (private.rate_limit_rules, F-11).

insert into private.rate_limit_rules (name, max_hits, period_seconds, note) values
  ('test_push_member', 3, 3600, 'Test notifications a member can send themselves in an hour')
on conflict (name) do nothing;

create function public.start_test_push(p_user uuid, p_space uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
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
$$;

revoke execute on function public.start_test_push(uuid, uuid) from public, anon, authenticated;
grant execute on function public.start_test_push(uuid, uuid) to service_role;
