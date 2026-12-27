-- One-off (Muheez, 27 Dec): a pause was given to the wrong member. MEMBER1 has a full pause for 25 to 31 December that was
-- meant for MEMBER2, whose own pause ends on the 27th. This ends MEMBER1's pause, closes the 25th and 26th again from the
-- actions they really ticked, and pauses MEMBER2 for 28 to 31 December as well. Every step is the app's own (the trigger on
-- pauses moves each fee date, private.apply_pause_request, private.close_member_day). Names nobody; counts only. Each person
-- is given by the md5 of v2's own id. All or nothing: it stops, and changes nothing, unless both pauses are exactly as
-- described and neither day would turn out missed.
begin;
set local statement_timeout = '30s';
set local lock_timeout = '4s';
do $$
declare
  v_space uuid := (select id from public.spaces where slug = 'wmt');
  v_wrong uuid;
  v_right uuid;
  v_pause public.pauses;
  r public.pause_requests;
  v_day date;
  v_status public.day_status;
  v_counted integer := 0;
begin
  select m.user_id into strict v_wrong from public.memberships m
   where m.space_id = v_space and m.status = 'active' and md5(m.user_id::text) = 'befc1cc028c2aef38676c1b6df18ff89' for update of m;
  select m.user_id into strict v_right from public.memberships m
   where m.space_id = v_space and m.status = 'active' and md5(m.user_id::text) = 'a3b9543e54a98f8c862ab9fdd2f16a82' for update of m;
  perform private.lock_pauses(v_space, least(v_wrong, v_right));
  perform private.lock_pauses(v_space, greatest(v_wrong, v_right));

  select * into v_pause from public.pauses
   where space_id = v_space and user_id = v_wrong and cancelled_at is null and start_day = '2026-12-25' and end_day = '2026-12-31' for update;
  if v_pause.id is null then raise exception 'the wrong pause is not as described: nothing changed'; end if;
  if not exists (select 1 from public.pauses where space_id = v_space and user_id = v_right and cancelled_at is null
                  and start_day = '2026-12-25' and end_day = '2026-12-27') then
    raise exception 'the right pause is not as described: nothing changed'; end if;

  -- 1. End the wrong pause. pauses_move_fee moves the fee date back, and pauses_cancel_request cancels its request.
  update public.pauses set cancelled_at = now() where id = v_pause.id;

  -- 2. Close the two days again, from what was ticked.
  for v_day in select generate_series(date '2026-12-25', date '2026-12-26', interval '1 day')::date loop
    v_status := private.close_member_day(v_space, v_wrong, v_day);
    if v_status in ('met', 'perfect') then v_counted := v_counted + 1; end if;
  end loop;
  if v_counted <> 2 then raise exception 'a day would not count: nothing changed'; end if;

  -- 3. The rest of the pause for the member it was meant for.
  if private.pause_overlaps(v_space, v_right, '2026-12-28', '2026-12-31') then raise exception 'overlaps a pause: nothing changed'; end if;
  insert into public.pause_requests (space_id, user_id, start_day, end_day, all_actions, reason)
  values (v_space, v_right, '2026-12-28', '2026-12-31', true, 'The rest of the pause agreed with the owner, to 31 December')
  returning * into r;
  r := private.apply_pause_request(r.id, '2026-12-28', null, null);

  insert into public.audit_log (space_id, actor_id, action, target_table, target_id, details) values
    (v_space, null, 'pause.ended_by_hand', 'pauses', v_pause.id,
     jsonb_build_object('member', v_wrong, 'why', 'Owner''s decision, 27 Dec: the pause was meant for another member')),
    (v_space, null, 'pause.created_by_admin', 'pause_requests', r.id,
     jsonb_build_object('member', v_right, 'from', r.effective_from, 'end', r.end_day, 'all_actions', true, 'why', 'Owner''s decision, 27 Dec'));
  raise notice 'DONE: 1 pause ended, % days counted, 1 pause added', v_counted;
end;
$$;
commit;
