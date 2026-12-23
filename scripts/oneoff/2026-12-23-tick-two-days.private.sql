-- Muheez, 23 Dec: "Just tick the 6 tasks for him": every action the moved member had due in WMT on 21 and 22 December is
-- ticked, and both days are counted again. They had been using a second account of their own by mistake.
-- Names nobody here. PRIVATE: go-live encrypts the whole output to ops/oneoff-recipient.pem. Delete after use.
begin;
\x off
-- Exactly one such pair, or this stops at the next query (\gset sets nothing for none, and fails for more).
with wmt as (select id from public.spaces where slug = 'wmt')
select a.id as moved, b.id as own, wmt.id as wmt
  from wmt
  join public.memberships ma on ma.space_id = wmt.id
  join public.profiles a on a.id = ma.user_id and exists (select 1 from migration.id_map m where m.old_table = 'users' and m.new_id = a.id)
  join public.profiles b on b.id <> a.id and lower(btrim(b.first_name)) = lower(btrim(a.first_name))
  join auth.users u on u.id = b.id and u.created_at >= timestamptz '2026-12-20 12:00+01' and u.created_at < timestamptz '2026-12-21 12:00+01'
 where exists (select 1 from public.memberships mb where mb.user_id = b.id and mb.role = 'owner')
   and not exists (select 1 from public.memberships mb where mb.user_id = b.id and mb.space_id = wmt.id)
\gset
select set_config('oneoff.moved', :'moved', true) is not null as set_moved, set_config('oneoff.wmt', :'wmt', true) is not null as set_wmt;

create temp table before_days on commit drop as
select d.day::date as day, r.status, r.tasks_done, r.tasks_total,
       (select count(*) from private.tasks_on(:'wmt', :'moved', d.day::date)) as due
  from generate_series(date '2026-12-21', date '2026-12-22', interval '1 day') d(day)
  left join public.day_results r on r.space_id = :'wmt' and r.user_id = :'moved' and r.day = d.day::date;
table before_days order by day;

do $$
declare
  v_user uuid := current_setting('oneoff.moved')::uuid;
  v_wmt uuid := current_setting('oneoff.wmt')::uuid;
  v_day date;
  v_status public.day_status;
begin
  if (select count(*) from before_days where due > 0 and status is not null) <> 2 then
    raise exception 'Both days must be closed and have something due';
  end if;
  foreach v_day in array array[date '2026-12-21', date '2026-12-22'] loop
    perform private.lock_member_day(v_wmt, v_user, v_day);
    -- Closed days take no ticks. This opens the day for this transaction only: the row goes again below, before the day
    -- is counted, and its month is one nobody uses, so the member's own "I slept off" for December isn't spent.
    insert into public.slept_off_uses (space_id, user_id, day, month, used_at, open_until)
    values (v_wmt, v_user, v_day, date '1900-01-01', private.rules_now() - interval '1 minute', private.rules_now() + interval '1 hour');
    insert into public.task_days (space_id, task_id, owner_id, day, done, ticked_at, mutation_id)
    select v_wmt, t.id, v_user, v_day, true, private.rules_now(), gen_random_uuid() from private.tasks_on(v_wmt, v_user, v_day) t
    on conflict (task_id, day) do update set done = true, ticked_at = excluded.ticked_at, mutation_id = excluded.mutation_id
      where not task_days.done;
    delete from public.slept_off_uses where space_id = v_wmt and user_id = v_user and day = v_day and month = date '1900-01-01';
    v_status := private.close_member_day(v_wmt, v_user, v_day);
    if v_status is distinct from 'perfect' then
      raise exception 'The day is % and not perfect: nothing is changed', v_status;
    end if;
    insert into public.audit_log (space_id, actor_id, action, target_table, target_id, details)
    values (v_wmt, null, 'day.ticked_for_member', 'day_results', v_user, jsonb_build_object('day', v_day, 'reason', 'Asked by the owner, 23 Dec'));
  end loop;
  if exists (select 1 from public.miss_items where space_id = v_wmt and member_id = v_user and day in (date '2026-12-21', date '2026-12-22')
                                               and status in ('open', 'submitted', 'bailed_out')) then
    raise exception 'Something is still owed for these days';
  end if;
end $$;

select r.day, r.status, r.tasks_done, r.tasks_total from public.day_results r where r.space_id = :'wmt' and r.user_id = :'moved' and r.day >= date '2026-12-19' order by r.day;
select s.streak, s.best_streak, s.last_closed_day from public.member_stats s where s.space_id = :'wmt' and s.user_id = :'moved';
select i.kind, i.day, i.status, i.member_id = i.owner_id as own from public.miss_items i where i.space_id = :'wmt' and i.member_id = :'moved' and i.day >= date '2026-12-20' order by i.day, i.kind;
commit;
