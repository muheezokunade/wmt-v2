-- One-off, 2 January 2027, on the owner's typed yes. 1 January was the first counted day for the new members.
-- This does what Admin's "Undo a missed day" does, once, for 1 January only, for two groups: members whose account was made here
-- (not moved from the old app) and whose first counted day was 1 January, and members whose break ended on 31 December, so that
-- 1 January was their first day back. The day no longer counts as missed, and what it asked for, theirs and their buddy's, is
-- cancelled. Everyone else's days aren't touched, and the rules count in full from 2 January. Anyone already undone by an admin,
-- or asking the pardon panel, is left as they are. Names nobody in this file.
-- All or nothing. Private: the output is encrypted to the Reviewer.
begin;
set local statement_timeout = '50s';
set local lock_timeout = '4s';
\pset pager off
do $$
declare
  v_space uuid := (select id from public.spaces where slug = 'wmt');
  v_day constant date := date '2027-01-01';
  v_batch uuid := gen_random_uuid();
  v_owed uuid[];
  v_before integer;
  v_others integer;
  v_kept date[];
  x record;
begin
  if v_space is null or (now() at time zone 'Africa/Lagos')::date <> date '2027-01-02' then raise exception 'it is not Saturday 2 January: nothing changed'; end if;
  create temporary table undo_these on commit drop as
    select m.user_id from public.memberships m
      join public.day_results r on r.space_id = m.space_id and r.user_id = m.user_id and r.day = v_day and r.status = 'missed'
     where m.space_id = v_space and m.status = 'active'
       and ((private.first_counted_day(m.space_id, m.user_id) = v_day
             and not exists (select 1 from migration.id_map i where i.old_table = 'users' and i.new_id = m.user_id))
         or exists (select 1 from public.day_results b where b.space_id = m.space_id and b.user_id = m.user_id and b.day = v_day - 1 and b.status = 'paused'))
       and not exists (select 1 from public.missed_day_undos u where u.space_id = m.space_id and u.user_id = m.user_id and u.day = v_day)
       and not exists (select 1 from public.pardon_requests q where q.space_id = m.space_id and q.member_id = m.user_id and q.day = v_day and q.status = 'open');
  select count(*) into v_before from undo_these;
  if v_before = 0 or v_before > 60 then raise exception '% members is not what was described: nothing changed', v_before; end if;
  select count(*) into v_others from public.day_results r where r.space_id = v_space and r.day = v_day and r.status = 'missed'
     and not exists (select 1 from undo_these u where u.user_id = r.user_id);
  select coalesce(array_agg(i.id), '{}') into v_owed
    from public.miss_items i join undo_these u on u.user_id = i.member_id
   where i.space_id = v_space and i.day = v_day and i.kind = 'buddy_note' and i.status = 'open';

  for x in select user_id from undo_these order by user_id loop
    perform private.lock_member_day(v_space, x.user_id, v_day);
    v_kept := private.undo_day(v_space, x.user_id, v_day, 'Owner''s decision, 2 Jan: first day for new and returning members', null, v_batch, false);
  end loop;

  if exists (select 1 from undo_these u join public.day_results r on r.space_id = v_space and r.user_id = u.user_id and r.day = v_day where r.status = 'missed')
     or exists (select 1 from undo_these u join public.miss_items i on i.space_id = v_space and i.member_id = u.user_id and i.day = v_day and i.status in ('open', 'submitted', 'bailed_out')) then
    raise exception 'a day was not undone: nothing changed'; end if;
  if (select count(*) from public.missed_day_undos where space_id = v_space and batch = v_batch and (day <> v_day or user_id not in (select user_id from undo_these))) > 0
     or v_others <> (select count(*) from public.day_results r where r.space_id = v_space and r.day = v_day and r.status = 'missed') then
    raise exception 'somebody else''s day would change: nothing changed'; end if;

  perform private.tell_days_cleared(v_space,
    (select jsonb_agg(jsonb_build_object('user', u.user_id, 'day', u.day)) from public.missed_day_undos u where u.space_id = v_space and u.batch = v_batch),
    v_owed, v_batch::text);
  raise notice 'DONE: % cleared, % other missed days left as they are', v_before, v_others;
end;
$$;
\echo 'Cleared'
select p.first_name, r.status, exists (select 1 from public.day_results b where b.space_id = u.space_id and b.user_id = u.user_id and b.day = u.day - 1 and b.status = 'paused') as returning
  from public.missed_day_undos u join public.profiles p on p.id = u.user_id
  join public.day_results r on r.space_id = u.space_id and r.user_id = u.user_id and r.day = u.day
 where u.day = date '2027-01-01' and u.undone_at > now() - interval '5 minutes' order by 1;
\echo 'Still missed on 1 January'
select p.first_name from public.day_results r join public.spaces s on s.id = r.space_id and s.slug = 'wmt' join public.profiles p on p.id = r.user_id
 where r.day = date '2027-01-01' and r.status = 'missed' order by 1;
commit;
