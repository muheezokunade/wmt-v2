-- private.tell_buddy_ready()
-- Can run it: only other database functions
-- Trigger: buddy_ready on buddy_pairs
-- Migrations that create or patch it:
--   20270222440000_family_and_buddy_ready.sql

CREATE OR REPLACE FUNCTION private.tell_buddy_ready()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
end $function$;
