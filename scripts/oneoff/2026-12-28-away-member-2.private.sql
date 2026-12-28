-- One-off, second try (Muheez, 27 Dec, 23:50: undo one member's Thursday, Friday and Sunday). The
-- first (2026-12-28-away-member.sql) stopped itself at its own check and changed nothing, because an admin had
-- already paused the member from the 27th to the 31st: the 27th closes again as paused, not as pardoned. So there is no pause to
-- make. This undoes the three days the app's own way (private.undo_day), after checking that pause is there. It first prints how
-- the days stand and what decides how they close again. Private: the output is encrypted to the Reviewer. All or nothing.
-- Run on Monday 28 December, before the 11pm lock.
\pset pager off
\pset null '-'
-- What stands now.
begin transaction read only;
set local statement_timeout = '30s';
\echo 'Days: as closed, and what decides how they close again'
with me as (
  select m.space_id, m.user_id from public.memberships m join public.spaces s on s.id = m.space_id and s.slug = 'wmt'
   where m.status = 'active' and md5(m.user_id::text) = 'b41c7c9bc1d03a2b5368eaa4ca6a12d5')
select d.day::date as day, r.status, r.tasks_done || '/' || r.tasks_total as closed, r.must_missed as must, r.blocked, r.corrected_at,
       (select count(*) || ' (' || count(*) filter (where t.builtin is not null) || ' prayers)' from private.tasks_on(me.space_id, me.user_id, d.day::date) t) as counts_now,
       (select count(*) from public.task_days k where k.owner_id = me.user_id and k.day = d.day::date and k.done) as ticks,
       private.counts_on(me.space_id, me.user_id, d.day::date) as counts_on,
       private.is_first_prayer_day(me.space_id, me.user_id, d.day::date) as first_prayers,
       exists (select 1 from public.free_days f where f.space_id = me.space_id and f.day = d.day::date) as free,
       exists (select 1 from public.pauses p where p.space_id = me.space_id and p.user_id = me.user_id and p.cancelled_at is null and d.day::date between p.start_day and p.end_day) as paused,
       exists (select 1 from public.leave_days l where l.space_id = me.space_id and l.user_id = me.user_id and l.day = d.day::date and l.status = 'booked') as leave,
       exists (select 1 from public.slept_off_uses u where u.space_id = me.space_id and u.user_id = me.user_id and u.day = d.day::date) as voucher,
       (select q.status::text from public.pardon_requests q where q.space_id = me.space_id and q.member_id = me.user_id and q.day = d.day::date limit 1) as pardon,
       exists (select 1 from public.missed_day_undos u where u.space_id = me.space_id and u.user_id = me.user_id and u.day = d.day::date) as undone,
       private.lock_at(me.space_id, me.user_id, d.day::date) as lock_at,
       (select string_agg(i.kind || ' ' || i.status, ', ' order by i.kind) from public.miss_items i where i.space_id = me.space_id and i.member_id = me.user_id and i.day = d.day::date) as owed
  from me cross join generate_series(date '2026-12-23', date '2026-12-28', interval '1 day') d(day)
  left join public.day_results r on r.space_id = me.space_id and r.user_id = me.user_id and r.day = d.day::date
 order by 1;
rollback;

begin;
set local statement_timeout = '30s';
set local lock_timeout = '4s';
do $$
declare
  v_space uuid := (select id from public.spaces where slug = 'wmt');
  v_member uuid;
  v_day date;
  v_batch uuid := gen_random_uuid();
  v_owed uuid[];
  v_now text;
begin
  select m.user_id into strict v_member from public.memberships m
   where m.space_id = v_space and m.status = 'active' and md5(m.user_id::text) = 'b41c7c9bc1d03a2b5368eaa4ca6a12d5' for update of m;
  if private.member_date(v_space, v_member) <> date '2026-12-28' then raise exception 'it is not Monday 28 December for them: nothing changed'; end if;

  if (select count(*) from public.pauses where space_id = v_space and user_id = v_member and cancelled_at is null
        and start_day = '2026-12-27' and end_day = '2026-12-31') <> 1 then raise exception 'the pause is not as described: nothing changed'; end if;

  select coalesce(array_agg(id), '{}') into v_owed from public.miss_items
   where space_id = v_space and member_id = v_member and owner_id <> v_member and status = 'open'
     and day in ('2026-12-24', '2026-12-25', '2026-12-27');
  foreach v_day in array array[date '2026-12-24', date '2026-12-25', date '2026-12-27'] loop
    perform private.lock_member_day(v_space, v_member, v_day);
    if not exists (select 1 from public.day_results where space_id = v_space and user_id = v_member and day = v_day
                                                     and status = 'missed' and not blocked and tasks_done = 0 and tasks_total = 8)
       or exists (select 1 from public.pardon_requests where space_id = v_space and member_id = v_member and day = v_day and status = 'open') then
      raise exception '% is not as described: nothing changed', v_day; end if;
    perform private.undo_day(v_space, v_member, v_day, 'Owner''s decision, 27 Dec: they were away', null, v_batch, false);
    select x.status::text into v_now from public.day_results x where x.space_id = v_space and x.user_id = v_member and x.day = v_day;
    raise notice '% now closes as %', v_day, v_now;
    if coalesce(v_now, 'missed') = 'missed'
       or exists (select 1 from public.miss_items where space_id = v_space and member_id = v_member and day = v_day and status in ('open', 'submitted', 'bailed_out')) then
      raise exception '% was not undone (it is %, owed: %): nothing changed', v_day, v_now,
        (select string_agg(i.kind || ' ' || i.status, ', ') from public.miss_items i where i.space_id = v_space and i.member_id = v_member and i.day = v_day); end if;
  end loop;
  perform private.queue_notification(v_space, v_member, 'system', 'Your missed days were undone',
    'Thu 24, Fri 25 and Sun 27 Dec no longer count as missed. Your streak is kept, and what was owed for them is cancelled.',
    '/today', 'miss-undone:' || v_batch || ':' || v_member, true);
  perform private.queue_notification(v_space, i.owner_id, 'system', 'Voice note cleared for ' || to_char(i.day, 'Dy FMDD Mon'),
    'You no longer owe it. It was for your buddy''s missed day.', '/today', 'miss-undone-note:' || v_batch || ':' || i.owner_id || ':' || i.day)
    from public.miss_items i where i.id = any (v_owed) and i.status = 'void' and i.submitted_at is null;

  raise notice 'DONE: 3 missed days undone; the pause to 31 December is as it was';
end;
$$;
commit;
