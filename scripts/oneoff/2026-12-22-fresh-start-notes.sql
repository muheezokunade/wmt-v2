-- One-off, Muheez 22 Dec ("Clear both of them... Just clear them"), after 2026-12-22-fresh-start.sql. Of the same moved
-- members, who hadn't signed in before 22 December:
--   1. The one taking a break (paused from 22 December) gets 21 December cleared too, the same way: a granted pardon,
--      then the app's own re-close, which cancels what the day asked for. It uses no leave.
--   2. The two buddy notes these members still owe for 21 December are cancelled. Otherwise they can't tick today, and
--      today would count as missed. What their buddies themselves owe is left alone.
-- Counts only. It stops, and changes nothing, unless it finds exactly 1 and 2. Run it before tonight's lock.
begin;
do $$
declare
  v_space uuid := (select id from public.spaces where slug = 'wmt');
  v_day constant date := date '2026-12-21';
  v_since constant timestamptz := timestamptz '2026-12-21 23:45:00+00';
  v_who uuid[];
  v_break uuid[];
  v_notes uuid[];
  v_id uuid;
  v_status public.day_status;
  v_left integer;
begin
  select coalesce(array_agg(u.id order by u.id), '{}') into v_who
    from migration.id_map m
    join auth.users u on u.id = m.new_id
    join public.memberships ms on ms.space_id = v_space and ms.user_id = u.id and ms.status = 'active'
   where m.old_table = 'users'
     and (u.last_sign_in_at is null or u.last_sign_in_at >= v_since)
     and not exists (select 1 from auth.sessions s where s.user_id = u.id and s.created_at < v_since);
  if cardinality(v_who) <> 4 then raise exception 'expected 4 members, found %: nothing changed', cardinality(v_who); end if;

  -- 1. The member on a break.
  select coalesce(array_agg(r.user_id), '{}') into v_break
    from public.day_results r
   where r.space_id = v_space and r.user_id = any (v_who) and r.day = v_day and r.status = 'missed' and r.tasks_done = 0
     and exists (select 1 from public.pauses z where z.space_id = v_space and z.user_id = r.user_id and z.cancelled_at is null
                  and z.start_day = v_day + 1 and z.end_day = date '2026-12-31');
  if cardinality(v_break) <> 1 then raise exception 'expected 1 member on a break, found %: nothing changed', cardinality(v_break); end if;

  -- 2. The notes, picked before step 1 cancels any of them.
  select coalesce(array_agg(i.id), '{}') into v_notes
    from public.miss_items i
   where i.space_id = v_space and i.day = v_day and i.kind = 'buddy_note' and i.status = 'open'
     and i.owner_id = any (v_who) and i.owner_id <> i.member_id;
  if cardinality(v_notes) <> 2 then raise exception 'expected 2 buddy notes, found %: nothing changed', cardinality(v_notes); end if;

  perform private.lock_member_day(v_space, v_break[1], v_day);
  insert into public.pardon_requests (space_id, member_id, day, requested_by, status, decided_at)
  values (v_space, v_break[1], v_day, null, 'granted', now()) returning id into v_id;
  v_status := private.close_member_day(v_space, v_break[1], v_day);
  if v_status is distinct from 'pardoned' then raise exception 'closed as %: nothing changed', v_status; end if;
  insert into public.audit_log (space_id, actor_id, action, target_table, target_id, details)
  values (v_space, null, 'pardon.granted', 'pardon_requests', v_id,
          jsonb_build_object('member', v_break[1], 'day', v_day, 'why', 'Owner''s decision, 22 Dec: on a break from 22 December'));

  update public.miss_items set status = 'void', voided_at = now() where id = any (v_notes) and status = 'open';
  insert into public.audit_log (space_id, actor_id, action, target_table, target_id, details)
  select v_space, null, 'miss_item.voided', 'miss_items', n, jsonb_build_object('why', 'Owner''s decision, 22 Dec: moved members start on 22 December')
    from unnest(v_notes) n;

  select count(*) into v_left from public.miss_items
   where space_id = v_space and (owner_id = any (v_who) or member_id = any (v_who)) and day = v_day and status in ('open', 'submitted', 'bailed_out');
  if v_left <> 0 then raise exception '% items still owed: nothing changed', v_left; end if;
  if exists (select 1 from unnest(v_who) w, private.overdue_items(v_space, w, private.lock_at(v_space, w, v_day + 1))) then
    raise exception 'something would still be overdue at tonight''s lock: nothing changed';
  end if;
  raise notice '21 December cleared for % member on a break, and % buddy notes cancelled', cardinality(v_break), cardinality(v_notes);
end $$;
commit;
