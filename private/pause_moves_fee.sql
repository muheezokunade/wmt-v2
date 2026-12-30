-- private.pause_moves_fee()
-- Can run it: only other database functions
-- Trigger: pauses_move_fee on pauses
-- Migrations that create or patch it:
--   20270220103000_pause_fee.sql
--   20270222891000_free_days_from_first_day.sql
--   20270222996000_pause_keeps_fee_date.sql

CREATE OR REPLACE FUNCTION private.pause_moves_fee()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_sub public.subscriptions;
  v_days integer;
  v_shift interval;
  -- private.end_pause_steps: an admin is ending a pause early. It cancels the pause, then puts back the days that stay paused.
  v_ending boolean := coalesce(current_setting('wmt.pause_kept_until', true), '') <> '';
  v_away boolean := coalesce(current_setting('wmt.days_away', true), '') = 'on';   -- public.reactivate_member
  v_moves boolean;   -- does this new pause move the date?
begin
  if tg_op = 'INSERT' then
    if new.cancelled_at is not null then return null; end if;
  elsif not (old.cancelled_at is null and new.cancelled_at is not null) then
    return null;
  end if;
  if tg_op = 'UPDATE' then perform set_config('wmt.pause_fee_left', '', true); end if;
  select * into v_sub from public.subscriptions
   where space_id = new.space_id and user_id = new.user_id and status in ('active', 'trialing')
   order by created_at desc limit 1
   for update;
  if v_sub.id is null then return null; end if;
  -- The rule: a new pause doesn't move the fee date, unless it was made before the start date (private.pause_fee_rule_from).
  v_moves := coalesce((new.created_at at time zone 'Africa/Lagos')::date < private.pause_fee_rule_from(), false);
  -- FREE DAYS, whatever the date: they go on waiting for a pause, as before (Muheez, 28 Dec). For them not to, take this line out:
  v_moves := v_moves or v_sub.status = 'trialing';
  -- The days put back when a pause ends early keep that pause's own share, and days away always move the date.
  if tg_op = 'INSERT' and not (v_ending or v_away or v_moves) then return null; end if;

  if tg_op = 'UPDATE' then
    v_days := private.pause_fee_days(new.space_id, v_sub.id, new.id);   -- only what this same pause added
    if v_days <= 0 then return null; end if;
    -- The days that stay paused keep their share, and never more than this pause had added.
    if v_ending then perform set_config('wmt.pause_fee_left', v_days::text, true); end if;
    v_shift := make_interval(days => -v_days);
  else
    v_days := new.end_day - new.start_day + 1;
    if v_sub.status = 'trialing' and v_sub.free_from is not null then   -- NEWCOMERS: only days from the first free day on
      v_days := greatest(0, new.end_day - greatest(new.start_day, v_sub.free_from) + 1);
    end if;
    if v_ending and not v_away then
      v_days := least(v_days, coalesce(nullif(current_setting('wmt.pause_fee_left', true), '')::integer, 0));
      if v_days > 0 then
        perform set_config('wmt.pause_fee_left', (current_setting('wmt.pause_fee_left', true)::integer - v_days)::text, true);
      end if;
    end if;
    if v_days = 0 then return null; end if;
    v_shift := make_interval(days => v_days);
  end if;

  update public.subscriptions
     set current_period_end = current_period_end + v_shift,
         next_charge_at = next_charge_at + v_shift,
         trial_ends_at = case when status = 'trialing' then trial_ends_at + v_shift else trial_ends_at end,
         updated_at = now()
   where id = v_sub.id;
  insert into public.audit_log (space_id, actor_id, action, target_table, target_id, details)
  values (new.space_id, new.user_id, case when tg_op = 'INSERT' then 'subscription.paused_fee_moved' else 'subscription.pause_cancelled_fee_moved_back' end,
          'subscriptions', v_sub.id, jsonb_build_object('days', v_days, 'pause', new.id));
  return null;
end;
$function$;
