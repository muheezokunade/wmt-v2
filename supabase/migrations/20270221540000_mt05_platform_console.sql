-- MT-05 (#27, 17 Dec): the platform console (/admin/platform), for WMT's owner after the second sign-in step. Off until
-- the platform flag `platform_console` is turned on.
--   * Every Space: its owner, how many members, how active, its price and whether it's open. Counts only: no names or emails
--     but the owner's, and nothing anyone wrote.
--   * Pause a Space, with a reason. Nothing in it is ticked, missed or charged, and nobody joins. Opening it again
--     makes the days it was closed free for everyone, and moves every open deadline on by the time it was closed.
--   * Let a Space charge the price it asked for (MT-01), say no, or take that back while nobody is paying.
--   * When a free Space gets a price (Muheez, #27, 17 Dec), the people already in it get 30 days' notice and keep free
--     access through it. They pay or leave; nobody is ever charged without paying themselves. After it, they're asked to
--     pay like any member whose fee is due. Whoever joins from then on pays the price.
--   * Each of these is written to the audit log with who and why, and the Space's owner is told.

-- One more allowed name on both flag tables, off, keeping whatever is already allowed. A migration that retypes
-- the whole list wipes out any flag merged after it was written. The coin shop (G-05) makes the same function.
create or replace function private.allow_feature_flag(p_key text, p_reason text)
returns void
language plpgsql
set search_path = ''
as $$
declare v_keys text[]; v_list text;
begin
  if p_key !~ '^[a-z][a-z0-9_]{2,40}$' then raise exception 'bad flag name %', p_key; end if;
  select array_agg(m[1] order by m[1]) into v_keys
    from pg_catalog.pg_constraint c, regexp_matches(pg_catalog.pg_get_constraintdef(c.oid), '''([a-z0-9_]+)''', 'g') m
   where c.conname = 'platform_flags_key_check' and c.conrelid = 'public.platform_flags'::regclass;
  if v_keys is null then raise exception 'platform_flags_key_check was not found'; end if;
  if not p_key = any (v_keys) then v_keys := v_keys || p_key; end if;
  select string_agg(quote_literal(k), ', ' order by k) into v_list from unnest(v_keys) k;
  execute 'alter table public.platform_flags drop constraint platform_flags_key_check, add constraint platform_flags_key_check check (key in (' || v_list || '))';
  execute 'alter table public.feature_flags drop constraint feature_flags_key_check, add constraint feature_flags_key_check check (key in (' || v_list || '))';
  insert into public.platform_flags (key, enabled, reason) values (p_key, false, p_reason) on conflict (key) do nothing;
end;
$$;
revoke execute on function private.allow_feature_flag(text, text) from public, anon, authenticated, service_role;
select private.allow_feature_flag('platform_console', 'MT-05: off until Muheez turns the platform console on');

-- The same rule as MT-04's (#484), so either can merge first.
create or replace function private.is_platform_operator()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from public.spaces s where s.slug = 'wmt' and private.has_role(s.id, '{owner}'))
$$;
revoke execute on function private.is_platform_operator() from public, anon;
grant execute on function private.is_platform_operator() to authenticated, service_role;

alter table public.spaces add column paused_at timestamptz;

-- The notice --------------------------------------------------------------------------------------------------------
-- A member under notice holds an ordinary subscription that is free until trial_ends_at, so pausing, leaving, paying and
-- running out all work as they do for a trial. price_notice only changes the words.
alter table public.subscriptions add column price_notice boolean not null default false;
-- Not the owner's to change (no grant): a Space can't shorten its own members' notice.
alter table public.space_settings add column price_notice_days smallint not null default 30 check (price_notice_days between 7 and 90);
-- When a Space that was free last got a price. Empty for WMT and every Space that always had one: nothing changes there.
alter table public.spaces add column priced_at timestamptz;

create function private.give_price_notice(p_space uuid, p_user uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_plan public.member_plans;
  v_sub public.subscriptions;
  v_name text := (select name from public.spaces where id = p_space);
  v_days integer := (select price_notice_days from public.space_settings where space_id = p_space);
begin
  if exists (select 1 from public.subscriptions where space_id = p_space and user_id = p_user and status not in ('cancelled', 'ended')) then return; end if;
  select * into v_plan from public.member_plans where space_id = p_space and active order by created_at desc limit 1;
  if v_plan.id is null or v_plan.amount_kobo = 0 then return; end if;
  insert into public.subscriptions (space_id, user_id, plan_id, status, trial_ends_at, price_notice)
  values (p_space, p_user, v_plan.id, 'trialing', private.lock_at(p_space, p_user, private.member_date(p_space, p_user) + v_days), true)
  returning * into v_sub;
  perform private.queue_notification(p_space, p_user, 'system', v_name || ' is getting a price',
    'It’s ' || private.money_text(v_plan.amount_kobo, v_plan.currency) || ' a month after ' || to_char(v_sub.trial_ends_at at time zone private.member_time_zone(p_space, p_user), 'FMDay FMDD FMMonth')
      || '. It’s free for you until then. Pay or leave from Membership: you’re never charged unless you pay.',
    '/you/membership', 'price-notice:' || v_sub.id);
end;
$$;
revoke execute on function private.give_price_notice(uuid, uuid) from public, anon, authenticated;

-- However the price is set: approved in the console, or by an owner who may charge. Runs after space_settings_plan.
create function private.free_space_priced()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if old.membership_fee_kobo = 0 and new.membership_fee_kobo > 0 then
    update public.spaces set priced_at = private.rules_now() where id = new.space_id;
    perform private.give_price_notice(new.space_id, m.user_id) from public.memberships m
      where m.space_id = new.space_id and m.status = 'active' and m.role not in ('owner', 'admin');
  elsif old.membership_fee_kobo > 0 and new.membership_fee_kobo = 0 then
    -- Free again: nobody who never paid owes anything, and nobody stays blocked over it.
    update public.subscriptions set status = 'ended', ended_at = private.rules_now()
     where space_id = new.space_id and status in ('trialing', 'past_due', 'blocked') and current_period_end is null;
    update public.spaces set priced_at = null where id = new.space_id;
  end if;
  return null;
end;
$$;
revoke execute on function private.free_space_priced() from public, anon, authenticated;
create trigger space_settings_price_notice after update of membership_fee_kobo on public.space_settings
  for each row execute function private.free_space_priced();

-- Whoever joins after that pays the price: after the Space's free trial, if it has one and they haven't been here
-- before (start_trial), otherwise before they can tick. Someone who stops being an admin was already here: notice.
create function private.joined_priced_space()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_plan public.member_plans;
  v_id uuid;
begin
  if new.status <> 'active' or new.role in ('owner', 'admin') then return null; end if;
  if not exists (select 1 from public.spaces where id = new.space_id and priced_at is not null) then return null; end if;
  if tg_op = 'UPDATE' and old.status = 'active' then
    if old.role in ('owner', 'admin') then perform private.give_price_notice(new.space_id, new.user_id); end if;
    return null;
  end if;
  if exists (select 1 from public.subscriptions where space_id = new.space_id and user_id = new.user_id and status not in ('cancelled', 'ended')) then return null; end if;
  select * into v_plan from public.member_plans where space_id = new.space_id and active order by created_at desc limit 1;
  if v_plan.id is null or v_plan.amount_kobo = 0 then return null; end if;
  if v_plan.trial_days > 0 and not exists (select 1 from public.subscriptions where space_id = new.space_id and user_id = new.user_id) then return null; end if;
  insert into public.subscriptions (space_id, user_id, plan_id, status, grace_ends_at)
  values (new.space_id, new.user_id, v_plan.id, 'past_due', private.rules_now()) returning id into v_id;
  perform private.queue_notification(new.space_id, new.user_id, 'system', 'Pay to get started',
    (select name from public.spaces where id = new.space_id) || ' is ' || private.money_text(v_plan.amount_kobo, v_plan.currency) || ' a month. Pay from Membership to start ticking.',
    '/you/membership', 'join-pay:' || v_id);
  return null;
end;
$$;
revoke execute on function private.joined_priced_space() from public, anon, authenticated;
create trigger memberships_priced_space after insert or update of role, status on public.memberships
  for each row execute function private.joined_priced_space();

-- As 20270221124000 left it, with words of its own for a member under notice.
create or replace function private.trial_payments()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  s record;
  v_now timestamptz := private.rules_now();
  v_count integer := 0;
  v_fee text;
  v_end text;
  v_name text;
begin
  for s in
    select x.*, p.amount_kobo, p.currency, private.member_time_zone(x.space_id, x.user_id) as tz
      from public.subscriptions x
      join public.member_plans p on p.id = x.plan_id
     where x.status = 'trialing' and x.trial_ends_at is not null and x.trial_ends_at - interval '3 days' <= v_now
     for update of x
  loop
    v_name := (select name from public.spaces where id = s.space_id);
    v_fee := private.money_text(s.amount_kobo, s.currency);
    v_end := to_char(s.trial_ends_at at time zone s.tz, 'FMDay FMDD FMMonth');
    if s.trial_ends_at > v_now then
      perform private.queue_notification(s.space_id, s.user_id, 'system',
        case when s.price_notice then v_name || ' is free for you until ' || v_end else 'Your free trial ends ' || v_end end,
        case when s.price_notice then 'After that it’s ' || v_fee || ' a month. Pay or leave from Membership: you’re never charged unless you pay.'
             else 'Pay ' || v_fee || ' from Membership to keep going. Your membership then renews on the day you pay.' end,
        '/you/membership', 'trial-pay:' || s.id, false);
    else
      update public.subscriptions
         set status = 'past_due', grace_ends_at = s.trial_ends_at + interval '5 days', next_charge_at = null
       where id = s.id;
      perform private.queue_notification(s.space_id, s.user_id, 'system',
        case when s.price_notice then v_name || ' isn’t free any more' else 'Your free trial has ended' end,
        'Pay ' || v_fee || ' from Membership within 5 days to keep ticking.', '/you/membership', 'trial-ended:' || s.id, true);
      insert into public.audit_log (space_id, actor_id, action, target_table, target_id, details)
      values (s.space_id, null, 'subscription.trial_ended', 'subscriptions', s.id,
              jsonb_build_object('grace_ends_at', s.trial_ends_at + interval '5 days'));
      v_count := v_count + 1;
    end if;
  end loop;
  return v_count;
end;
$$;

-- The space, locked, once the caller, the switch and the reason have been checked. WMT itself can't be paused or barred.
create function private.platform_space(p_space uuid, p_reason text)
returns public.spaces
language plpgsql
security definer
set search_path = ''
as $$
declare s public.spaces;
begin
  if not private.is_platform_operator() then raise exception 'not_allowed' using errcode = '42501'; end if;
  if not public.feature_enabled('platform_console') then perform private.feature_refuse('platform_console'); end if;
  if char_length(btrim(coalesce(p_reason, ''))) not between 3 and 300 then raise exception 'reason_needed' using errcode = '22023'; end if;
  select * into s from public.spaces where id = p_space for update;
  if s.id is null then raise exception 'not_found' using errcode = 'P0001'; end if;
  if s.slug = 'wmt' then raise exception 'not_wmt' using errcode = '22023'; end if;
  return s;
end;
$$;
revoke execute on function private.platform_space(uuid, text) from public, anon, authenticated;

create function private.platform_did(p_space uuid, p_action text, p_reason text, p_title text, p_body text, p_details jsonb default '{}')
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare v_log uuid;
begin
  insert into public.audit_log (space_id, actor_id, action, target_table, target_id, details)
  values (p_space, private.current_user_id(), p_action, 'spaces', p_space, p_details || jsonb_build_object('reason', btrim(p_reason)))
  returning id into v_log;
  perform private.queue_notification(p_space, m.user_id, 'system', p_title, p_body, '/you', 'platform:' || v_log, true)
     from public.memberships m where m.space_id = p_space and m.role = 'owner' and m.status = 'active';
end;
$$;
revoke execute on function private.platform_did(uuid, text, text, text, text, jsonb) from public, anon, authenticated;

create function public.platform_spaces()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare v_plans jsonb := '{}';
begin
  if not private.is_platform_operator() then raise exception 'not_allowed' using errcode = '42501'; end if;
  if not public.feature_enabled('platform_console') then perform private.feature_refuse('platform_console'); end if;
  -- The plan each Space has with the platform, once MT-04 is in.
  if to_regclass('public.space_platform_plans') is not null then
    execute $q$ select coalesce(jsonb_object_agg(space_id, case when exempt then 'exempt' else plan_key || ' · ' || status end), '{}') from public.space_platform_plans $q$ into v_plans;
  end if;
  return (
    select coalesce(jsonb_agg(jsonb_build_object(
             'id', s.id, 'name', s.name, 'slug', s.slug, 'status', s.status, 'created_at', s.created_at, 'paused_at', s.paused_at, 'is_wmt', s.slug = 'wmt',
             'owner', (select jsonb_build_object('first_name', p.first_name, 'email', u.email) from public.memberships m join public.profiles p on p.id = m.user_id
                         join auth.users u on u.id = m.user_id where m.space_id = s.id and m.role = 'owner' and m.status = 'active'),
             'members', (select count(*) from public.memberships m where m.space_id = s.id and m.status = 'active'),
             'active_week', (select count(distinct d.owner_id) from public.task_days d where d.space_id = s.id and d.done and d.day > (private.rules_now())::date - 7),
             'paying', (select count(*) from public.subscriptions x where x.space_id = s.id and x.status in ('active', 'past_due') and x.current_period_end is not null),
             'deciding', (select count(*) from public.subscriptions x where x.space_id = s.id and x.status = 'trialing' and x.price_notice),
             'notice_days', (select c.price_notice_days from public.space_settings c where c.space_id = s.id),
             'charging', s.charging, 'fee_kobo', (select c.membership_fee_kobo from public.space_settings c where c.space_id = s.id),
             'asked_fee_kobo', s.asked_fee_kobo, 'asked_trial_days', s.asked_trial_days, 'plan', v_plans ->> s.id::text,
             'last', (select jsonb_build_object('action', l.action, 'reason', l.details ->> 'reason', 'at', l.created_at) from public.audit_log l
                       where l.space_id = s.id and l.action like 'platform.%' order by l.created_at desc limit 1)
           ) order by s.slug <> 'wmt', (s.charging = 'waiting') desc, s.created_at desc), '[]')
      from public.spaces s);
end;
$$;
revoke execute on function public.platform_spaces() from public, anon;
grant execute on function public.platform_spaces() to authenticated;

-- While a Space is paused, the hourly jobs (trials, renewals, lapsed and ended memberships, unanswered requests) would
-- still reach its dates. So those dates are parked 100 years ahead, in hours so nothing is lost to a calendar, and
-- brought back when it opens again. A payment already on its way can land meanwhile: its new date isn't parked, so it
-- only moves on by the time the Space was closed.
create function private.unpark(p_at timestamptz, p_closed interval)
returns timestamptz
language sql
stable
set search_path = ''
as $$ select case when p_at > private.rules_now() + interval '438000 hours' then p_at - interval '876000 hours' else p_at end + p_closed $$;
revoke execute on function private.unpark(timestamptz, interval) from public, anon, authenticated;

create function public.platform_pause_space(p_space uuid, p_reason text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  s public.spaces := private.platform_space(p_space, p_reason);
  c_park constant interval := interval '876000 hours';
  v_report jsonb;
begin
  if s.status <> 'active' then raise exception 'not_open' using errcode = 'P0001'; end if;
  -- Days that are already over are closed first, as they would have been a minute later.
  for i in 1 .. 100 loop
    perform private.enqueue_day_closes(private.rules_now(), 60, 500, p_space);
    v_report := private.process_day_close_batch(private.rules_now(), 500, p_space);
    exit when (v_report ->> 'closed')::int + (v_report ->> 'failed')::int + (v_report ->> 'skipped')::int = 0;
  end loop;
  perform private.platform_did(p_space, 'platform.paused', p_reason, 'Your Space is paused',
    s.name || ' is paused by WMT: ' || btrim(p_reason) || '. Nothing is missed or charged while it’s paused.');
  update public.subscriptions set trial_ends_at = trial_ends_at + c_park, next_charge_at = next_charge_at + c_park, grace_ends_at = grace_ends_at + c_park
   where space_id = p_space and status not in ('ended', 'blocked');
  update public.membership_exits set access_until = access_until + c_park where space_id = p_space and ended_at is null;
  update public.extension_requests set deadline = deadline + c_park where space_id = p_space and status = 'pending';
  update public.pardon_requests set created_at = created_at + c_park where space_id = p_space and status = 'open';
  -- Any that couldn't be closed are found again when it opens.
  delete from private.day_close_queue where space_id = p_space and status in ('pending', 'retry');
  update public.spaces set status = 'suspended', paused_at = private.rules_now() where id = p_space;
  return public.platform_spaces();
end;
$$;
revoke execute on function public.platform_pause_space(uuid, text) from public, anon;
grant execute on function public.platform_pause_space(uuid, text) to authenticated;

create function public.platform_open_space(p_space uuid, p_reason text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  s public.spaces := private.platform_space(p_space, p_reason);
  v_now timestamptz := private.rules_now();
  v_closed interval;
  v_requests uuid[];
  v_from date;
  v_to date;
begin
  if s.status <> 'suspended' then raise exception 'not_paused' using errcode = 'P0001'; end if;
  -- In hours, for the same reason as the parking.
  v_closed := make_interval(secs => extract(epoch from v_now - coalesce(s.paused_at, v_now)));
  update public.spaces set status = 'active', paused_at = null where id = p_space;

  -- Every day that was still open when it closed, up to today, wherever each member is: free, like Eid.
  select min(case when private.lock_at(p_space, m.user_id, d.day - 1) > s.paused_at then d.day - 1 else d.day end), max((v_now at time zone d.tz)::date) into v_from, v_to
    from public.memberships m
    cross join lateral (select z.tz, (coalesce(s.paused_at, v_now) at time zone z.tz)::date as day from (select private.member_time_zone(p_space, m.user_id) as tz) z) d
   where m.space_id = p_space and m.status = 'active';
  insert into public.free_days (space_id, day, reason, created_by)
  select p_space, x::date, 'Space paused', private.current_user_id() from generate_series(v_from, v_to, interval '1 day') x
  on conflict do nothing;

  select coalesce(array_agg(id), '{}') into v_requests from public.extension_requests where space_id = p_space and status = 'pending';
  update public.subscriptions
     set trial_ends_at = private.unpark(trial_ends_at, v_closed), next_charge_at = private.unpark(next_charge_at, v_closed), grace_ends_at = private.unpark(grace_ends_at, v_closed),
         current_period_end = current_period_end + v_closed
   where space_id = p_space and status not in ('ended', 'blocked');
  update public.membership_exits set access_until = private.unpark(access_until, v_closed) where space_id = p_space and ended_at is null;
  update public.miss_items set due_at = due_at + v_closed where space_id = p_space and status = 'open';
  -- A longer paid period normally means the fee was paid, which closes a request for more time (D-20). Not here.
  update public.extension_requests set status = 'pending', decided_at = null, deadline = private.unpark(deadline, v_closed) where id = any (v_requests);
  update public.pardon_requests set created_at = private.unpark(created_at, v_closed) where space_id = p_space and status = 'open';

  perform private.platform_did(p_space, 'platform.opened', p_reason, 'Your Space is open again',
    s.name || ' is open again. The days it was paused don’t count for anyone, and every open deadline has moved on by the same time.',
    jsonb_build_object('paused_at', s.paused_at, 'free_from', v_from, 'free_to', v_to));
  return public.platform_spaces();
end;
$$;
revoke execute on function public.platform_open_space(uuid, text) from public, anon;
grant execute on function public.platform_open_space(uuid, text) to authenticated;

-- The paused page is all its owner can open, so the reason is there too. Nobody else gets one.
create function public.why_paused(p_space uuid)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select l.details ->> 'reason' from public.audit_log l join public.spaces s on s.id = l.space_id and s.status = 'suspended'
   where l.space_id = p_space and l.action = 'platform.paused'
     and exists (select 1 from public.memberships m where m.space_id = p_space and m.user_id = private.current_user_id() and m.role = 'owner' and m.status = 'active')
   order by l.created_at desc limit 1
$$;
revoke execute on function public.why_paused(uuid) from public, anon;
grant execute on function public.why_paused(uuid) to authenticated;

-- p_allow: yes to the price it asked for, or no. No also takes charging back, but only while nobody there has paid.
create function public.platform_charging(p_space uuid, p_allow boolean, p_reason text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare s public.spaces := private.platform_space(p_space, p_reason);
begin
  if p_allow then
    if s.charging <> 'waiting' then raise exception 'nothing_asked' using errcode = 'P0001'; end if;
    update public.spaces set charging = 'allowed', asked_fee_kobo = null, asked_trial_days = null where id = p_space;
    update public.space_settings set membership_fee_kobo = s.asked_fee_kobo, trial_days = s.asked_trial_days where space_id = p_space;
    perform private.platform_did(p_space, 'platform.charging_allowed', p_reason, 'Your price is approved',
      s.name || ' now costs ' || private.money_text(s.asked_fee_kobo, 'NGN') || ' a month for anyone who joins. The people already in it have '
        || (select price_notice_days from public.space_settings where space_id = p_space) || ' days to choose.', jsonb_build_object('fee_kobo', s.asked_fee_kobo));
  else
    if s.charging = 'off' then raise exception 'nothing_asked' using errcode = 'P0001'; end if;
    if s.charging = 'allowed' and exists (select 1 from public.subscriptions where space_id = p_space and status not in ('ended', 'cancelled') and current_period_end is not null) then
      raise exception 'has_paying_members' using errcode = 'P0001';
    end if;
    update public.spaces set charging = 'off', asked_fee_kobo = null, asked_trial_days = null where id = p_space;
    update public.space_settings set membership_fee_kobo = 0, trial_days = 0 where space_id = p_space and membership_fee_kobo > 0;
    perform private.platform_did(p_space, 'platform.charging_refused', p_reason, 'Your price wasn’t approved', s.name || ' stays free: ' || btrim(p_reason) || '.');
  end if;
  return public.platform_spaces();
end;
$$;
revoke execute on function public.platform_charging(uuid, boolean, text) from public, anon;
grant execute on function public.platform_charging(uuid, boolean, text) to authenticated;

-- Nothing new from a member while their Space is paused, however it's sent (an old tab, a phone that was offline). The
-- app shows a paused page instead. The jobs and an account's deletion aren't a member's call, so they go through; a new
-- payment never does, whoever starts it. A journal entry written offline is still taken: it's her writing, and it
-- would be lost.
create function private.refuse_while_paused()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if (tg_table_name = 'payments' or private.current_user_id() is not null)
     and exists (select 1 from public.spaces where id = new.space_id and status = 'suspended') then
    raise exception 'space_paused' using errcode = 'P0001';
  end if;
  return new;
end;
$$;
revoke execute on function private.refuse_while_paused() from public, anon, authenticated;
do $$
declare t text;
begin
  foreach t in array array['task_days', 'miss_items'] loop
    execute format('create trigger a_space_paused before insert or update on public.%I for each row execute function private.refuse_while_paused()', t);
  end loop;
  foreach t in array array['payments', 'tasks', 'goals', 'community_posts', 'leave_days', 'pauses', 'slept_off_uses', 'extension_requests', 'pardon_requests', 'files',
                           'invites', 'free_days', 'quran_focus_sessions', 'quran_recitations', 'learn_study_days', 'money_entries', 'shop_redemptions'] loop
    continue when to_regclass('public.' || t) is null;   -- the coin shop (G-05), if it's in
    execute format('create trigger a_space_paused before insert on public.%I for each row execute function private.refuse_while_paused()', t);
  end loop;
end $$;
