-- One-off (Muheez's word in chat, 2 January 2027): pauses a second member who asked for time, from today for 30 days (2 to 31 January).
-- The same steps as Admin's "Pause a member" (public.admin_create_pause): the overlap check, the request, private.apply_pause_request,
-- the member's notice and the log. Names nobody: the member is given by the md5 of their id. All or nothing. Run once, on
-- Saturday 2 January, before 11pm. The output is encrypted.
begin;
set local statement_timeout = '30s';
set local lock_timeout = '4s';
do $$
declare
  v_space uuid := (select id from public.spaces where slug = 'wmt');
  v_start constant date := date '2027-01-02';
  v_end constant date := date '2027-01-31';
  v_member uuid;
  r public.pause_requests;
begin
  select m.user_id into strict v_member from public.memberships m
   where m.space_id = v_space and m.status = 'active' and m.role = 'member' and md5(m.user_id::text) = '453e868f2a85ed35aa8b00c05093365e' for update of m;
  if private.member_date(v_space, v_member) <> v_start then raise exception 'it is not Saturday 2 January for them: nothing changed'; end if;
  perform private.lock_pauses(v_space, v_member);
  perform private.full_pause_replaces_some(v_space, v_member, v_start, v_end, null);
  if private.pause_overlaps(v_space, v_member, v_start, v_end) then raise exception 'overlaps a pause: nothing changed'; end if;
  insert into public.pause_requests (space_id, user_id, start_day, end_day, all_actions, reason)
  values (v_space, v_member, v_start, v_end, true, 'Asked the owner for time. Will start in February.')
  returning * into r;
  r := private.apply_pause_request(r.id, v_start, null, null);
  perform private.queue_notification(v_space, v_member, 'system', 'An admin paused you',
    'Paused ' || private.pause_dates(r.effective_from, r.end_day) || '. Your streak is safe.', '/you/grace/pause', 'pause-decided:' || r.id);
  insert into public.audit_log (space_id, actor_id, action, target_table, target_id, details)
  values (v_space, null, 'pause.created_by_admin', 'pause_requests', r.id,
          jsonb_build_object('member', v_member, 'from', r.effective_from, 'end', r.end_day, 'all_actions', true, 'why', 'Owner''s word, 2 Jan'));
  if (select count(*) from public.pauses where space_id = v_space and user_id = v_member and cancelled_at is null
        and start_day = v_start and end_day = v_end) <> 1 then raise exception 'the pause was not made: nothing changed'; end if;
end;
$$;
select p.start_day, p.end_day, pr.first_name from public.pauses p join public.spaces s on s.id = p.space_id and s.slug = 'wmt'
  join public.profiles pr on pr.id = p.user_id
 where md5(p.user_id::text) = '453e868f2a85ed35aa8b00c05093365e' and p.cancelled_at is null and p.end_day >= date '2027-01-02';
commit;
