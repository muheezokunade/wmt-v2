-- DEACTIVATE (Muheez, 22 Dec; Reviewer's nine rules on #27, 08:15): an admin deactivates a member who has gone quiet or
-- is taking a break, and reactivates them later.
--
-- While away, membership status 'deactivated' shuts them out of everything that asks for an active member: no days
-- close, no leaderboard, no family. Added here: no messages, no charge, no new item owed.
-- On return the days away become ordinary pauses (DEC-24), so every screen and rule already treats them as neutral:
-- nothing is missed, the streak is kept, and pause_moves_fee moves the paid or trial days on. Days count from tomorrow.
-- What was owed stays as it was; a deadline that hadn't passed keeps the time it had left.

alter table public.memberships drop constraint memberships_status_check;
alter table public.memberships add constraint memberships_status_check
  check (status in ('active', 'left', 'removed', 'deactivated'));

create table public.member_deactivations (
  id              uuid primary key default gen_random_uuid(),
  space_id        uuid not null references public.spaces (id) on delete cascade,
  user_id         uuid not null references public.profiles (id) on delete cascade,
  reason          text not null check (char_length(btrim(reason)) between 10 and 500),
  deactivated_by  uuid references public.profiles (id) on delete set null,
  deactivated_at  timestamptz not null,
  from_day        date not null,                       -- the first day that doesn't count
  family_id       uuid references public.buddy_families (id) on delete set null,
  subscription_id uuid references public.subscriptions (id) on delete set null,
  subscription_status public.subscription_status,      -- what it was before it was frozen
  reactivated_by  uuid references public.profiles (id) on delete set null,
  reactivated_at  timestamptz,
  until_day       date                                 -- the last day that doesn't count
);
create unique index member_deactivations_current on public.member_deactivations (space_id, user_id) where reactivated_at is null;
create index member_deactivations_user on public.member_deactivations (user_id);
alter table public.member_deactivations enable row level security;
revoke all on public.member_deactivations from public, anon, authenticated;
grant select on public.member_deactivations to authenticated;
create policy member_deactivations_select on public.member_deactivations for select to authenticated
  using (private.has_role(space_id, '{owner,admin}'));

-- An admin's own API right to update memberships.status (A-07) must not skip the rules below. This function runs as
-- the caller, so only a direct API update has the role 'authenticated' here.
create function private.deactivation_only_by_function()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if old.status is distinct from new.status and 'deactivated' in (old.status, new.status) and current_user in ('authenticated', 'anon') then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  return new;
end;
$$;
create trigger a_deactivation_only_by_function before update of status on public.memberships
  for each row execute function private.deactivation_only_by_function();

-- Who may do it: an admin or the owner; for an admin, only the owner; nobody for themselves or the owner.
create function private.may_deactivate(p_space uuid, p_user uuid, p_role public.space_role)
returns void
language plpgsql
stable
set search_path = ''
as $$
begin
  if p_user = private.current_user_id() then raise exception 'yourself' using errcode = 'P0001'; end if;
  if p_role = 'owner' then raise exception 'owner_not_here' using errcode = 'P0001'; end if;
  if p_role = 'admin' and not private.has_role(p_space, '{owner}') then raise exception 'owner_only' using errcode = '42501'; end if;
end;
$$;
revoke all on function private.may_deactivate(uuid, uuid, public.space_role), private.deactivation_only_by_function() from public, anon, authenticated;

create function public.deactivate_member(p_space uuid, p_user uuid, p_reason text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_admin uuid := private.current_user_id();
  v_now timestamptz := private.rules_now();
  v_role public.space_role;
  v_today date;
  v_from date;
  v_day date;
  v_family uuid;
  v_sub public.subscriptions;
  v_pair record;
  v_reason text := btrim(coalesce(p_reason, ''));
begin
  perform private.require_admin(p_space);
  select role into v_role from public.memberships where space_id = p_space and user_id = p_user and status = 'active' for update;
  if not found then raise exception 'not_a_member' using errcode = 'P0001'; end if;
  perform private.may_deactivate(p_space, p_user, v_role);
  if char_length(v_reason) < 10 then raise exception 'reason_too_short' using errcode = '22023'; end if;
  if char_length(v_reason) > 500 then raise exception 'reason_too_long' using errcode = '22023'; end if;

  -- Money first, one at a time with her payments (as cancel_membership does).
  select * into v_sub from public.subscriptions
   where space_id = p_space and user_id = p_user and status not in ('cancelled', 'ended') for update;
  if exists (select 1 from public.payments x
              where x.space_id = p_space and x.user_id = p_user and x.kind = 'membership' and x.status = 'pending'
                and x.created_at > v_now - case when x.reference like 'wmt\_r%' then interval '1 day' else interval '1 hour' end) then
    raise exception 'payment_in_progress' using errcode = 'P0001';
  end if;
  -- They have cancelled: access ends by itself on the date they were told.
  if exists (select 1 from public.membership_exits where space_id = p_space and user_id = p_user and ended_at is null
                and access_until > v_now) then
    raise exception 'already_leaving' using errcode = 'P0001';
  end if;

  -- The first day still open: nothing from it on counts. Days whose lock has passed close now, as they would have.
  v_today := private.member_date(p_space, p_user);
  v_from := case when v_now < private.lock_at(p_space, p_user, v_today - 1) then v_today - 1
                 when v_now < private.lock_at(p_space, p_user, v_today) then v_today
                 else v_today + 1 end;
  for v_day in
    select d::date from generate_series(greatest(
        (select (created_at at time zone private.member_time_zone(p_space, p_user))::date from public.memberships where space_id = p_space and user_id = p_user),
        (select max(day) + 1 from public.day_results where space_id = p_space and user_id = p_user),
        v_from - 60), v_from - 1, interval '1 day') d
  loop
    perform private.close_member_day(p_space, p_user, v_day);
  end loop;

  if v_sub.id is not null then
    update public.subscriptions set status = 'paused' where id = v_sub.id;
  end if;

  -- Their place in the family and the pair are freed from today.
  select family_id into v_family from public.buddy_family_members where space_id = p_space and user_id = p_user and left_on is null;
  delete from public.buddy_family_members where space_id = p_space and user_id = p_user and left_on is null and joined_on >= v_today;
  update public.buddy_family_members set left_on = v_today where space_id = p_space and user_id = p_user and (left_on is null or left_on > v_today);
  for v_pair in
    select id, kind, started_on, case when member_a = p_user then member_b else member_a end as other
      from public.buddy_pairs where space_id = p_space and p_user in (member_a, member_b) and (ended_on is null or ended_on > v_today)
     for update
  loop
    if v_pair.started_on >= v_today then
      delete from public.buddy_pairs where id = v_pair.id;
    else
      update public.buddy_pairs set ended_on = v_today where id = v_pair.id;
    end if;
    if v_pair.kind = 'buddy' then
      -- Only that the pair has ended: never why.
      perform private.queue_notification(p_space, v_pair.other, 'system', 'Your buddy pair has ended',
        'Speak to an admin if you have a question about your next buddy.', '/today', 'pair-ended:' || v_pair.id);
    end if;
  end loop;

  update public.memberships set status = 'deactivated' where space_id = p_space and user_id = p_user;

  -- What was waiting to be sent isn't.
  update public.whatsapp_messages w set status = 'skipped'
    from public.notifications n where n.id = w.notification_id and n.space_id = p_space and n.user_id = p_user and w.status = 'queued';
  update public.notifications
     set push_status = case when push_status = 'queued' then 'off' else push_status end,
         email_status = case when email_status = 'queued' then 'off' else email_status end
   where space_id = p_space and user_id = p_user and (push_status = 'queued' or email_status = 'queued');

  insert into public.member_deactivations (space_id, user_id, reason, deactivated_by, deactivated_at, from_day, family_id, subscription_id, subscription_status)
  values (p_space, p_user, v_reason, v_admin, v_now, v_from, v_family, v_sub.id, v_sub.status);
  insert into public.audit_log (space_id, actor_id, action, target_table, target_id, details)
  values (p_space, v_admin, 'membership.deactivated', 'memberships', p_user,
          jsonb_build_object('reason', v_reason, 'from_day', v_from, 'family', v_family, 'subscription', v_sub.status));
end;
$$;

create function public.reactivate_member(p_space uuid, p_user uuid, p_family uuid default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_admin uuid := private.current_user_id();
  v_now timestamptz := private.rules_now();
  v_role public.space_role;
  x public.member_deactivations;
  v_until date;
  v_days integer;
  v_shift interval;
begin
  perform private.require_admin(p_space);
  select role into v_role from public.memberships where space_id = p_space and user_id = p_user and status = 'deactivated' for update;
  if not found then raise exception 'not_deactivated' using errcode = 'P0001'; end if;
  perform private.may_deactivate(p_space, p_user, v_role);
  select * into x from public.member_deactivations where space_id = p_space and user_id = p_user and reactivated_at is null for update;
  if x.id is null then raise exception 'not_deactivated' using errcode = 'P0001'; end if;
  if p_family is not null then
    if not exists (select 1 from public.buddy_families where id = p_family and space_id = p_space and archived_at is null) then
      raise exception 'family_not_found' using errcode = 'P0001';
    end if;
    perform pg_advisory_xact_lock(hashtextextended('family-places:' || p_family, 0));
    if (select count(*) from public.buddy_family_members where family_id = p_family and left_on is null) >= 10 then
      raise exception 'family_full' using errcode = 'P0001';
    end if;
  end if;

  -- Today is still neutral; their days count from tomorrow.
  v_until := private.member_date(p_space, p_user);
  v_days := greatest(0, v_until - x.from_day + 1);
  v_shift := make_interval(days => v_days);

  -- The subscription thaws first, so that the pauses below move an active or trial one on by the days away.
  update public.subscriptions
     set status = case when status = 'paused' then x.subscription_status
                       when status = 'blocked' and x.subscription_status <> 'blocked' then 'past_due'
                       else status end
   where id = x.subscription_id and status in ('paused', 'blocked');
  update public.subscriptions
     set grace_ends_at = grace_ends_at + v_shift, next_charge_at = next_charge_at + v_shift
   where id = x.subscription_id and status = 'past_due';

  update public.memberships set status = 'active' where space_id = p_space and user_id = p_user;

  -- Leave they had booked in those days is given back; a pause they already had keeps its own days (and its fee).
  update public.leave_days set status = 'cancelled', cancelled_at = v_now
   where space_id = p_space and user_id = p_user and status = 'booked' and day between x.from_day and v_until;
  insert into public.pauses (space_id, user_id, start_day, end_day)
  select p_space, p_user, min(day), max(day)
    from (select day, run, (row_number() over (partition by run order by day) - 1) / 30 as part    -- 30 days a pause at most
            from (select d::date as day, d::date - (row_number() over (order by d))::int as run
                    from generate_series(x.from_day, v_until, interval '1 day') d
                   where not exists (select 1 from public.pauses p where p.space_id = p_space and p.user_id = p_user
                                       and p.cancelled_at is null and d::date between p.start_day and p.end_day)) g) h
   group by run, part;
  insert into public.day_results (space_id, user_id, day, status, tasks_total, tasks_done, pct, must_missed, blocked)
  select p_space, p_user, d::date,
         case when exists (select 1 from public.free_days f where f.space_id = p_space and f.day = d::date) then 'free' else 'paused' end::public.day_status,
         0, 0, 0, false, false
    from generate_series(x.from_day, v_until - 1, interval '1 day') d
  on conflict (space_id, user_id, day) do nothing;
  perform private.refresh_streak(p_space, p_user);

  -- What they owed stays; a deadline that hadn't passed keeps the time it had left.
  update public.miss_items set due_at = due_at + v_shift
   where space_id = p_space and owner_id = p_user and status in ('open', 'submitted') and due_at > x.deactivated_at;

  if p_family is not null then
    insert into public.buddy_family_members (space_id, family_id, user_id, joined_on) values (p_space, p_family, p_user, v_until + 1);
    perform private.family_audit(p_space, 'family.add_member', p_family, jsonb_build_object('user_id', p_user, 'reactivated', true));
  end if;

  update public.member_deactivations set reactivated_by = v_admin, reactivated_at = v_now, until_day = v_until where id = x.id;
  perform private.queue_notification(p_space, p_user, 'system', 'Welcome back',
    'Your membership is active again. Your days count from tomorrow.', '/today', 'reactivated:' || x.id);
  insert into public.audit_log (space_id, actor_id, action, target_table, target_id, details)
  values (p_space, v_admin, 'membership.reactivated', 'memberships', p_user,
          jsonb_build_object('from_day', x.from_day, 'until_day', v_until, 'days', v_days, 'family', p_family));
end;
$$;

-- What someone deactivated sees when they open the app: only the group's name.
create function public.my_deactivated_spaces()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', s.id, 'slug', s.slug, 'name', s.name) order by m.created_at), '[]'::jsonb)
    from public.memberships m join public.spaces s on s.id = m.space_id
   where m.user_id = private.current_user_id() and m.status = 'deactivated'
$$;

revoke all on function public.deactivate_member(uuid, uuid, text), public.reactivate_member(uuid, uuid, uuid), public.my_deactivated_spaces()
  from public, anon;
grant execute on function public.deactivate_member(uuid, uuid, text), public.reactivate_member(uuid, uuid, uuid), public.my_deactivated_spaces()
  to authenticated;

-- Four existing functions learn about it (joining again is already refused in private.join_membership, for an invite
-- link and for Join WMT alike). Each is patched where it stands; if the text has changed, this stops.
-- Every migration of one update runs in the same session, so a helper another left behind would clash (CI, 23 Dec).
drop function if exists pg_temp.patch(regprocedure, text, text);
drop function if exists pg_temp.patch(regprocedure, text, text, integer);
create function pg_temp.patch(p_fn regprocedure, p_old text, p_new text) returns void language plpgsql as $$
declare def text := pg_get_functiondef(p_fn);
begin
  if (length(def) - length(replace(def, p_old, ''))) / length(p_old) <> 1 then
    raise exception 'DEACTIVATE: % has changed; update this migration', p_fn;
  end if;
  execute replace(def, p_old, p_new);
end $$;

-- 1. Never charged: whatever the subscription says, a renewal is claimed only for an active membership.
select pg_temp.patch('public.claim_renewals(integer)',
  'where s.status in (''active'', ''past_due'') and not s.cancel_at_period_end',
  'where s.status in (''active'', ''past_due'') and not s.cancel_at_period_end
       -- DEACTIVATE: never while they are away.
       and not exists (select 1 from public.memberships ms where ms.space_id = s.space_id and ms.user_id = s.user_id and ms.status = ''deactivated'')');
-- 2. No reminders or messages.
select pg_temp.patch('private.queue_notification(uuid, uuid, text, text, text, text, text, boolean, text)',
  '-- NOTIF: a topic she turned off sends nothing.',
  '-- DEACTIVATE: nothing goes to someone who is away.
  if exists (select 1 from public.memberships ms where ms.space_id = p_space and ms.user_id = p_user and ms.status = ''deactivated'') then
    return;
  end if;
  -- NOTIF: a topic she turned off sends nothing.');
-- 3. Nothing new owed: a buddy's late-closing day asks no note of someone who is away.
select pg_temp.patch('private.sync_miss_items(uuid, uuid, date, boolean, uuid)',
  'if coalesce(s.miss_buddy_note, true) and p_buddy is not null',
  'if coalesce(s.miss_buddy_note, true) and p_buddy is not null
     and not exists (select 1 from public.memberships ms where ms.space_id = p_space and ms.user_id = p_buddy and ms.status = ''deactivated'')');
-- 4. Download my data.
select pg_temp.patch('public.export_my_data()',
  '(''pause_requests'',        ''user_id = $1''),',
  '(''pause_requests'',        ''user_id = $1''),
      (''member_deactivations'',  ''user_id = $1''),');
drop function pg_temp.patch(regprocedure, text, text);
