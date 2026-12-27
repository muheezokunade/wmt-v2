-- Renumbered from 20270222860000 to 20270222920000 (Reviewer, #830 25 Dec 15:41): it applies after 890000 and 891000, as production gets them.
-- SOLO (Muheez, 25 Dec; Reviewer, #830 06:23 and 06:41): a buddy without the same family.
--   * A pair doesn't need a family: two buddies may be in one family, in two, or one or both in none. Brother with brother and
--     sister with sister, one buddy each, as before. A pair in one family keeps its family_id; null only for a pair that isn't
--     (so an app open from before still finds a family's pairs). Support links always have a family.
--   * "Solo" is an admin's choice on the member (memberships.solo_since), undone the same way: out of their family from tomorrow,
--     the pair kept. A solo member isn't counted as waiting for a family, nor in the 9pm notice's "no family".
--   * Buddies see each other's day as before (private.buddy_sees_day), wherever they are: the one source is private.buddy_card,
--     read by my_day ('buddy', 'solo') and my_buddy. Nobody else gains anything: a family never sees a solo member.
--   * Checking on a buddy outside the family is allowed, same limits, stored without a family.
--   * Moving or taking someone out of a family ends the pair unless the admin keeps it (p_keep_pair); made solo keeps it; undoing
--     solo keeps it.
-- Functions are changed in place where a few words change, and each change stops this update if the function no longer reads as
-- expected. No row is changed here.

-- Replaces p_old, which must be there exactly p_times times, with p_new in a function's definition.
create or replace function pg_temp.patch(p_fn regprocedure, p_old text, p_new text, p_times int default 1) returns void language plpgsql as $$
declare
  def text := pg_get_functiondef(p_fn);
begin
  if (length(def) - length(replace(def, p_old, ''))) / length(p_old) <> p_times then
    raise exception 'SOLO: % has changed; update this migration', p_fn using errcode = 'P0001';
  end if;
  execute replace(def, p_old, p_new);
end $$;

-- 1. The tables, all together and before anything else (docs/engineering/busy-tables.md): it waits at most 2 seconds for the
--    first, holding nothing, and asks for the others with nowait. If one is busy the whole try is undone and nothing stays
--    held, then it tries again. After 60 seconds in all it stops with P0001, nothing changed. Running it again is safe.
do $$
declare
  v_before text := current_setting('lock_timeout');
  v_until timestamptz := clock_timestamp() + interval '60 seconds';
begin
  loop
    begin
      perform set_config('lock_timeout', '2s', true);              -- everyone who asks after this waits behind it
      lock table public.memberships in access exclusive mode;
      lock table public.buddy_pairs in access exclusive mode nowait;
      lock table public.family_nudges in access exclusive mode nowait;
      alter table public.memberships add column if not exists solo_since date;
      alter table public.buddy_pairs alter column family_id drop not null;
      if not exists (select 1 from pg_constraint where conname = 'buddy_pairs_family_unless_buddy') then
        alter table public.buddy_pairs add constraint buddy_pairs_family_unless_buddy check (family_id is not null or kind = 'buddy');
      end if;
      create index if not exists buddy_pairs_live_a on public.buddy_pairs (space_id, member_a) where ended_on is null;
      create index if not exists buddy_pairs_live_b on public.buddy_pairs (space_id, member_b) where ended_on is null;
      -- The two members read their own pair, wherever it is; a family reads its own pairs, as before; admins everything.
      alter policy buddy_pairs_select on public.buddy_pairs using (
        family_id in (select private.reader_families())
        or (select private.current_user_id()) in (member_a, member_b)
        or space_id in (select private.reader_admin_spaces()));
      alter table public.family_nudges alter column family_id drop not null;
      exit;
    exception when lock_not_available then
      if clock_timestamp() > v_until then
        raise exception 'SOLO: a table stayed in use too long; run this update again' using errcode = 'P0001';
      end if;
      perform pg_sleep(0.1);
    end;
  end loop;
  perform set_config('lock_timeout', v_before, true);
end $$;

-- 2. What a buddy sees: what a family sees, for their current buddy, while that buddy's membership is active.
create function private.buddy_sees_day(p_user uuid, p_space uuid)
returns boolean language sql stable security definer set search_path = ''
as $$
  select private.is_current_buddy(p_space, p_user)
     and exists (select 1 from public.memberships where space_id = p_space and user_id = p_user and status = 'active')
$$;
revoke all on function private.buddy_sees_day(uuid, uuid) from public, anon, authenticated;

-- The one source for "my buddy" (my_day's 'buddy' and my_buddy): who, the family's name only when it's also mine, and their day.
-- p_family_has_day (my_day only): a buddy in my own family already has their day in my_day's 'family', so it isn't worked out
-- twice; 'day_in_family' tells the app to read it there (the rehearsal of 25 December: 6 ms a call saved on Today).
create function private.buddy_card(p_space uuid, p_user uuid, p_family_has_day boolean default false)
returns jsonb language plpgsql stable security definer set search_path = ''
as $$
-- PL/pgSQL, not SQL: its plans are kept between calls on a connection, and the buddy's day is worked out only when it's needed
-- (the rehearsal of 25 December: an SQL function here was planned again on every Today, about 4 ms).
declare
  v_buddy uuid := private.current_buddy(p_space, p_user);
  v_theirs uuid;
  v_same boolean;
  v_day date;
  v_pct int;
  v_must int;
begin
  if v_buddy is null then return null; end if;
  v_theirs := private.current_family(v_buddy, p_space);
  v_same := coalesce(v_theirs is not null and v_theirs = private.current_family(p_user, p_space), false);
  if not (v_same and p_family_has_day)
     and exists (select 1 from public.memberships m where m.space_id = p_space and m.user_id = v_buddy and m.status = 'active') then
    v_day := private.member_date(p_space, v_buddy);
    select case when count(*) = 0 then null else floor(count(*) filter (where d.done) * 100.0 / count(*))::int end
      into v_pct
      from private.tasks_on(p_space, v_buddy, v_day) t
      left join public.task_days d on d.task_id = t.id and d.day = v_day;
    v_must := private.family_must_left(p_space, v_buddy);
  end if;
  return (select jsonb_build_object(
            'user_id', v_buddy, 'first_name', p.first_name,
            'same_family', v_same, 'family_name', case when v_same then (select f.name from public.buddy_families f where f.id = v_theirs) end,
            'day_in_family', v_same and p_family_has_day,
            'pct', v_pct, 'must_left', v_must)
            from public.profiles p where p.id = v_buddy);
end;
$$;
revoke all on function private.buddy_card(uuid, uuid, boolean) from public, anon, authenticated;

create function public.my_buddy(p_space uuid)
returns jsonb language plpgsql stable security definer set search_path = ''
as $$
declare
  v_user uuid := private.current_user_id();
begin
  if v_user is null then raise exception 'not_signed_in' using errcode = '42501'; end if;
  if not private.is_member(p_space) then raise exception 'not_allowed' using errcode = '42501'; end if;
  return jsonb_build_object(
    'solo', coalesce((select m.solo_since is not null from public.memberships m where m.space_id = p_space and m.user_id = v_user), false),
    'buddy', private.buddy_card(p_space, v_user));
end;
$$;
revoke all on function public.my_buddy(uuid) from public, anon;
grant execute on function public.my_buddy(uuid) to authenticated;

select pg_temp.patch('public.my_day(uuid)'::regprocedure,
  $a$    'family', v_family,$a$,
  $b$    'family', v_family,
    -- SOLO: the buddy wherever they are, and whether she's solo (860000).
    'solo', coalesce((select m.solo_since is not null from public.memberships m where m.space_id = p_space and m.user_id = v_user), false),
    'buddy', private.buddy_card(p_space, v_user, true),$b$);

-- 3. Solo: set and undone by an admin. Made solo: out of their family from tomorrow, the pair kept. Undone: waiting for a family
--    again, the pair kept.
create function public.set_member_solo(p_space uuid, p_user uuid, p_solo boolean)
returns void language plpgsql security definer set search_path = ''
as $$
declare
  v_tomorrow date := private.member_today(p_user) + 1;
  v_family uuid;
begin
  perform private.require_admin(p_space);
  -- Locks in one order everywhere: the family's places, then the group's pairs.
  select family_id into v_family from public.buddy_family_members where space_id = p_space and user_id = p_user and left_on is null;
  if v_family is not null then perform pg_advisory_xact_lock(hashtextextended('family-places:' || v_family, 0)); end if;
  perform pg_advisory_xact_lock(hashtextextended('buddy-pairs:' || p_space, 0));
  -- Read again with the locks held (Reviewer, 25 Dec 19:57): another admin may have added or moved them while this waited,
  -- and then the family locked above is not theirs any more. Refused, so the admin looks at where they are now.
  if v_family is distinct from (select family_id from public.buddy_family_members
                                 where space_id = p_space and user_id = p_user and left_on is null) then
    raise exception 'member_changed' using errcode = 'P0001';
  end if;
  if not exists (select 1 from public.memberships where space_id = p_space and user_id = p_user and status = 'active') then
    raise exception 'not_a_member' using errcode = 'P0001';
  end if;
  if p_solo then
    -- A place starting tomorrow is undone; a place now ends tomorrow. Their pairs stay, without a family (support links end).
    delete from public.buddy_family_members where space_id = p_space and user_id = p_user and left_on is null and joined_on >= v_tomorrow;
    update public.buddy_family_members set left_on = v_tomorrow where space_id = p_space and user_id = p_user and left_on is null;
    update public.buddy_pairs set family_id = null
     where space_id = p_space and kind = 'buddy' and ended_on is null and p_user in (member_a, member_b);
    update public.buddy_pairs set ended_on = v_tomorrow
     where space_id = p_space and kind = 'support' and ended_on is null and p_user in (member_a, member_b);
    update public.memberships set solo_since = coalesce(solo_since, v_tomorrow) where space_id = p_space and user_id = p_user;
  else
    update public.memberships set solo_since = null where space_id = p_space and user_id = p_user;
  end if;
  insert into public.audit_log (space_id, actor_id, action, target_table, target_id, details)
  values (p_space, private.current_user_id(), case when p_solo then 'member.solo' else 'member.not_solo' end, 'memberships', null,
          jsonb_build_object('user_id', p_user, 'family', v_family));
end;
$$;
revoke all on function public.set_member_solo(uuid, uuid, boolean) from public, anon;
grant execute on function public.set_member_solo(uuid, uuid, boolean) to authenticated;

-- 4. A pair anywhere in the group: each in a family or solo, the same kind, one buddy each. p_was is the buddies the admin was
--    shown they have now: those pairs end; a pair with anyone else is refused (pair_changed), never ended unseen.
-- The family two people both have a lasting place in (left_on is null: not the one they leave tomorrow), or none. A buddy
-- pair has that family and no other (Reviewer, #830 08:12): a pair made with someone leaving keeps no family it shouldn't, and a
-- kept pair that ends up in one family gets it, so "a pair in one family keeps its family" is always true.
create function private.shared_place(p_space uuid, p_one uuid, p_two uuid)
returns uuid language sql stable security definer set search_path = ''
as $$
  select a.family_id from public.buddy_family_members a
    join public.buddy_family_members b on b.family_id = a.family_id and b.user_id = p_two and b.left_on is null
   where a.space_id = p_space and a.user_id = p_one and a.left_on is null
   limit 1
$$;
revoke all on function private.shared_place(uuid, uuid, uuid) from public, anon, authenticated;

-- After a member's places change: their live buddy pair takes the family they and their buddy share, or none.
create function private.settle_buddy_pair(p_space uuid, p_user uuid)
returns void language sql security definer set search_path = ''
as $$
  update public.buddy_pairs bp set family_id = x.family_id
    from (select id, private.shared_place(p_space, member_a, member_b) as family_id from public.buddy_pairs
           where space_id = p_space and kind = 'buddy' and ended_on is null and p_user in (member_a, member_b)) x
   where bp.id = x.id and bp.family_id is distinct from x.family_id
$$;
revoke all on function private.settle_buddy_pair(uuid, uuid) from public, anon, authenticated;

create function public.pair_buddies(p_space uuid, p_one uuid, p_two uuid, p_was uuid[] default '{}')
returns uuid language plpgsql security definer set search_path = ''
as $$
declare
  v_a uuid := least(p_one, p_two);
  v_b uuid := greatest(p_one, p_two);
  v_today date := private.member_today(least(p_one, p_two));
  v_id uuid;
begin
  perform private.require_admin(p_space);
  perform pg_advisory_xact_lock(hashtextextended('buddy-pairs:' || p_space, 0));
  if v_a = v_b then raise exception 'same_person'; end if;
  if (select count(*) from public.memberships m where m.space_id = p_space and m.user_id in (v_a, v_b) and m.status = 'active'
        and (private.current_family(m.user_id, p_space) is not null or m.solo_since is not null)) <> 2 then
    raise exception 'not_placed' using errcode = 'P0001';
  end if;
  if exists (select 1 from public.profiles where id in (v_a, v_b) and gender is null) then raise exception 'gender_unknown'; end if;
  if (select count(distinct gender) from public.profiles where id in (v_a, v_b)) <> 1 then raise exception 'mixed_gender_buddies'; end if;
  if exists (select 1 from public.buddy_pairs bp
              where bp.space_id = p_space and bp.kind = 'buddy' and bp.ended_on is null
                and (bp.member_a in (v_a, v_b) or bp.member_b in (v_a, v_b))
                and not (bp.member_a in (v_a, v_b) and bp.member_b in (v_a, v_b))
                and (case when bp.member_a in (v_a, v_b) then bp.member_b else bp.member_a end) <> all (coalesce(p_was, '{}'))) then
    raise exception 'pair_changed' using errcode = 'P0001';
  end if;
  update public.buddy_pairs set ended_on = v_today
   where space_id = p_space and kind = 'buddy' and ended_on is null and (member_a in (v_a, v_b) or member_b in (v_a, v_b));
  insert into public.buddy_pairs (space_id, family_id, member_a, member_b, kind, started_on)
  values (p_space, private.shared_place(p_space, v_a, v_b), v_a, v_b, 'buddy', v_today)
  returning id into v_id;
  insert into public.audit_log (space_id, actor_id, action, target_table, target_id, details)
  values (p_space, private.current_user_id(), 'buddy_pair.set', 'buddy_pairs', v_id, jsonb_build_object('member_a', v_a, 'member_b', v_b));
  return v_id;
end;
$$;
revoke all on function public.pair_buddies(uuid, uuid, uuid, uuid[]) from public, anon;
grant execute on function public.pair_buddies(uuid, uuid, uuid, uuid[]) to authenticated;

-- A pair inside a family (the Families page) also ends the other pair of either person wherever it is: one buddy each. It takes
-- the group's lock too, the one pair_buddies takes, so two admins pairing the same member at once never make two buddies.
select pg_temp.patch('public.set_buddy_pair(uuid,uuid,uuid,text,uuid[])'::regprocedure,
  $a$  perform pg_advisory_xact_lock(hashtextextended('family-places:' || p_family, 0));   -- FAMILY-TURNS$a$,
  $b$  perform pg_advisory_xact_lock(hashtextextended('family-places:' || p_family, 0));   -- FAMILY-TURNS
  perform pg_advisory_xact_lock(hashtextextended('buddy-pairs:' || v_space, 0));   -- SOLO: one buddy each, across the group$b$);
select pg_temp.patch('public.set_buddy_pair(uuid,uuid,uuid,text,uuid[])'::regprocedure,
  $a$where family_id = p_family and kind = 'buddy' and ended_on is null$a$,
  $b$where space_id = v_space and kind = 'buddy' and ended_on is null$b$, 2);

-- 5. Moving or taking out: the pair ends unless the admin keeps it, wherever it is. A kept pair has the family both share, or none.
drop function public.move_family_member(uuid, uuid, text);
create function public.move_family_member(p_user uuid, p_to uuid, p_reason text, p_keep_pair boolean default false)
returns void language plpgsql security definer set search_path = ''
as $function$
declare
  v_space uuid;
  v_from uuid;
  v_tomorrow date := private.member_today(p_user) + 1;
begin
  select space_id into v_space from public.buddy_families where id = p_to and archived_at is null;
  if v_space is null then raise exception 'family_not_found' using errcode = 'P0001'; end if;
  perform private.require_admin(v_space);
  perform pg_advisory_xact_lock(hashtextextended('family-places:' || p_to, 0));
  perform pg_advisory_xact_lock(hashtextextended('buddy-pairs:' || v_space, 0));
  if char_length(btrim(coalesce(p_reason, ''))) < 3 then raise exception 'reason_needed' using errcode = 'P0001'; end if;
  if not exists (select 1 from public.memberships where space_id = v_space and user_id = p_user and status = 'active') then
    raise exception 'not_a_member' using errcode = 'P0001';
  end if;
  select family_id into v_from from public.buddy_family_members
   where space_id = v_space and user_id = p_user and left_on is null;
  if v_from = p_to then raise exception 'already_in_that_family' using errcode = 'P0001'; end if;
  if (select count(*) from public.buddy_family_members where family_id = p_to and left_on is null) >= 10 then
    raise exception 'family_full' using errcode = 'P0001';
  end if;

  if v_from is not null then
    -- A move made earlier today hasn't started yet: undo it rather than end it.
    delete from public.buddy_family_members
     where space_id = v_space and user_id = p_user and left_on is null and joined_on >= v_tomorrow;
    update public.buddy_family_members set left_on = v_tomorrow
     where space_id = v_space and user_id = p_user and left_on is null;
  end if;
  -- SOLO: support links are a family's and end. The buddy pair, wherever it is (in the old family, across families, or a
  -- solo member's), ends from tomorrow unless the admin keeps it; a kept one takes the family both now share, or none.
  delete from public.buddy_pairs
   where space_id = v_space and ended_on is null and started_on >= v_tomorrow and p_user in (member_a, member_b)
     and (kind = 'support' or not p_keep_pair);
  update public.buddy_pairs set ended_on = v_tomorrow
   where space_id = v_space and ended_on is null and p_user in (member_a, member_b) and (kind = 'support' or not p_keep_pair);

  insert into public.buddy_family_members (space_id, family_id, user_id, joined_on)
  values (v_space, p_to, p_user, v_tomorrow);
  if p_keep_pair then perform private.settle_buddy_pair(v_space, p_user); end if;
  -- SOLO: joining a family ends solo.
  update public.memberships set solo_since = null where space_id = v_space and user_id = p_user and solo_since is not null;
  perform private.family_audit(v_space, 'family.move_member', p_to,
    jsonb_build_object('user_id', p_user, 'from', v_from, 'to', p_to, 'reason', btrim(p_reason), 'kept_pair', p_keep_pair));
end;
$function$;
revoke all on function public.move_family_member(uuid, uuid, text, boolean) from public, anon;
grant execute on function public.move_family_member(uuid, uuid, text, boolean) to authenticated;

drop function public.remove_family_member(uuid, uuid);
create function public.remove_family_member(p_family uuid, p_user uuid, p_keep_pair boolean default false)
returns void language plpgsql security definer set search_path = ''
as $function$
declare
  v_space uuid;
  v_tomorrow date := private.member_today(p_user) + 1;
begin
  select space_id into v_space from public.buddy_families where id = p_family;
  if v_space is null then raise exception 'family_not_found'; end if;
  perform private.require_admin(v_space);
  perform pg_advisory_xact_lock(hashtextextended('family-places:' || p_family, 0));
  perform pg_advisory_xact_lock(hashtextextended('buddy-pairs:' || v_space, 0));
  update public.buddy_family_members set left_on = v_tomorrow
   where family_id = p_family and user_id = p_user and left_on is null;
  if not found then raise exception 'not_in_family'; end if;
  -- SOLO: as for a move. Support links end; the buddy pair, wherever it is, ends unless kept; kept, it has no family now.
  delete from public.buddy_pairs
   where space_id = v_space and ended_on is null and started_on >= v_tomorrow and p_user in (member_a, member_b)
     and (kind = 'support' or not p_keep_pair);
  update public.buddy_pairs set ended_on = v_tomorrow
   where space_id = v_space and ended_on is null and p_user in (member_a, member_b) and (kind = 'support' or not p_keep_pair);
  if p_keep_pair then perform private.settle_buddy_pair(v_space, p_user); end if;
  perform private.family_audit(v_space, 'family.remove_member', p_family, jsonb_build_object('user_id', p_user, 'kept_pair', p_keep_pair));
end;
$function$;
revoke all on function public.remove_family_member(uuid, uuid, boolean) from public, anon;
grant execute on function public.remove_family_member(uuid, uuid, boolean) to authenticated;

-- Brought back into a family: no longer solo.
select pg_temp.patch('public.reactivate_member(uuid,uuid,uuid)'::regprocedure,
  $a$    insert into public.buddy_family_members (space_id, family_id, user_id, joined_on) values (p_space, p_family, p_user, v_until + 1);$a$,
  $b$    insert into public.buddy_family_members (space_id, family_id, user_id, joined_on) values (p_space, p_family, p_user, v_until + 1);
    update public.memberships set solo_since = null where space_id = p_space and user_id = p_user and solo_since is not null; -- SOLO$b$);

-- Adding a solo member to a family ends solo.
select pg_temp.patch('public.add_family_member(uuid,uuid)'::regprocedure,
  $a$  perform private.family_audit(v_space, 'family.add_member', p_family, jsonb_build_object('user_id', p_user));$a$,
  $b$  -- SOLO: the group's pairs are locked before the membership row, in the order set_member_solo takes them (Reviewer,
  -- 25 Dec 19:57): the other way round, two admins on the same member could each wait for the other.
  perform pg_advisory_xact_lock(hashtextextended('buddy-pairs:' || v_space, 0));
  update public.memberships set solo_since = null where space_id = v_space and user_id = p_user and solo_since is not null; -- SOLO
  -- SOLO: Families asks no question here, so a buddy pair is kept, and takes this family if the buddy is in it too.
  perform private.settle_buddy_pair(v_space, p_user);
  perform private.family_audit(v_space, 'family.add_member', p_family, jsonb_build_object('user_id', p_user));$b$);

-- 6. Checking on a buddy outside the family: allowed for the current buddy, same limits, stored without a family.
select pg_temp.patch('public.nudge_family_member(uuid,uuid)'::regprocedure,
  $a$if p_member = v_user or not private.shares_family(p_member, p_space) then$a$,
  $b$if p_member = v_user or not (private.shares_family(p_member, p_space) or private.is_current_buddy(p_space, p_member)) then$b$);
select pg_temp.patch('public.nudge_family_member(uuid,uuid)'::regprocedure,
  $a$  v_family := private.current_family(v_user, p_space);$a$,
  $b$  -- SOLO: the family only when they share it; a buddy outside it is stored without one.
  v_family := case when private.shares_family(p_member, p_space) then private.current_family(v_user, p_space) end;$b$);
select pg_temp.patch('public.nudge_family_member(uuid,uuid)'::regprocedure,
  $a$private.family_sees_day(p_member, p_space)$a$,
  $b$(private.family_sees_day(p_member, p_space) or private.buddy_sees_day(p_member, p_space))$b$, 2);
select pg_temp.patch('public.nudge_family_member(uuid,uuid)'::regprocedure,
  $a$'Your family nudged you',$a$,
  $b$case when v_family is null then 'Your buddy is checking on you' else 'Your family nudged you' end,$b$);

-- 7. The counts: a solo member isn't waiting for a family; a solo member with no buddy is waiting for one.
-- On top of NEWCOMERS (890000), which counts only those who have finished setting up as waiting for a family. A solo member
-- who hasn't finished is counted in not_set_up, like anyone else.
select pg_temp.patch('private.admin_waiting(uuid,uuid)'::regprocedure,
  $a$and private.set_up(p_space, m.user_id))   -- NEWCOMERS$a$,
  $b$and private.set_up(p_space, m.user_id) and m.solo_since is null)   -- NEWCOMERS; SOLO$b$);
select pg_temp.patch('private.no_buddy(uuid)'::regprocedure,
  $a$       and private.current_family(m.user_id, p_space) is not null$a$,
  $b$       and (private.current_family(m.user_id, p_space) is not null or m.solo_since is not null) -- SOLO$b$);
select pg_temp.patch('private.no_buddy(uuid)'::regprocedure,
  $a$         case when f.paused then 'paused'$a$,
  $b$         case when f.paused then 'paused'
              -- SOLO: anyone of the same kind in the group may be their buddy, so it's the admin's to do.
              when f.family_id is null then 'pair'$b$);
select pg_temp.patch('public.admin_members(uuid,boolean)'::regprocedure,  -- MEMBERS-FILTERS (897600) added p_numbers
  $a$f.id as family_id, f.name as family_name,$a$,
  $b$f.id as family_id, f.name as family_name, m.solo_since is not null as solo, /* SOLO */$b$);

drop function pg_temp.patch(regprocedure, text, text, int);
