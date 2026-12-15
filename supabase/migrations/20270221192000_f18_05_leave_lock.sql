-- F18-05 (F-18 review, #271): two leave bookings at the same moment could both use the last leave day.
--
-- book_leave counts the member's booked days for the month (private.leave_left) and then inserts.
-- Nothing held the count between the check and the insert, so two bookings for different days
-- at once (two taps, two devices) both saw one day left and both went in: two booked days on an
-- allowance of one, and an extra day protected from the missed-day rules and their penalties.
--
-- Fix: a transaction lock per member and Space before the checks. Cancelling, and booking in
-- different Spaces or by different members, don't wait on it. Grants are kept by create or replace.

create or replace function public.book_leave(p_space uuid, p_day date)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_user uuid := private.current_user_id();
  v_today date;
  v_month date := date_trunc('month', p_day)::date;
begin
  if v_user is null or not private.is_member(p_space) then raise exception 'not_allowed' using errcode = '42501'; end if;
  -- F18-05: one booking at a time per member and Space, so the allowance below is checked
  -- against every booking already made, including one made at the same moment.
  perform pg_advisory_xact_lock(hashtextextended('wmt.leave:' || p_space || ':' || v_user, 0));
  v_today := private.member_date(p_space, v_user);
  if p_day <= v_today then raise exception 'book_ahead' using errcode = 'P0001'; end if;
  if v_month > (date_trunc('month', v_today) + interval '1 month')::date then raise exception 'too_far' using errcode = 'P0001'; end if;
  if exists (select 1 from public.free_days where space_id = p_space and day = p_day) then
    raise exception 'already_free' using errcode = 'P0001';
  end if;
  if exists (select 1 from public.leave_days where space_id = p_space and user_id = v_user and day = p_day and status = 'booked') then
    raise exception 'already_booked' using errcode = 'P0001';
  end if;
  if private.leave_left(p_space, v_user, v_month) < 1 then raise exception 'no_leave_left' using errcode = 'P0001'; end if;
  insert into public.leave_days (space_id, user_id, day) values (p_space, v_user, p_day);
  return private.leave_left(p_space, v_user, v_month);
end;
$function$;
