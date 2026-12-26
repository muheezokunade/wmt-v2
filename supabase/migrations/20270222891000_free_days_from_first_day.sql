-- NEWCOMERS, free days (Claude 4, #830 25 Dec): Join now says "Your first 10 days are to see if the WMT community is where
-- you want to be", and a sign-up from 26 December counts from 1 January. Free days started at the first tick, practice
-- included, so someone who practised from 28 December had only 6 of their 10 on counted days. A tick before the first
-- counted day (rules_first.counts_from) now starts them on that day. Nobody else changes: counts_from is null for them,
-- and greatest() ignores it. The kept free days of someone who paid before their first check-in start the same way.
-- subscriptions.free_from keeps that day, so before it the screens say "Your 10 days start on Friday 1 January", not
-- "13 days left" (Reviewer, #830 13:57). It is null for everyone whose free days started at their tick.

alter table public.subscriptions add column if not exists free_from date;
comment on column public.subscriptions.free_from is 'NEWCOMERS: the free days start on this day, later than the first tick (a practice tick before the first counted day). Null otherwise.';

CREATE OR REPLACE FUNCTION private.start_trial()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_plan public.member_plans;
  v_today date;
  v_from date;
begin
  if not new.done then return new; end if;
  -- NEWCOMERS: a practice tick before the first counted day starts the free days on that day, not before it.
  v_from := greatest(new.day, (select r.counts_from from private.rules_first r where r.space_id = new.space_id and r.user_id = new.owner_id));
  -- Already has (or had) a membership of any kind: nothing to start.
  if exists (select 1 from public.subscriptions where space_id = new.space_id and user_id = new.owner_id) then
    if exists (select 1 from public.subscriptions where space_id = new.space_id and user_id = new.owner_id and free_waits) then
      perform private.start_kept_free_days(new.space_id, new.owner_id, v_from);
      if v_from > new.day then
        update public.subscriptions set free_from = v_from
         where space_id = new.space_id and user_id = new.owner_id and status not in ('cancelled', 'ended');
      end if;   -- FREE-DAYS
    end if;
    return new;
  end if;
  -- Members only: the Space's owner and admins run it (asked on #27).
  if not exists (select 1 from public.memberships where space_id = new.space_id and user_id = new.owner_id
                    and status = 'active' and role = 'member') then
    return new;
  end if;
  -- Moved from the old app (MG-01): their membership comes with them, never a new trial.
  if exists (select 1 from migration.id_map where old_table = 'users' and new_id = new.owner_id) then return new; end if;
  -- A live tick (today or yesterday's open day), not history.
  v_today := private.member_date(new.space_id, new.owner_id);
  if new.day < v_today - 1 then return new; end if;
  select * into v_plan from public.member_plans where space_id = new.space_id and active order by created_at desc limit 1;
  if v_plan.id is null or v_plan.amount_kobo = 0 or v_plan.trial_days = 0 then return new; end if;

  insert into public.subscriptions (space_id, user_id, plan_id, status, trial_ends_at, free_from)
  values (new.space_id, new.owner_id, v_plan.id, 'trialing',
          private.lock_at(new.space_id, new.owner_id, v_from + v_plan.trial_days - 1), nullif(v_from, new.day));
  insert into public.audit_log (space_id, actor_id, action, target_table, target_id, details)
  values (new.space_id, new.owner_id, 'subscription.trial_started', 'profiles', new.owner_id,
          jsonb_build_object('first_day', v_from, 'trial_days', v_plan.trial_days));
  return new;
end;
$function$;

-- Admin → Members: the owner sees when someone's free days start, so "Free trial · 13 days left" isn't shown before them.
drop function if exists pg_temp.patch(regprocedure, text, text);
create function pg_temp.patch(p_fn regprocedure, p_old text, p_new text) returns void language plpgsql as $$
declare
  def text := pg_get_functiondef(p_fn);
begin
  if (length(def) - length(replace(def, p_old, ''))) / length(p_old) <> 1 then
    raise exception 'NEWCOMERS: % has changed; update this migration', p_fn using errcode = 'P0001';
  end if;
  execute replace(def, p_old, p_new);
end $$;
select pg_temp.patch('public.admin_members(uuid)'::regprocedure,
  'case when v_owner then sub.trial_ends_at end as trial_ends_at,',
  'case when v_owner then sub.trial_ends_at end as trial_ends_at, case when v_owner then sub.free_from end as free_from,');
select pg_temp.patch('public.admin_members(uuid)'::regprocedure,
  'select s.status, s.trial_ends_at, s.current_period_end, s.grace_ends_at',
  'select s.status, s.trial_ends_at, s.free_from, s.current_period_end, s.grace_ends_at');
drop function pg_temp.patch(regprocedure, text, text);

-- A pause before the free days start doesn't use any of them, so it doesn't move their end. Only its days from free_from
-- on do (the pause sheet says the same). Everyone else: as before.
create or replace function private.pause_moves_fee()
 returns trigger
 language plpgsql
 security definer
 set search_path to ''
as $function$
declare
  v_days integer := new.end_day - new.start_day + 1;
  v_shift interval;
  v_sub public.subscriptions;
begin
  if not (tg_op = 'INSERT' and new.cancelled_at is null)
     and not (tg_op = 'UPDATE' and old.cancelled_at is null and new.cancelled_at is not null) then
    return null;
  end if;
  select * into v_sub from public.subscriptions
   where space_id = new.space_id and user_id = new.user_id and status in ('active', 'trialing')
   order by created_at desc limit 1
   for update;
  if v_sub.id is null then return null; end if;
  if v_sub.status = 'trialing' and v_sub.free_from is not null then
    v_days := greatest(0, new.end_day - greatest(new.start_day, v_sub.free_from) + 1);
    if v_days = 0 then return null; end if;
  end if;
  v_shift := make_interval(days => case when tg_op = 'INSERT' then v_days else -v_days end);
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
$function$;

-- A practice day has no "MUST left" for the family or the buddy to see (Reviewer, #830 16:11): their own Today says
-- "Practice day", and nothing about the day counts. Any day that doesn't count (private.counts_on) answers null.
create function pg_temp.patch(p_fn regprocedure, p_old text, p_new text) returns void language plpgsql as $$
declare
  def text := pg_get_functiondef(p_fn);
begin
  if (length(def) - length(replace(def, p_old, ''))) / length(p_old) <> 1 then
    raise exception 'NEWCOMERS: % has changed; update this migration', p_fn using errcode = 'P0001';
  end if;
  execute replace(def, p_old, p_new);
end $$;
select pg_temp.patch('private.family_must_left(uuid,uuid)'::regprocedure,
$o$  if v_now >= private.lock_at(p_space, p_user, v_day) then
    return null;
  end if;$o$,
$n$  if v_now >= private.lock_at(p_space, p_user, v_day) then
    return null;
  end if;
  if not private.counts_on(p_space, p_user, v_day) then   -- NEWCOMERS: a practice day
    return null;
  end if;$n$);
drop function pg_temp.patch(regprocedure, text, text);
