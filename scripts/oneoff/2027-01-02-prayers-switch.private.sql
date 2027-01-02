-- One-off, 2 January 2027, on the owner's typed yes. Two things, all or nothing:
-- 1. WMT's rule switch goes off: a prayer left unticked no longer makes a day missed (space_settings.prayers_compulsory). Ticking
--    them still works, they stay out of the 80%, and nothing else about a day changes.
-- 2. 1 January is undone, the way Admin's "Undo a missed day" does it, for those whose day was missed only because of that rule:
--    with the switch off, the same day would have counted. What it asked for, theirs and their buddy's, is cancelled.
-- A day missed for anything else isn't touched. Anyone already undone, or asking the pardon panel, is left as they are.
-- Back on: update public.space_settings set prayers_compulsory = true (only with the owner). Names nobody in this file.
-- Private: the output is encrypted to the Reviewer.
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
  v_n integer;
  v_kept date[];
  x record;
begin
  if v_space is null or (now() at time zone 'Africa/Lagos')::date <> date '2027-01-02' then raise exception 'it is not Saturday 2 January: nothing changed'; end if;
  if exists (select 1 from public.day_results r where r.space_id = v_space and r.day > v_day) then raise exception 'a day after 1 January has closed: nothing changed'; end if;
  update public.space_settings set prayers_compulsory = false where space_id = v_space and prayers_compulsory and prayers_apart_from = v_day;
  get diagnostics v_n = row_count;
  if v_n <> 1 then raise exception 'the switch was not as expected: nothing changed'; end if;

  create temporary table undo_these on commit drop as
    select m.user_id from public.memberships m
      join public.day_results r on r.space_id = m.space_id and r.user_id = m.user_id and r.day = v_day and r.status = 'missed' and not r.blocked
      join private.day_prayers d on d.space_id = r.space_id and d.user_id = r.user_id and d.day = r.day and d.compulsory and cardinality(d.left_prayers) > 0
     cross join lateral private.prayers_apart_judge(m.space_id, m.user_id, v_day, r.blocked) j
     where m.space_id = v_space and m.status = 'active' and j.status <> 'missed'
       and not exists (select 1 from public.missed_day_undos u where u.space_id = m.space_id and u.user_id = m.user_id and u.day = v_day)
       and not exists (select 1 from public.pardon_requests q where q.space_id = m.space_id and q.member_id = m.user_id and q.day = v_day and q.status = 'open');
  select count(*) into v_before from undo_these;
  if v_before = 0 or v_before > 15 then raise exception '% members is not what was described: nothing changed', v_before; end if;
  select count(*) into v_others from public.day_results r where r.space_id = v_space and r.day = v_day and r.status = 'missed'
     and not exists (select 1 from undo_these u where u.user_id = r.user_id);
  select coalesce(array_agg(i.id), '{}') into v_owed
    from public.miss_items i join undo_these u on u.user_id = i.member_id
   where i.space_id = v_space and i.day = v_day and i.kind = 'buddy_note' and i.status = 'open';

  for x in select user_id from undo_these order by user_id loop
    perform private.lock_member_day(v_space, x.user_id, v_day);
    v_kept := private.undo_day(v_space, x.user_id, v_day, 'Owner''s decision, 2 Jan: this day counts after all', null, v_batch, false);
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
  raise notice 'DONE: switch off, % cleared, % other missed days left as they are', v_before, v_others;
end;
$$;
\echo 'The switch'
select ss.prayers_compulsory, ss.prayers_apart_from from public.space_settings ss join public.spaces s on s.id = ss.space_id and s.slug = 'wmt';
\echo 'Cleared'
select p.first_name, r.status from public.missed_day_undos u join public.profiles p on p.id = u.user_id
  join public.day_results r on r.space_id = u.space_id and r.user_id = u.user_id and r.day = u.day
 where u.day = date '2027-01-01' and u.undone_at > now() - interval '5 minutes' order by 1;
\echo 'Still missed on 1 January, and why'
select p.first_name, r.tasks_done || '/' || r.tasks_total as own, r.blocked, private.missed_reason(r) as reason,
       (private.prayers_apart_judge(r.space_id, r.user_id, r.day, r.blocked)).must_missed as own_must_left,
       exists (select 1 from public.pardon_requests q where q.space_id = r.space_id and q.member_id = r.user_id and q.day = r.day and q.status = 'open') as with_the_panel
  from public.day_results r join public.spaces s on s.id = r.space_id and s.slug = 'wmt' join public.profiles p on p.id = r.user_id
 where r.day = date '2027-01-01' and r.status = 'missed' order by 1;
commit;
