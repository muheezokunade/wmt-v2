-- Undo LONGER-EXCUSED (20270222997600) by itself, after its app code is reverted. Run as a one-off.
-- It refuses, changing nothing, if any period runs longer than 15 days (they were made with the longer choice): end or
-- shorten those first, with the member. Periods whose end was put back keep their days; only the flag goes.
-- Afterwards the functions, grants, the table's check and the notice sweep are as before 997600.
\set ON_ERROR_STOP on
begin;
do $$
begin
  if exists (select 1 from public.excused_periods where ends_on > starts_on + 15) then
    raise exception 'LONGER-EXCUSED undo: a period runs longer than 15 days; end or shorten it first';
  end if;
end $$;
drop function public.my_excused_options();
drop function public.reopen_excused(date);
drop function private.excused_reopenable(uuid, date);
drop function public.extend_excused(date);
drop function public.start_excused(date, boolean);
create function public.start_excused(p_back_on date)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
$function$

;
revoke all on function public.start_excused(date) from public, anon;
grant execute on function public.start_excused(date) to authenticated, service_role;
drop trigger excused_periods_length on public.excused_periods;
drop function private.excused_length_check();
alter table public.excused_periods drop constraint excused_periods_check;
alter table public.excused_periods add constraint excused_periods_check check (ends_on > starts_on and ends_on <= starts_on + 15);
alter table public.excused_periods drop column long, drop column reopened;
drop function private.excused_most_days(boolean);
drop table private.excused_settings;
do $$
declare
  f regprocedure := 'private.queue_due_notifications()'::regprocedure;
  v_old text := pg_get_functiondef(f);
  v_from integer := position('    -- LONGER-EXCUSED: the last day of her excused days' in v_old);
  v_to integer := position('    -- NEWCOMERS: "Save and finish later" and never back.' in v_old);
begin
  if v_from = 0 or v_to <= v_from then raise exception 'LONGER-EXCUSED undo: the notice sweep has changed; take its reminder out by hand'; end if;
  execute substr(v_old, 1, v_from - 1) || substr(v_old, v_to);
end $$;
commit;
