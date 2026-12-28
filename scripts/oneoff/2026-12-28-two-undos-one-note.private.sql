-- One-off, READY BUT ONLY TO BE RUN WITH THE OWNER'S TYPED YES. The owner said on 27 December that two members would be pardoned:
-- they couldn't tick because of notes still owed. This does what Admin's "Undo a missed day" does for one member's 26 and 27
-- December and the other's 27 December (private.undo_day: the streak is kept; what the days asked for, theirs and their buddy's, is
-- cancelled). It also clears one buddy voice note, due 9am on the 28th, asked of a member whose every action is paused, the same
-- way Admin's "Clear" does. Names nobody: members are given by the md5 of v2's own id. All or nothing. Run on Monday 28 December.
-- Private: the output is encrypted to the Reviewer.
begin;
set local statement_timeout = '30s';
set local lock_timeout = '4s';
do $$
declare
  v_space uuid := (select id from public.spaces where slug = 'wmt');
  v_batch uuid := gen_random_uuid();
  v_owed uuid[];
  v_status text;
  x record;
  v_item public.miss_items;
begin
  if (now() at time zone 'Africa/Lagos')::date <> date '2026-12-28' then raise exception 'it is not Monday 28 December: nothing changed'; end if;

  create temporary table undo_these on commit drop as
    select m.user_id, d.day from (values ('3ffe35fed71a79e8c7e1af0fff638c9e', date '2026-12-26'), ('3ffe35fed71a79e8c7e1af0fff638c9e', date '2026-12-27'),
                                         ('febb80a58def5075c15317ab4ff320e0', date '2026-12-27')) d(ref, day)
      join public.memberships m on m.space_id = v_space and m.status = 'active' and md5(m.user_id::text) = d.ref;
  if (select count(*) from undo_these) <> 3 then raise exception 'the members are not as described: nothing changed'; end if;
  select coalesce(array_agg(i.id), '{}') into v_owed
    from public.miss_items i join undo_these u on u.user_id = i.member_id and u.day = i.day
   where i.space_id = v_space and i.kind = 'buddy_note' and i.status = 'open';

  for x in select * from undo_these order by day, user_id loop
    perform private.lock_member_day(v_space, x.user_id, x.day);
    if exists (select 1 from public.missed_day_undos where space_id = v_space and user_id = x.user_id and day = x.day) then
      raise notice '% already undone by an admin: left as it is', x.day;
      delete from undo_these where user_id = x.user_id and day = x.day;
      continue;
    end if;
    if not exists (select 1 from public.day_results where space_id = v_space and user_id = x.user_id and day = x.day and status = 'missed')
       or exists (select 1 from public.pardon_requests where space_id = v_space and member_id = x.user_id and day = x.day and status = 'open') then
      raise exception '% is not as described: nothing changed', x.day; end if;
    perform private.undo_day(v_space, x.user_id, x.day, 'Owner''s decision, 28 Dec: they couldn''t tick', null, v_batch, false);
    select r.status::text into v_status from public.day_results r where r.space_id = v_space and r.user_id = x.user_id and r.day = x.day;
    raise notice '% now closes as %', x.day, v_status;
    if v_status = 'missed' or exists (select 1 from public.miss_items where space_id = v_space and member_id = x.user_id and day = x.day and status in ('open', 'submitted', 'bailed_out')) then
      raise exception '% was not undone: nothing changed', x.day; end if;
  end loop;
  perform private.tell_days_cleared(v_space,
    (select coalesce(jsonb_agg(jsonb_build_object('user', u.user_id, 'day', u.day)), '[]'::jsonb) from public.missed_day_undos u where u.space_id = v_space and u.batch = v_batch),
    v_owed, v_batch::text);

  -- The one buddy note.
  select i.* into v_item from public.miss_items i
   where i.space_id = v_space and md5(i.owner_id::text) = '553af78c9d8420e0c94eaeb0dd5f5ff2' and md5(i.member_id::text) = 'b22b79662b7811f7ed09d818619d1a0e'
     and i.day = date '2026-12-27' and i.kind = 'buddy_note' for update;
  if not found then raise exception 'the note is not as described: nothing changed'; end if;
  if v_item.status = 'open' then
    update public.miss_items set status = 'void', voided_at = now(), cleared_at = now() where id = v_item.id;
    insert into public.audit_log (space_id, actor_id, action, target_table, target_id, details)
    values (v_space, null, 'miss_item.cleared', 'miss_items', v_item.id,
            jsonb_build_object('kind', v_item.kind, 'member', v_item.member_id, 'day', v_item.day, 'was', v_item.status));
    perform private.queue_notification(v_space, v_item.owner_id, 'system', 'Cleared by an admin',
      'You no longer owe anything for the missed day on Sun 27 Dec.', '/today', 'miss-cleared:' || v_item.member_id || ':' || v_item.day || ':' || v_item.owner_id, true);
    raise notice 'the note is cleared';
  else
    raise notice 'the note was already %: left as it is', v_item.status;
  end if;
  raise notice 'DONE';
end;
$$;
commit;
