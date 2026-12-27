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
                                   add column reopened boolean not null default false;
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
create function public.extend_excused(p_back_on date)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := private.current_user_id();
  v_today date;
  e public.excused_periods;
begin
  if v_user is null then raise exception 'not_signed_in' using errcode = '42501'; end if;
  v_today := private.member_today(v_user);
  perform private.lock_excused(v_user);
  select * into e from public.excused_periods x
   where x.user_id = v_user and x.starts_on <= v_today and v_today < coalesce(x.ended_early_on, x.ends_on)
   order by x.starts_on desc limit 1;
  if not found then raise exception 'not_excused' using errcode = 'P0001'; end if;
  if p_back_on is null or p_back_on <= e.ends_on or p_back_on > e.starts_on + private.excused_most_days(e.long) then
    raise exception 'bad_back_date' using errcode = '22023';
  end if;
  begin
    update public.excused_periods set ends_on = p_back_on where id = e.id;
  exception when exclusion_violation then
    raise exception 'bad_back_date' using errcode = '22023';
  end;
  return jsonb_build_object('ends_on', p_back_on);
end;
$$;
revoke all on function public.extend_excused(date) from public, anon;
grant execute on function public.extend_excused(date) to authenticated;

-- 5. Not finished when they ran out: once, put the end back over the days just closed ---------------------------------
-- The period that ran out by itself (not ended by her), at most 7 days ago, not put back before.
create function private.excused_reopenable(p_user uuid, p_today date)
returns public.excused_periods
language sql
stable security definer
set search_path = ''
as $$
  select x.* from public.excused_periods x
   where x.user_id = p_user and x.ended_early_on is null and not x.reopened
     and x.ends_on <= p_today and x.ends_on >= p_today - 7
     and not exists (select 1 from public.excused_periods y where y.user_id = p_user and y.starts_on >= x.ends_on)
     and private.excused_most_days(x.long) is not null and x.starts_on + private.excused_most_days(x.long) > p_today
   order by x.ends_on desc limit 1
$$;
revoke all on function private.excused_reopenable(uuid, date) from public, anon, authenticated;

create function public.reopen_excused(p_back_on date)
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
begin
  if v_user is null then raise exception 'not_signed_in' using errcode = '42501'; end if;
  v_today := private.member_today(v_user);
  perform private.lock_excused(v_user);
  e := private.excused_reopenable(v_user, v_today);
  if e.id is null then raise exception 'not_reopenable' using errcode = 'P0001'; end if;
  if p_back_on is null or p_back_on <= v_today or p_back_on > e.starts_on + private.excused_most_days(e.long) then
    raise exception 'bad_back_date' using errcode = '22023';
  end if;
  update public.excused_periods set ends_on = p_back_on, reopened = true where id = e.id;
  -- The days that closed since it ran out close again, now inside it, in every Space she's in. As after a late tick.
  for m in select ms.space_id from public.memberships ms where ms.user_id = v_user and ms.status = 'active' loop
    for d in select r.day from public.day_results r
              where r.space_id = m.space_id and r.user_id = v_user and r.day >= e.ends_on and r.day < v_today
              order by r.day loop
      perform private.close_member_day(m.space_id, v_user, d);
    end loop;
  end loop;
  return jsonb_build_object('ends_on', p_back_on);
end;
$$;
revoke all on function public.reopen_excused(date) from public, anon;
grant execute on function public.reopen_excused(date) to authenticated;

-- 6. What her own excused-days row needs ------------------------------------------------------------------------------
-- {longest: n or null, current: {starts_on, ends_on, long, latest} or null, reopen: {ended_on, latest} or null}.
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
      'ended_on', r.ends_on, 'latest', r.starts_on + private.excused_most_days(r.long)) end);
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
