-- PAY-06 (07 C19, C6; DEC-23): a member cancels from Membership. The early-exit charge is shown
-- before they confirm; access runs to the end of the period they have (the paid month, or the
-- trial), then the membership ends.
--
-- DEC-23: leaving after the 10-day trial carries the fee for each day remaining in the period, plus
-- a buddy voice note for each day remaining (Terms: "you owe ₦5,000 for each day remaining in that
-- period"). Inside the trial there is nothing to pay. The charge isn't taken here: it is recorded
-- in membership_exits, and A-03 collects it (owner or admin), so nothing is charged without a person.
--
-- Cancelling stops renewals at once (claim_renewals and the reminders already skip
-- cancel_at_period_end). Once access_until passes, end_cancelled_memberships (daily) marks the
-- subscription ended and the member as having left the Space.

create table public.membership_exits (
  id               uuid primary key default gen_random_uuid(),
  space_id         uuid not null references public.spaces (id) on delete cascade,
  user_id          uuid not null references public.profiles (id) on delete cascade,
  subscription_id  uuid not null references public.subscriptions (id) on delete cascade,
  cancelled_at     timestamptz not null,
  access_until     timestamptz not null,
  in_trial         boolean not null,
  days_remaining   integer not null check (days_remaining >= 0),
  amount_kobo      bigint not null check (amount_kobo >= 0),   -- the early-exit charge (DEC-23)
  voice_notes      integer not null check (voice_notes >= 0),   -- buddy voice notes owed (DEC-23)
  settled_at       timestamptz,                                -- A-03: collected, or waived by the owner
  settled_by       uuid references public.profiles (id),
  settlement_note  text check (char_length(settlement_note) <= 300),
  ended_at         timestamptz,                                -- when access ended
  created_at       timestamptz not null default now(),
  constraint membership_exits_subscription_key unique (subscription_id)
);
create index membership_exits_space_idx on public.membership_exits (space_id, cancelled_at desc);
alter table public.membership_exits enable row level security;
create policy membership_exits_select on public.membership_exits for select to authenticated
  using (user_id = (select private.current_user_id()) or private.has_role(space_id, '{owner,admin}'));
revoke all on public.membership_exits from anon;
grant select on public.membership_exits to authenticated;

-- What leaving now would cost: the member's current subscription, days left after today (their own
-- date), the fee for each, and a buddy voice note for each.
create function private.exit_quote(p_space uuid, p_user uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  s public.subscriptions;
  v_fee bigint;
  v_now timestamptz := private.rules_now();
  v_today date := private.member_date(p_space, p_user);
  v_tz text := private.member_time_zone(p_space, p_user);
  v_trial boolean;
  v_until timestamptz;
  v_days integer;
begin
  select * into s from public.subscriptions
   where space_id = p_space and user_id = p_user and status not in ('cancelled', 'ended')
   order by created_at desc limit 1;
  if s.id is null then return null; end if;
  select amount_kobo into v_fee from public.member_plans where id = s.plan_id;

  v_trial := s.status = 'trialing' or (s.trial_ends_at is not null and s.trial_ends_at > v_now and s.current_period_end is null);
  v_until := case when v_trial then greatest(coalesce(s.trial_ends_at, v_now), v_now)
                  else greatest(coalesce(s.current_period_end, v_now), v_now) end;
  v_days := case when v_trial then 0 else greatest(0, (v_until at time zone v_tz)::date - v_today) end;

  return jsonb_build_object(
    'subscription_id', s.id,
    'status', s.status,
    'in_trial', v_trial,
    'access_until', v_until,
    'days_remaining', v_days,
    'fee_kobo', coalesce(v_fee, 0),
    'amount_kobo', v_days * coalesce(v_fee, 0),
    'voice_notes', v_days);
end;
$$;

-- For the cancel screen: the charge, before they confirm.
create function public.membership_exit_quote(p_space uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_user uuid := private.current_user_id();
begin
  if v_user is null then raise exception 'not_signed_in' using errcode = '42501'; end if;
  if not private.is_member(p_space) then raise exception 'not_allowed' using errcode = '42501'; end if;
  return private.exit_quote(p_space, v_user);
end;
$$;

-- Cancel. p_expected_kobo is the charge the member was shown; if it has changed (the day turned
-- over), nothing happens and the screen shows the new one.
create function public.cancel_membership(p_space uuid, p_expected_kobo bigint)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := private.current_user_id();
  q jsonb;
  v_sub uuid;
  v_exit uuid;
begin
  if v_user is null then raise exception 'not_signed_in' using errcode = '42501'; end if;
  if not private.is_member(p_space) then raise exception 'not_allowed' using errcode = '42501'; end if;
  perform pg_advisory_xact_lock(hashtext('cancel_membership'), hashtext(v_user::text || p_space::text));
  q := private.exit_quote(p_space, v_user);
  if q is null then raise exception 'nothing_to_cancel' using errcode = 'P0001'; end if;
  -- An unpaid renewal is paid or settled with an admin first; there is no period left to run.
  if q ->> 'status' in ('past_due', 'blocked', 'paused') then raise exception 'not_cancellable' using errcode = 'P0001'; end if;
  if (q ->> 'amount_kobo')::bigint <> p_expected_kobo then raise exception 'quote_changed' using errcode = 'P0001'; end if;
  v_sub := (q ->> 'subscription_id')::uuid;

  update public.subscriptions
     set status = 'cancelled', cancel_at_period_end = true, cancelled_at = private.rules_now(), next_charge_at = null
   where id = v_sub;
  insert into public.membership_exits (space_id, user_id, subscription_id, cancelled_at, access_until, in_trial,
                                       days_remaining, amount_kobo, voice_notes)
  values (p_space, v_user, v_sub, private.rules_now(), (q ->> 'access_until')::timestamptz, (q ->> 'in_trial')::boolean,
          (q ->> 'days_remaining')::integer, (q ->> 'amount_kobo')::bigint, (q ->> 'voice_notes')::integer)
  returning id into v_exit;
  insert into public.audit_log (space_id, actor_id, action, target_table, target_id, details)
  values (p_space, v_user, 'subscription.cancelled', 'subscriptions', v_sub,
          q - 'subscription_id' - 'status' || jsonb_build_object('exit_id', v_exit));
  return q - 'subscription_id' || jsonb_build_object('exit_id', v_exit);
end;
$$;

-- Daily: once a cancelled member's access runs out, the subscription ends and they leave the Space.
create function private.end_cancelled_memberships()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  e record;
  v_count integer := 0;
begin
  for e in
    select x.id, x.space_id, x.user_id, x.subscription_id
      from public.membership_exits x
      join public.subscriptions s on s.id = x.subscription_id and s.status = 'cancelled'
     where x.ended_at is null and x.access_until <= private.rules_now()
     for update of x
  loop
    update public.subscriptions set status = 'ended' where id = e.subscription_id;
    update public.memberships set status = 'left', updated_at = now()
     where space_id = e.space_id and user_id = e.user_id and status = 'active' and role = 'member';
    update public.membership_exits set ended_at = private.rules_now() where id = e.id;
    insert into public.audit_log (space_id, actor_id, action, target_table, target_id, details)
    values (e.space_id, null, 'subscription.ended', 'subscriptions', e.subscription_id, jsonb_build_object('exit_id', e.id));
    v_count := v_count + 1;
  end loop;
  return v_count;
end;
$$;

revoke execute on function private.exit_quote(uuid, uuid), private.end_cancelled_memberships() from public, anon, authenticated;
revoke execute on function public.membership_exit_quote(uuid), public.cancel_membership(uuid, bigint) from public, anon;
grant execute on function public.membership_exit_quote(uuid), public.cancel_membership(uuid, bigint) to authenticated;

select cron.schedule('wmt-end-cancelled-memberships', '20 0 * * *', 'select private.end_cancelled_memberships()');
