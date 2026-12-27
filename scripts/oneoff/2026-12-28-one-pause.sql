-- One-off (Muheez, 27 Dec 23:25): a full pause for one member, Monday 28 to Thursday 31 December; back on 1 January. The
-- same steps as Admin's "Pause" (public.admin_create_pause): the overlap check, the request, private.apply_pause_request
-- (which moves the fee date), the member's notice and the log. Names nobody: the member is given by the md5 of v2's own id.
-- All or nothing. Run on Monday 28 December, before the 11pm lock.
begin;
set local statement_timeout = '30s';
set local lock_timeout = '4s';
do $$
declare
  v_space uuid := (select id from public.spaces where slug = 'wmt');
  v_member uuid;
  r public.pause_requests;
begin
  select m.user_id into strict v_member from public.memberships m
   where m.space_id = v_space and m.status = 'active' and md5(m.user_id::text) = 'b41c7c9bc1d03a2b5368eaa4ca6a12d5' for update of m;
  if private.member_date(v_space, v_member) <> date '2026-12-28' then raise exception 'it is not Monday 28 December for them: nothing changed'; end if;
  perform private.lock_pauses(v_space, v_member);
  if private.pause_overlaps(v_space, v_member, '2026-12-28', '2026-12-31') then raise exception 'overlaps a pause: nothing changed'; end if;

  insert into public.pause_requests (space_id, user_id, start_day, end_day, all_actions, reason)
  values (v_space, v_member, '2026-12-28', '2026-12-31', true, 'Paused by the owner until 1 January')
  returning * into r;
  r := private.apply_pause_request(r.id, '2026-12-28', null, null);
  perform private.queue_notification(v_space, v_member, 'system', 'An admin paused you',
    'Paused ' || private.pause_dates(r.effective_from, r.end_day) || '. Your streak is safe.', '/you/grace/pause', 'pause-decided:' || r.id);
  insert into public.audit_log (space_id, actor_id, action, target_table, target_id, details)
  values (v_space, null, 'pause.created_by_admin', 'pause_requests', r.id,
          jsonb_build_object('member', v_member, 'from', r.effective_from, 'end', r.end_day, 'all_actions', true, 'why', 'Owner''s decision, 27 Dec'));
  if (select count(*) from public.pauses where space_id = v_space and user_id = v_member and cancelled_at is null
        and start_day = '2026-12-28' and end_day = '2026-12-31') <> 1 then raise exception 'the pause was not made: nothing changed'; end if;
  raise notice 'DONE: 1 pause, 28 to 31 December';
end;
$$;
commit;
