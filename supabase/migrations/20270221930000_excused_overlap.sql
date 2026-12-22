-- EXCUSED-OVERLAP (second audit, finding 5; #27, 22 Dec). start_excused checked that no period was running and then
-- inserted one, with nothing holding the check: two starts at the same moment (two taps, two devices) both went in,
-- leaving two active periods with different end days.
--
-- 1. start_excused and end_excused take turns, per account (excused days cover every Space she's in).
-- 2. The table itself refuses two periods of hers that share a day, by the days each one really covers
--    (starts_on up to ended_early_on, or ends_on). A period ended on the day it started covers none.

create extension if not exists btree_gist with schema extensions;

-- Periods that already overlap: no row is deleted and no day changes. An earlier period stops where the later one
-- starts; one that lies wholly inside another ends the day it started, so it covers nothing.
create function private.untangle_excused_periods()
returns integer
language plpgsql
set search_path = ''
as $$
declare
  v_pair record;
  v_count integer := 0;
begin
  loop
    select a.id as first_id, b.id as second_id, b.starts_on as second_start,
           coalesce(a.ended_early_on, a.ends_on) as first_end, coalesce(b.ended_early_on, b.ends_on) as second_end
      into v_pair
      from public.excused_periods a
      join public.excused_periods b on b.user_id = a.user_id and b.id <> a.id
       and (a.starts_on, a.created_at, a.id) < (b.starts_on, b.created_at, b.id)
       and daterange(a.starts_on, coalesce(a.ended_early_on, a.ends_on)) && daterange(b.starts_on, coalesce(b.ended_early_on, b.ends_on))
     order by a.user_id, a.starts_on, a.created_at, a.id, b.starts_on, b.created_at, b.id
     limit 1;
    exit when not found;
    if v_pair.second_end <= v_pair.first_end then
      update public.excused_periods set ended_early_on = starts_on where id = v_pair.second_id;
    else
      update public.excused_periods set ended_early_on = v_pair.second_start where id = v_pair.first_id;
    end if;
    v_count := v_count + 1;
  end loop;
  return v_count;
end;
$$;
revoke all on function private.untangle_excused_periods() from public, anon, authenticated;
select private.untangle_excused_periods();

alter table public.excused_periods add constraint excused_periods_no_overlap
  exclude using gist (user_id with =, daterange(starts_on, coalesce(ended_early_on, ends_on)) with &&);

create function private.lock_excused(p_user uuid)
returns void
language sql
volatile
set search_path = ''
as $$ select pg_advisory_xact_lock(hashtextextended('wmt.excused:' || p_user, 0)) $$;
revoke all on function private.lock_excused(uuid) from public, anon, authenticated;

create or replace function public.start_excused(p_back_on date)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := private.current_user_id();
  v_today date;
begin
  if v_user is null then raise exception 'not_signed_in' using errcode = '42501'; end if;
  if (select gender from public.profiles where id = v_user) is distinct from 'sister' then
    raise exception 'sisters_only' using errcode = '42501';
  end if;
  v_today := private.member_today(v_user);
  if p_back_on is null or p_back_on <= v_today or p_back_on > v_today + 15 then
    raise exception 'bad_back_date' using errcode = '22023';
  end if;
  -- EXCUSED-OVERLAP: one start or end at a time per account, so the check below sees every other one.
  perform private.lock_excused(v_user);
  if private.is_excused(v_user, v_today) then
    raise exception 'already_excused' using errcode = 'P0001';
  end if;
  begin
    insert into public.excused_periods (user_id, starts_on, ends_on) values (v_user, v_today, p_back_on);
  exception when exclusion_violation then
    -- A period that starts later than her today (she moved to a zone where it's still the day before).
    raise exception 'already_excused' using errcode = 'P0001';
  end;
  return jsonb_build_object('ends_on', p_back_on);
end;
$$;

create or replace function public.end_excused()
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := private.current_user_id();
  v_today date;
begin
  if v_user is null then raise exception 'not_signed_in' using errcode = '42501'; end if;
  perform private.lock_excused(v_user);
  v_today := private.member_today(v_user);
  -- From today her actions count again. A period that started today ends without a day.
  delete from public.excused_periods
   where user_id = v_user and starts_on = v_today and ended_early_on is null;
  update public.excused_periods set ended_early_on = v_today
   where user_id = v_user and starts_on < v_today and v_today < ends_on and ended_early_on is null;
end;
$$;
