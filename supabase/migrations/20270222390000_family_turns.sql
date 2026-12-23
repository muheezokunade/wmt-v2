-- FAMILY-TURNS (launch night, #27, 23 Dec): two admins working on one family at the same moment take turns.
--
-- Adding a member counts who is in the family and then adds them; pairing ends the old pair and then makes the new one.
-- Two admins at once each saw the family as it was before the other: six people added together to a family of 8 made 14
-- (the limit is 10, DEC-25), and one member ended up with two live buddies. reactivate_member already takes a lock on the
-- family's places (166000). The same lock, in the three functions that didn't have it. No rule and no row changes.
drop function if exists pg_temp.patch(regprocedure, text, text);
create function pg_temp.patch(p_fn regprocedure, p_find text, p_put text) returns void language plpgsql as $$
declare v text := pg_get_functiondef(p_fn);
begin
  if (length(v) - length(replace(v, p_find, ''))) / length(p_find) <> 1 then
    raise exception '% is not as expected: "%" isn''t there exactly once', p_fn, p_find;
  end if;
  execute replace(v, p_find, p_put);
end $$;

-- After the admin check, so nobody else can hold a family up.
select pg_temp.patch('public.add_family_member(uuid, uuid)', 'perform private.require_admin(v_space);',
  $p$perform private.require_admin(v_space);
  perform pg_advisory_xact_lock(hashtextextended('family-places:' || p_family, 0));$p$);
select pg_temp.patch('public.move_family_member(uuid, uuid, text)', 'perform private.require_admin(v_space);',
  $p$perform private.require_admin(v_space);
  perform pg_advisory_xact_lock(hashtextextended('family-places:' || p_to, 0));$p$);
select pg_temp.patch('public.set_buddy_pair(uuid, uuid, uuid, text)', 'perform private.require_admin(v_space);',
  $p$perform private.require_admin(v_space);
  perform pg_advisory_xact_lock(hashtextextended('family-places:' || p_family, 0));$p$);
drop function pg_temp.patch(regprocedure, text, text);
