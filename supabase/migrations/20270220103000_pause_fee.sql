-- PAY-04 / DEC-24 (audit, 6 Dec): "no fee while paused". Nothing moved the membership fee when a member
-- booked a pause (grace.sql: "pausing the membership fee comes with PAY-04"), and no screen or function
-- could pause a subscription, so "a staging run covers pause" could not be done.
-- Now booking a pause moves the member's paid period and next charge (or a trial's end) later by the
-- pause's length, so no fee falls inside it; cancelling the pause before it starts moves them back.
-- A membership already past due is not moved: DEC-24 clears open items before a pause.

create function private.pause_moves_fee()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_days integer := new.end_day - new.start_day + 1;
  v_shift interval;
  v_sub public.subscriptions;
begin
  if tg_op = 'INSERT' and new.cancelled_at is null then
    v_shift := make_interval(days => v_days);
  elsif tg_op = 'UPDATE' and old.cancelled_at is null and new.cancelled_at is not null then
    v_shift := make_interval(days => -v_days);
  else
    return null;
  end if;
  select * into v_sub from public.subscriptions
   where space_id = new.space_id and user_id = new.user_id and status in ('active', 'trialing')
   order by created_at desc limit 1
   for update;
  if v_sub.id is null then return null; end if;
  update public.subscriptions
     set current_period_end = current_period_end + v_shift,
         next_charge_at = next_charge_at + v_shift,
         trial_ends_at = case when status = 'trialing' then trial_ends_at + v_shift else trial_ends_at end,
         updated_at = now()
   where id = v_sub.id;
  insert into public.audit_log (space_id, actor_id, action, target_table, target_id, details)
  values (new.space_id, new.user_id, case when v_shift > interval '0' then 'subscription.paused_fee_moved' else 'subscription.pause_cancelled_fee_moved_back' end,
          'subscriptions', v_sub.id, jsonb_build_object('days', v_days, 'pause', new.id));
  return null;
end;
$$;

create trigger pauses_move_fee after insert or update of cancelled_at on public.pauses
  for each row execute function private.pause_moves_fee();

revoke execute on function private.pause_moves_fee() from public, anon, authenticated;
