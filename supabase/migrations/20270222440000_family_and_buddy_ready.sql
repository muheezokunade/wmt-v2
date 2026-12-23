-- PLACED (#27, Claude 9's ten-day walk, 23 Dec): Today says "We'll tell you when they're ready" to someone waiting for a family
-- and a buddy, and nothing was ever sent. Now each is told, once: when an admin puts them in a family, and when an admin
-- pairs them. Triggers on the two tables, so the admin functions stay as they are.
-- Quiet hours hold these until morning. Nothing is sent for the members moved in from the old app: no admin is signed in then.

create function private.tell_family_ready() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_name text := (select name from public.buddy_families where id = new.family_id);
begin
  -- Not to an admin who placed themselves.
  if private.current_user_id() is null or private.current_user_id() = new.user_id or v_name is null then return null; end if;
  perform private.queue_notification(new.space_id, new.user_id, 'system', left('You''re in the ' || v_name || ' family', 80),
    case when new.joined_on > private.member_today(new.user_id) then 'You join them tomorrow. ' else '' end
      || 'They''re the people you''ll do WMT with. See who they are and say salam.',
    '/community/family', 'family-ready:' || new.id);
  return null;
end $$;
revoke all on function private.tell_family_ready() from public, anon, authenticated;
create trigger family_ready after insert on public.buddy_family_members
  for each row execute function private.tell_family_ready();

create function private.tell_buddy_ready() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_one uuid;
  v_other text;
begin
  if private.current_user_id() is null then return null; end if;
  foreach v_one in array array[new.member_a, new.member_b] loop
    continue when v_one = private.current_user_id();
    v_other := (select nullif(btrim(first_name), '') from public.profiles
                 where id = case when v_one = new.member_a then new.member_b else new.member_a end);
    perform private.queue_notification(new.space_id, v_one, 'system',
      left(coalesce(v_other || ' is your buddy', 'You have a buddy'), 80),
      'You look out for each other: when one of you misses a day, the other sends a voice note.',
      '/community/family', 'buddy-ready:' || new.id);
  end loop;
  return null;
end $$;
revoke all on function private.tell_buddy_ready() from public, anon, authenticated;
create trigger buddy_ready after insert on public.buddy_pairs
  for each row when (new.kind = 'buddy') execute function private.tell_buddy_ready();
