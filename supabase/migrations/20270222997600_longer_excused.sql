-- LONGER-EXCUSED (Reviewer, #830 27 Dec 16:50 c665 and 18:13). With the prayers compulsory from PRAYERS-APART, a longer
-- time away from prayer (after giving birth) mustn't mean remembering to start excused days again every 15 days, and a
-- renewal forgotten mustn't turn into missed days.
--
-- * A longer choice: its most days are one database setting, private.excused_settings.longest_days, that Muheez gives.
--   Empty (as it is shipped), there is no longer choice anywhere and nothing shows a number for it: 15 days as now.
-- * Extending a period that's running, without ending it first, up to its own most days from the day it started.
-- * A private reminder on the last day, to the member only. Its words say nothing on a locked screen ("A reminder for
--   tomorrow" / "Open WMT to see it."); her own Today says what it is. Once, in one of her Spaces only.
-- * Once per period, if the days ran out and she hadn't finished: she can put the end back over the days that have just
--   closed (at most 7), within the period's most days, and those days close again. Nobody else sees why: the days are
--   simply closed again, as after a late tick, and nothing is logged with a reason.
-- * Excused days stay hers alone: excused_periods, its two new columns included, is readable by her only, and
--   my_excused_options answers for the signed-in sister only.
-- Undo by itself: scripts/oneoff/2027-01-longer-excused-undo.sql.

-- 1. The setting -------------------------------------------------------------------------------------------------------
create table private.excused_settings (
  one boolean primary key default true check (one),
  longest_days integer check (longest_days between 16 and 366)
);
insert into private.excused_settings (one, longest_days) values (true, null);
revoke all on private.excused_settings from public, anon, authenticated;
comment on column private.excused_settings.longest_days is
  'LONGER-EXCUSED: the most days the longer choice can last (Muheez gives the number). Null: no longer choice; 15 days as now.';

-- The most days a period can run: 15, or the longer setting for a longer one.
create function private.excused_most_days(p_long boolean)
returns integer
language sql
stable security definer
set search_path = ''
as $$
  select case when p_long then (select s.longest_days from private.excused_settings s) else 15 end
$$;
revoke all on function private.excused_most_days(boolean) from public, anon, authenticated;

-- 2. The periods: long, and whether its end was put back once ---------------------------------------------------------
alter table public.excused_periods add column long boolean not null default false,
                                   add column reopened boolean not null default false,
                                   -- "They've finished": the put-back box closes for good.
                                   add column reopen_declined boolean not null default false;
alter table public.excused_periods drop constraint excused_periods_check;
alter table public.excused_periods add constraint excused_periods_check check (ends_on > starts_on and ends_on <= starts_on + 366);

create function private.excused_length_check()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.ends_on > new.starts_on + coalesce(private.excused_most_days(new.long), 15) then
    raise exception 'bad_back_date' using errcode = '22023';
  end if;
  return new;
end;
$$;
revoke all on function private.excused_length_check() from public, anon, authenticated;
create trigger excused_periods_length before insert or update of ends_on, long on public.excused_periods
  for each row execute function private.excused_length_check();

-- 3. Start, with the longer choice ------------------------------------------------------------------------------------
-- The same as before (yesterday's app calls it with p_back_on only), plus p_long.
drop function public.start_excused(date);
create function public.start_excused(p_back_on date, p_long boolean default false)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := private.current_user_id();
  v_today date;
  v_most integer := private.excused_most_days(coalesce(p_long, false));
begin
  if v_user is null then raise exception 'not_signed_in' using errcode = '42501'; end if;
  if (select gender from public.profiles where id = v_user) is distinct from 'sister' then
    raise exception 'sisters_only' using errcode = '42501';
  end if;
  if v_most is null then raise exception 'no_longer_choice' using errcode = '22023'; end if;
  v_today := private.member_today(v_user);
  if p_back_on is null or p_back_on <= v_today or p_back_on > v_today + v_most then
    raise exception 'bad_back_date' using errcode = '22023';
  end if;
  -- EXCUSED-OVERLAP: one start or end at a time per account, so the check below sees every other one.
  perform private.lock_excused(v_user);
  if private.is_excused(v_user, v_today) then
    raise exception 'already_excused' using errcode = 'P0001';
  end if;
  begin
    insert into public.excused_periods (user_id, starts_on, ends_on, long) values (v_user, v_today, p_back_on, coalesce(p_long, false));
  exception when exclusion_violation then
    raise exception 'already_excused' using errcode = 'P0001';
  end;
  return jsonb_build_object('ends_on', p_back_on);
end;
$$;
revoke all on function public.start_excused(date, boolean) from public, anon;
grant execute on function public.start_excused(date, boolean) to authenticated;

-- 4. Extend while it runs ---------------------------------------------------------------------------------------------
-- From the short choice she can take the longer one here too, counted from the day it started.
create function public.extend_excused(p_back_on date, p_long boolean default false)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := private.current_user_id();
  v_today date;
  e public.excused_periods;
  v_long boolean;
begin
  if v_user is null then raise exception 'not_signed_in' using errcode = '42501'; end if;
  v_today := private.member_today(v_user);
  perform private.lock_excused(v_user);
  select * into e from public.excused_periods x
   where x.user_id = v_user and x.starts_on <= v_today and v_today < coalesce(x.ended_early_on, x.ends_on)
   order by x.starts_on desc limit 1;
  if not found then raise exception 'not_excused' using errcode = 'P0001'; end if;
  v_long := e.long or coalesce(p_long, false);
  if v_long and not e.long and private.excused_most_days(true) is null then
    raise exception 'no_longer_choice' using errcode = '22023';
  end if;
  if p_back_on is null or p_back_on <= e.ends_on or p_back_on > e.starts_on + private.excused_most_days(v_long) then
    raise exception 'bad_back_date' using errcode = '22023';
  end if;
  begin
    update public.excused_periods set ends_on = p_back_on, long = v_long where id = e.id;
  exception when exclusion_violation then
    raise exception 'bad_back_date' using errcode = '22023';
  end;
  return jsonb_build_object('ends_on', p_back_on);
end;
$$;
revoke all on function public.extend_excused(date, boolean) from public, anon;
grant execute on function public.extend_excused(date, boolean) to authenticated;

-- 4b. A closed day counted again: the steps a late tick and putting excused days back share --------------------------
-- Before the change: take the day's lock; once its lock time has passed, the day as it stands (closed now if the closer
-- hasn't reached it), and for a missed day what it blocked and the buddy notes still owed, read before the close cancels
-- its items. {before} or {before, blocked, owed}.
create function private.late_change_before(p_space uuid, p_user uuid, p_day date)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_before public.day_status;
begin
  perform private.lock_member_day(p_space, p_user, p_day);
  if private.rules_now() < private.effective_lock_at(p_space, p_user, p_day) then
    return jsonb_build_object('before', null);
  end if;
  select status into v_before from public.day_results where space_id = p_space and user_id = p_user and day = p_day;
  if not found then
    v_before := private.close_member_day(p_space, p_user, p_day);
  end if;
  if v_before is distinct from 'missed' then
    return jsonb_build_object('before', v_before);
  end if;
  return jsonb_build_object('before', v_before,
    'blocked', private.days_blocked_by(p_space, p_user, p_day),
    'owed', (select coalesce(jsonb_agg(i.id), '[]'::jsonb) from public.miss_items i
              where i.space_id = p_space and i.day >= p_day and i.kind = 'buddy_note' and i.status = 'open'));
end;
$$;
revoke all on function private.late_change_before(uuid, uuid, date) from public, anon, authenticated;

-- After the change: close the day again. SYNC-LATER 5: a day that counted never turns into a missed one; raised, it undoes
-- the caller's change (reopen_excused catches it per day and keeps the better result). A missed day that now counts: the
-- days it blocked are put right, and the member and the buddy hear it in the usual words. One reason and one log action for
-- every caller (Reviewer, #830 27 Dec 19:58), so nothing tells a late tick from excused days put back.
create function private.late_change_after(p_space uuid, p_user uuid, p_day date, p_was jsonb)
returns public.day_status
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_before text := p_was ->> 'before';
  v_reason constant text := 'The day counts now';
  v_status public.day_status;
  v_batch uuid;
begin
  v_status := private.close_member_day(p_space, p_user, p_day);
  -- (A day reopened by I slept off is open again, so it isn't held here.)
  if v_before in ('met', 'perfect') and v_status = 'missed'
     and not private.slept_off_open(p_space, p_user, p_day, private.rules_now()) then
    raise exception 'day_locked' using errcode = 'P0001';
  end if;
  if v_before = 'missed' and v_status in ('met', 'perfect') then
    v_batch := gen_random_uuid();
    perform private.follow_blocked(p_space, p_was -> 'blocked', v_reason, null, v_batch);
    perform private.tell_days_cleared(p_space,
      jsonb_build_array(jsonb_build_object('user', p_user, 'day', p_day))
        || (select coalesce(jsonb_agg(jsonb_build_object('user', u.user_id, 'day', u.day)), '[]'::jsonb)
              from public.missed_day_undos u where u.space_id = p_space and u.batch = v_batch),
      array(select jsonb_array_elements_text(p_was -> 'owed')::uuid), v_batch::text);
    insert into public.audit_log (space_id, actor_id, action, target_table, target_id, details)
    values (p_space, null, 'day.counted_late', 'day_results', p_user, jsonb_build_object('day', p_day, 'to', v_status, 'batch', v_batch));
  end if;
  return v_status;
end;
$$;
revoke all on function private.late_change_after(uuid, uuid, date, jsonb) from public, anon, authenticated;

-- set_task_done uses them, so both callers take the same steps.
do $$
declare
  f regprocedure := 'public.set_task_done(uuid, date, boolean, uuid, timestamp with time zone, timestamp with time zone)'::regprocedure;
  v_old text := pg_get_functiondef(f);
  v_new text := v_old;
begin
  v_new := replace(v_new, E'declare\n', E'declare\n  v_was jsonb;\n');
  v_new := replace(v_new, '  perform private.lock_member_day(v_task.space_id, v_user, p_day);
  -- SYNC-LATER: after the lock, the day as it stands before this change (closed now if the closer hasn''t reached it yet).
  if private.rules_now() >= v_lock_at then
    select status into v_before from public.day_results where space_id = v_task.space_id and user_id = v_user and day = p_day;
    if not found then
      v_before := private.close_member_day(v_task.space_id, v_user, p_day);
    end if;
  end if;
  -- A missed day that late ticks may turn round: what it blocked, and the buddy notes still owed, are read before the close
  -- cancels its items.
  if v_before = ''missed'' then
    v_was_missed := true;
    v_blocked := private.days_blocked_by(v_task.space_id, v_user, p_day);
    select coalesce(array_agg(i.id), ''{}'') into v_owed from public.miss_items i
     where i.space_id = v_task.space_id and i.day >= p_day and i.kind = ''buddy_note'' and i.status = ''open'';
  end if;', '  perform private.lock_member_day(v_task.space_id, v_user, p_day);
  -- LONGER-EXCUSED: the day before this change, and what a missed day blocked and still owes, in the step reopen_excused
  -- shares (it takes the same lock again, which is harmless).
  v_was := private.late_change_before(v_task.space_id, v_user, p_day);');
  v_new := replace(v_new, '      v_status := private.close_member_day(v_task.space_id, v_user, p_day);
      -- SYNC-LATER 5: a change that reaches us after the lock never turns a day that counted into a missed one. Raised here,
      -- it undoes this whole call: the tick, the close and anything the close did.
      -- (A day reopened by I slept off is open again, so it isn''t held here.)
      if v_before in (''met'', ''perfect'') and v_status = ''missed''
         and not private.slept_off_open(v_task.space_id, v_user, p_day, private.rules_now()) then
        raise exception ''day_locked'' using errcode = ''P0001'';
      end if;
      -- SYNC-LATER: the day counts now, so the days it blocked are put right, and the member and the buddy hear it.
      if v_was_missed and v_status in (''met'', ''perfect'') then
        v_batch := gen_random_uuid();
        perform private.follow_blocked(v_task.space_id, v_blocked, ''Late ticks reached us'', null, v_batch);
        perform private.tell_days_cleared(v_task.space_id,
          jsonb_build_array(jsonb_build_object(''user'', v_user, ''day'', p_day))
            || (select coalesce(jsonb_agg(jsonb_build_object(''user'', u.user_id, ''day'', u.day)), ''[]''::jsonb)
                  from public.missed_day_undos u where u.space_id = v_task.space_id and u.batch = v_batch),
          v_owed, v_batch::text);
        insert into public.audit_log (space_id, actor_id, action, target_table, target_id, details)
        values (v_task.space_id, null, ''day.counted_late'', ''day_results'', v_user,
                jsonb_build_object(''day'', p_day, ''to'', v_status, ''batch'', v_batch));
      end if;', '      -- SYNC-LATER 5 and the days put right, in the step reopen_excused shares (LONGER-EXCUSED).
      v_status := private.late_change_after(v_task.space_id, v_user, p_day, v_was);');
  if v_new = v_old or position('late_change_before' in v_new) = 0 or position('late_change_after' in v_new) = 0
     or position('days_blocked_by' in v_new) > 0 then
    raise exception 'set_task_done is not as expected';
  end if;
  execute v_new;
end;
$$;

-- 5. Not finished when they ran out: once, put the end back over the days just closed ---------------------------------
-- The period that ran out by itself (not ended by her), at most 7 days ago, not put back before.
create function private.excused_reopenable(p_user uuid, p_today date)
returns public.excused_periods
language sql
stable security definer
set search_path = ''
as $$
  select x.* from public.excused_periods x
   where x.user_id = p_user and x.ended_early_on is null and not x.reopened and not x.reopen_declined
     and x.ends_on <= p_today and x.ends_on >= p_today - 7
     and not exists (select 1 from public.excused_periods y where y.user_id = p_user and y.starts_on >= x.ends_on)
     -- Within its most days, or (a short one, with the longer number set) within the longer choice's (Reviewer 19:58).
     and (x.starts_on + private.excused_most_days(x.long) > p_today
          or (not x.long and x.starts_on + private.excused_most_days(true) > p_today))
   order by x.ends_on desc limit 1
$$;
revoke all on function private.excused_reopenable(uuid, date) from public, anon, authenticated;

create function public.reopen_excused(p_back_on date, p_long boolean default false)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := private.current_user_id();
  v_today date;
  e public.excused_periods;
  m record;
  d date;
  v_was jsonb;
  v_kept integer := 0;
  v_long boolean;
begin
  if v_user is null then raise exception 'not_signed_in' using errcode = '42501'; end if;
  v_today := private.member_today(v_user);
  perform private.lock_excused(v_user);
  e := private.excused_reopenable(v_user, v_today);
  if e.id is null then raise exception 'not_reopenable' using errcode = 'P0001'; end if;
  v_long := e.long or coalesce(p_long, false);
  if v_long and not e.long and private.excused_most_days(true) is null then
    raise exception 'no_longer_choice' using errcode = '22023';
  end if;
  if p_back_on is null or p_back_on <= v_today or p_back_on > e.starts_on + private.excused_most_days(v_long) then
    raise exception 'bad_back_date' using errcode = '22023';
  end if;
  update public.excused_periods set ends_on = p_back_on, reopened = true, long = v_long where id = e.id;
  -- The days that closed since it ran out close again, now inside it, in every Space she's in, with everything a late tick
  -- does: each day's lock, and a missed day that now counts puts right the days it blocked. Never worse: a day that counted
  -- and would now be missed (a ticked action set aside leaves the count) keeps its result, as SYNC-LATER 5 does.
  for m in select ms.space_id from public.memberships ms where ms.user_id = v_user and ms.status = 'active' loop
    for d in select r.day from public.day_results r
              where r.space_id = m.space_id and r.user_id = v_user and r.day >= e.ends_on and r.day < v_today
              order by r.day loop
      v_was := private.late_change_before(m.space_id, v_user, d);
      begin
        perform private.late_change_after(m.space_id, v_user, d, v_was);
      exception when sqlstate 'P0001' then
        if sqlerrm <> 'day_locked' then raise; end if;
        v_kept := v_kept + 1;               -- this day's close is undone; the day stays as it was
      end;
    end loop;
  end loop;
  return jsonb_build_object('ends_on', p_back_on);
end;
$$;
revoke all on function public.reopen_excused(date, boolean) from public, anon;
grant execute on function public.reopen_excused(date, boolean) to authenticated;

-- "They've finished": the put-back box closes for good.
create function public.decline_reopen_excused()
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := private.current_user_id();
  e public.excused_periods;
begin
  if v_user is null then raise exception 'not_signed_in' using errcode = '42501'; end if;
  perform private.lock_excused(v_user);
  e := private.excused_reopenable(v_user, private.member_today(v_user));
  if e.id is not null then
    update public.excused_periods set reopen_declined = true where id = e.id;
  end if;
end;
$$;
revoke all on function public.decline_reopen_excused() from public, anon;
grant execute on function public.decline_reopen_excused() to authenticated;

-- 6. What her own excused-days row needs ------------------------------------------------------------------------------
-- {longest: n or null, current: {starts_on, ends_on, long, latest} or null, reopen: {ended_on, starts_on, long, latest} or null}.
-- reopen.latest can be today or earlier when only the longer choice still reaches past today.
create function public.my_excused_options()
returns jsonb
language plpgsql
stable security definer
set search_path = ''
as $$
declare
  v_user uuid := private.current_user_id();
  v_today date;
  e public.excused_periods;
  r public.excused_periods;
begin
  if v_user is null then raise exception 'not_signed_in' using errcode = '42501'; end if;
  if (select gender from public.profiles where id = v_user) is distinct from 'sister' then return null; end if;
  v_today := private.member_today(v_user);
  select * into e from public.excused_periods x
   where x.user_id = v_user and x.starts_on <= v_today and v_today < coalesce(x.ended_early_on, x.ends_on)
   order by x.starts_on desc limit 1;
  r := private.excused_reopenable(v_user, v_today);
  return jsonb_build_object(
    'longest', private.excused_most_days(true),
    'current', case when e.id is null then null else jsonb_build_object(
      'starts_on', e.starts_on, 'ends_on', coalesce(e.ended_early_on, e.ends_on), 'long', e.long,
      'latest', e.starts_on + private.excused_most_days(e.long)) end,
    'reopen', case when e.id is not null or r.id is null then null else jsonb_build_object(
      'ended_on', r.ends_on, 'starts_on', r.starts_on, 'long', r.long,
      'latest', r.starts_on + private.excused_most_days(r.long)) end);
end;
$$;
revoke all on function public.my_excused_options() from public, anon;
grant execute on function public.my_excused_options() to authenticated;

-- 7. The reminder on the last day -------------------------------------------------------------------------------------
do $$
declare
  f regprocedure := 'private.queue_due_notifications()'::regprocedure;
  v_old text := pg_get_functiondef(f);
  v_mark text := '    -- NEWCOMERS: "Save and finish later" and never back.';
  v_new text;
begin
  v_new := replace(v_old, v_mark,
'    -- LONGER-EXCUSED: the last day of her excused days, 6pm to 7pm, once, in her first Space only. The words say
    -- nothing on a locked screen; her own Today says what it is and offers to extend.
    if v_local::time >= time ''18:00'' and v_local::time < time ''19:00''
       and m.space_id = (select ms.space_id from public.memberships ms where ms.user_id = m.user_id and ms.status = ''active''
                          order by ms.created_at, ms.space_id limit 1) then
      perform private.queue_notification(m.space_id, m.user_id, ''system'', ''A reminder for tomorrow'', ''Open WMT to see it.'',
                ''/today'', ''excused-ends:'' || e.ends_on, true)
         from public.excused_periods e
        where e.user_id = m.user_id and e.ended_early_on is null and e.ends_on = v_local::date + 1 and e.starts_on <= v_local::date;
    end if;
' || v_mark);
  if v_new = v_old or position(v_mark in v_old) = 0 then
    raise exception 'LONGER-EXCUSED: private.queue_due_notifications has changed; update this migration';
  end if;
  execute v_new;
end $$;
