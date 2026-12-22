-- DAY-30 (a) (Muheez's yes, #27 22 Dec): members moved on the night of 29 December first hear about v2 on the morning
-- of the 30th, so the 30th doesn't count for them: it is a leave day WMT gives them. It closes as leave, keeps their
-- streak and owes nothing, and earns no XP. It must not use up any of their own leave allowance, so a given day is
-- marked, and the allowance counts only the days a member booked herself.

-- 1. Who gave the day: null for a member's own leave, 'move' for the day WMT gave at the move.
alter table public.leave_days add column given text check (given in ('move'));
comment on column public.leave_days.given is
  'DAY-30: null for leave the member booked; ''move'' for the day WMT gave members moved on 29 Dec. Given days close as leave but use no allowance.';

-- 2. The allowance counts only her own days (the carry into the next month too). The rest of leave_left is kept.
do $$
declare
  def text := pg_get_functiondef('private.leave_left(uuid,uuid,date)'::regprocedure);
  old_rule constant text := $a$where space_id = p_space and user_id = p_user and status = 'booked'$a$;
begin
  if (length(def) - length(replace(def, old_rule, ''))) / length(old_rule) <> 1 then
    raise exception 'DAY-30: leave_left should count booked days in exactly one place; look again';
  end if;
  execute replace(def, old_rule, old_rule || ' and given is null');
end $$;

-- 3. She can't cancel a day WMT gave (cancelling would make it an ordinary day, which she never chose).
do $$
declare
  def text := pg_get_functiondef('public.cancel_leave(uuid,date)'::regprocedure);
  old_rule constant text := $a$where space_id = p_space and user_id = v_user and day = p_day and status = 'booked';$a$;
begin
  if position(old_rule in def) = 0 then
    raise exception 'DAY-30: cancel_leave has changed; look again';
  end if;
  execute replace(def, old_rule, replace(old_rule, ';', ' and given is null;'));
end $$;

-- 4. The move gives the day, one member at a time (scripts/migration/move-steps.sql, only in the run that moves
--    everyone, with -v moved_before). Safe to run again. A member who already booked that day herself keeps her own
--    booking; nothing is given on a group free day. Returns how many days it gave (0 or 1).
create function migration.give_move_leave(p_email text, p_day date)
returns integer
language plpgsql
set search_path = ''
as $$
declare
  v_space uuid := (select id from public.spaces where slug = 'wmt');
  v_given integer;
begin
  if v_space is null then raise exception 'no WMT space'; end if;
  if p_email is null or p_day is null then raise exception 'give_move_leave needs an email and a day'; end if;
  if exists (select 1 from public.free_days where space_id = v_space and day = p_day) then
    return 0;
  end if;
  insert into public.leave_days (space_id, user_id, day, given)
  select v_space, u.id, p_day, 'move'
    from auth.users u
    join public.memberships ms on ms.space_id = v_space and ms.user_id = u.id
   where lower(u.email) = lower(p_email)
     and not exists (select 1 from public.leave_days l
                      where l.space_id = v_space and l.user_id = u.id and l.day = p_day and l.status = 'booked');
  get diagnostics v_given = row_count;
  return v_given;
end;
$$;
revoke execute on function migration.give_move_leave(text, date) from public, anon, authenticated;
