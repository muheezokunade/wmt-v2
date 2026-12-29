-- PAUSE-FEE (Muheez, 28 Dec): "Pausing does not extend your payment date." It replaces PAY-04's "no fee while paused"
-- (20270220103000): a pause of all actions made from 1 January 2027 on leaves the fee date and the paid period where they are,
-- whoever makes it and however it ends. In the free days a pause goes on moving their end by its length, before and after that.
--   * NOBODY'S DATE CHANGES WHEN THIS RUNS. A pause that already moved a fee date keeps what it moved.
--   * Cancelling such a pause takes back exactly the days that same pause added (the audit log has them), and ending it early
--     takes back only the days that weren't used, as before. A pause that moved nothing takes nothing back.
--   * Coming back after being deactivated (public.reactivate_member) isn't a member's pause: every day away still moves the date,
--     as now ("The paid time they had left is kept for when they come back."), a day away inside a pause included.
-- Safe to run again after its undo (scripts/oneoff/2026-12-pause-fee-undo.sql).

-- THE START DATE, in this one place: the line marked THE DATE. To change it before the release, change that line,
-- and the app's words with it: PAUSE_FEE_RULE_FROM in src/lib/pauseRequests.ts is the same date (a test compares the two).
--   * A pause made before that day (Lagos) still moves the fee date, as before, and cancelling or ending it, even after that
--     day, gives back only what it added. A pause made on that day or later doesn't move it.
--   * Empty (select null::date) or a date already past: the rule holds for every new pause from the minute this runs.
--   * "Made" is when the pause itself is saved (pauses.created_at). For a request that's when an admin approves it, not when it
--     was asked for: until then there's no pause and the days count as normal. Asked for on 31 December and approved on
--     1 January is a pause made on 1 January.
--   * Once this has run somewhere, don't edit it here: create or replace this function in a new migration. Changing the date
--     never moves a fee date; it only decides for pauses made after the change.
create or replace function private.pause_fee_rule_from()
returns date
language sql
immutable
set search_path = ''
as $$
  select date '2027-01-01'   -- THE DATE
$$;
revoke all on function private.pause_fee_rule_from() from public, anon, authenticated;

-- The days a pause has added to a membership and not given back: 0 for one that moved nothing.
create or replace function private.pause_fee_days(p_space uuid, p_sub uuid, p_pause uuid)
returns integer
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(sum(case when a.action = 'subscription.paused_fee_moved' then 1 else -1 end * (a.details ->> 'days')::integer), 0)::integer
    from public.audit_log a
   where a.space_id = p_space and a.target_id = p_sub and a.details ->> 'pause' = p_pause::text
     and a.action in ('subscription.paused_fee_moved', 'subscription.pause_cancelled_fee_moved_back')
$$;
revoke all on function private.pause_fee_days(uuid, uuid, uuid) from public, anon, authenticated;

create or replace function private.pause_moves_fee()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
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
$$;
revoke all on function private.pause_moves_fee() from public, anon, authenticated;

-- Back after being deactivated: the days away become pauses, and those move the date. A day away that was already inside a
-- pause gets no new one: if that pause moved the date (one from before the rule), the day is counted; if not, it's added here.
create or replace function private.away_days_keep_fee(p_space uuid, p_user uuid, p_from date, p_until date, p_deactivation uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_sub public.subscriptions;
  v_days integer;
begin
  select * into v_sub from public.subscriptions
   where space_id = p_space and user_id = p_user and status in ('active', 'trialing')
   order by created_at desc limit 1
   for update;
  if v_sub.id is null then return; end if;
  select count(*) into v_days
    from generate_series(p_from, p_until, interval '1 day') d
   where (v_sub.status <> 'trialing' or v_sub.free_from is null or d::date >= v_sub.free_from)
     and exists (select 1 from public.pauses z where z.space_id = p_space and z.user_id = p_user and z.cancelled_at is null
                    and d::date between z.start_day and z.end_day and private.pause_fee_days(p_space, v_sub.id, z.id) <= 0);
  if v_days = 0 then return; end if;
  update public.subscriptions
     set current_period_end = current_period_end + make_interval(days => v_days),
         next_charge_at = next_charge_at + make_interval(days => v_days),
         trial_ends_at = case when status = 'trialing' then trial_ends_at + make_interval(days => v_days) else trial_ends_at end,
         updated_at = now()
   where id = v_sub.id;
  insert into public.audit_log (space_id, actor_id, action, target_table, target_id, details)
  values (p_space, p_user, 'subscription.away_days_added', 'subscriptions', v_sub.id, jsonb_build_object('days', v_days, 'deactivation', p_deactivation));
end;
$$;
revoke all on function private.away_days_keep_fee(uuid, uuid, date, date, uuid) from public, anon, authenticated;

create function pg_temp.patch(p_function regprocedure, p_old text, p_new text) returns void language plpgsql as $patch$
declare def text := pg_get_functiondef(p_function);
begin
  if (length(def) - length(replace(def, p_old, ''))) / length(p_old) <> 1 then
    raise exception 'PAUSE-FEE: % is not what we expect', p_function;
  end if;
  execute replace(def, p_old, p_new);
end;
$patch$;

do $two$
begin
  -- The days away keep moving the date, in the function as it is now.
  if pg_get_functiondef('public.reactivate_member(uuid,uuid,uuid)'::regprocedure) !~ 'wmt\.days_away' then
    perform pg_temp.patch('public.reactivate_member(uuid,uuid,uuid)',
      $o$  insert into public.pauses (space_id, user_id, start_day, end_day)
  select p_space, p_user, min(day), max(day)$o$,
      $n$  -- PAUSE-FEE: a pause doesn't move the fee date any more, but every day away still does.
  perform private.away_days_keep_fee(p_space, p_user, x.from_day, v_until, x.id);
  perform set_config('wmt.days_away', 'on', true);
  insert into public.pauses (space_id, user_id, start_day, end_day)
  select p_space, p_user, min(day), max(day)$n$);
    perform pg_temp.patch('public.reactivate_member(uuid,uuid,uuid)',
      $o$   group by run, part;
$o$, $n$   group by run, part;
  perform set_config('wmt.days_away', '', true);
$n$);
  end if;
  -- A fee can now fall due inside a pause, and a paused day is never missed: "Last day to pay" mustn't say it is.
  if pg_get_functiondef('private.trial_payments()'::regprocedure) ~ 'each day until you pay is missed'
     and pg_get_functiondef('private.trial_payments()'::regprocedure) !~ 'PAUSE-FEE' then
    perform pg_temp.patch('private.trial_payments()',
      $o$case when not private.counts_on(s.space_id, s.user_id, (s.grace_ends_at at time zone s.tz)::date + 1)
$o$,
      $n$case when not private.counts_on(s.space_id, s.user_id, (s.grace_ends_at at time zone s.tz)::date + 1)
                               or exists (select 1 from public.pauses z where z.space_id = s.space_id and z.user_id = s.user_id   -- PAUSE-FEE
                                            and z.cancelled_at is null and (s.grace_ends_at at time zone s.tz)::date + 1 between z.start_day and z.end_day)
$n$);
  end if;
end $two$;

drop function pg_temp.patch(regprocedure, text, text);   -- a release applies the updates in one session, and 997000 makes its own
