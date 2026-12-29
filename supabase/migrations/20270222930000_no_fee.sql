-- Renumbered (Reviewer, #830 25 Dec 15:41): first written as 20270222870000; it applies after Saturday's 890000 and 891000, so its number is 930000.
-- NO-FEE (Muheez, 25 Dec; Reviewer, #830 07:00 and 07:43): a few members never pay a membership fee, and get no admin right
-- for it. Until now only owners and admins were free (092000_fee_exempt_roles), decided by role in each place.
--
--   1. private.fee_free: who the owner has made free, since when, and why. Private, so no read of members reaches the reason.
--   2. private.pays_no_fee(space, user): owner or admin, or in fee_free. Every place that decided "free" by role for the fee
--      asks it now: the checkout, the free days, the trial on a first tick, renewals. Roles and rights don't change.
--   3. A subscription can't start or come back for someone who pays no fee, whatever path tries (the move of 27 December
--      included): a trigger keeps them out, and keeps an ended one ended.
--   4. set_fee_free: the owner's alone (after the second step), audited without the reason. On: the membership ends without a
--      charge, open fee invoices are voided, a request for more time to pay closes, a fee block lifts. No refund by itself.
--      Off: the fee starts that day, due that day, with the usual 5 days to pay; nothing owed for the free time.
--   5. Leaving the group (left or removed) ends it: coming back later means the fee as for anyone.
--   6. my_fee_status for the member's own pages; fee_free_detail for the owner's sheet; admin_members says fee_free.

-- Run while people use the app (busy-tables.md; Reviewer, #830 26 Dec 08:45): this update puts a trigger on subscriptions and one
-- on memberships, and each takes its table. Both are taken together, first, and never waited for long while holding one.
do $$
declare
  v_before text := current_setting('lock_timeout');
  v_until timestamptz := clock_timestamp() + interval '60 seconds';  -- then it stops, nothing done, and the release tries again later
begin
  loop
    begin
      perform set_config('lock_timeout', '2s', true);     -- nothing is held yet; but everyone who asks after this waits behind it
      lock table public.memberships in access exclusive mode;
      lock table public.subscriptions in access exclusive mode nowait;  -- at once, or let go: someone may hold it and be waiting for us
      exit;
    exception when lock_not_available then             -- lets go of them all; those waiting go first
      if clock_timestamp() > v_until then raise exception 'NO-FEE: memberships and subscriptions stayed in use too long; run this update again'; end if;
      perform pg_sleep(0.1);
    end;
  end loop;
  perform set_config('lock_timeout', v_before, true);
end $$;

create table if not exists private.fee_free (  -- if not exists: the undo (docs/runbooks/undo-monday.sql) keeps this table and its rows
  space_id uuid not null references public.spaces (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  since timestamptz not null,
  reason text not null check (length(btrim(reason)) between 3 and 200),
  set_by uuid references public.profiles (id) on delete set null,
  primary key (space_id, user_id)
);
revoke all on table private.fee_free from public, anon, authenticated;

create function private.pays_no_fee(p_space uuid, p_user uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from public.memberships m
                  where m.space_id = p_space and m.user_id = p_user and m.status = 'active' and m.role in ('owner', 'admin'))
      or exists (select 1 from private.fee_free f where f.space_id = p_space and f.user_id = p_user)
$$;
revoke all on function private.pays_no_fee(uuid, uuid) from public, anon, authenticated;

-- 3. Nothing starts a fee for someone who pays none. A new subscription is left out (the trial on a first tick, the move's paid
-- months, any later path); an ended or cancelled one isn't brought back (a payment that lands after No fee is still recorded
-- on payments, and the owner refunds it).
create function private.no_fee_keeps_out()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not exists (select 1 from private.fee_free f where f.space_id = new.space_id and f.user_id = new.user_id) then return new; end if;
  if tg_op = 'INSERT' then
    if new.status in ('cancelled', 'ended') then return new; end if;
    insert into public.audit_log (space_id, actor_id, action, target_table, target_id, details)
    values (new.space_id, null, 'subscription.not_started_no_fee', 'profiles', new.user_id, jsonb_build_object('status', new.status));
    return null;
  end if;
  if old.status in ('cancelled', 'ended') and new.status not in ('cancelled', 'ended') then
    new.status := old.status;
    new.next_charge_at := null;
  end if;
  return new;
end;
$$;
revoke all on function private.no_fee_keeps_out() from public, anon, authenticated;
create trigger subscriptions_no_fee before insert or update on public.subscriptions
  for each row execute function private.no_fee_keeps_out();

-- 4. The ending, as making someone an admin does it (end_fee_for_staff), plus what a member may have open.
create function private.end_membership_fee(p_space uuid, p_user uuid, p_actor uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  s record;
begin
  for s in
    update public.subscriptions set status = 'ended', cancel_at_period_end = true, next_charge_at = null,
           cancelled_at = coalesce(cancelled_at, private.rules_now())
     where space_id = p_space and user_id = p_user and status not in ('cancelled', 'ended')
    returning id
  loop
    insert into public.audit_log (space_id, actor_id, action, target_table, target_id, details)
    values (p_space, p_actor, 'subscription.ended_exempt', 'subscriptions', s.id, jsonb_build_object('no_fee', true));
  end loop;
  update public.invoices set status = 'void'
   where space_id = p_space and user_id = p_user and kind = 'membership' and status = 'open';
  update public.extension_requests set status = 'closed'
   where space_id = p_space and user_id = p_user and status = 'pending' and subscription_id is not null;
end;
$$;
revoke all on function private.end_membership_fee(uuid, uuid, uuid) from public, anon, authenticated;

create function public.set_fee_free(p_space uuid, p_user uuid, p_on boolean, p_reason text default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := private.current_user_id();
  v_role public.space_role;
  v_plan public.member_plans;
  v_today date;
begin
  -- The owner's alone, after the second step (has_role asks for it), like 800000's other owner-only rights.
  if not private.has_role(p_space, '{owner}') then raise exception 'owner_required' using errcode = '42501'; end if;
  -- One at a time with a checkout or a renewal for this member: A-05's lock first, as the checkout takes it, then the rows.
  perform pg_advisory_xact_lock(hashtextextended('a05_checkout:' || p_space::text || ':' || p_user::text, 0));
  select role into v_role from public.memberships where space_id = p_space and user_id = p_user and status = 'active' for update;
  if not found then raise exception 'not_a_member' using errcode = 'P0001'; end if;
  if v_role in ('owner', 'admin') then raise exception 'staff' using errcode = 'P0001'; end if;
  perform 1 from public.subscriptions where space_id = p_space and user_id = p_user for update;
  -- Never under a payment on its way: a card renewal (a day to confirm) or one she started herself (an hour).
  if exists (select 1 from public.payments x
              where x.space_id = p_space and x.user_id = p_user and x.kind = 'membership' and x.status = 'pending'
                and x.reference like 'wmt\_r%' and x.created_at > private.rules_now() - interval '1 day') then
    raise exception 'renewal_pending' using errcode = 'P0001';
  end if;
  if exists (select 1 from public.payments x
              where x.space_id = p_space and x.user_id = p_user and x.kind = 'membership' and x.status = 'pending'
                and x.reference not like 'wmt\_r%' and x.created_at > private.rules_now() - interval '1 hour') then
    raise exception 'payment_pending' using errcode = 'P0001';
  end if;

  if p_on then
    if exists (select 1 from private.fee_free where space_id = p_space and user_id = p_user) then return; end if;
    if length(btrim(coalesce(p_reason, ''))) < 3 then raise exception 'reason_needed' using errcode = '22023'; end if;
    insert into private.fee_free (space_id, user_id, since, reason, set_by)
    values (p_space, p_user, private.rules_now(), left(btrim(p_reason), 200), v_actor);
    perform private.end_membership_fee(p_space, p_user, v_actor);
    insert into public.audit_log (space_id, actor_id, action, target_table, target_id, details)
    values (p_space, v_actor, 'membership.no_fee_set', 'memberships', p_user, '{}'::jsonb);
  else
    if not exists (select 1 from private.fee_free where space_id = p_space and user_id = p_user) then return; end if;
    delete from private.fee_free where space_id = p_space and user_id = p_user;
    -- The fee starts today: due today, the usual 5 days to pay, nothing owed for the free time and no new trial.
    select * into v_plan from public.member_plans where space_id = p_space and active order by created_at limit 1;
    if v_plan.id is not null and v_plan.amount_kobo > 0 then
      v_today := private.member_date(p_space, p_user);
      insert into public.subscriptions (space_id, user_id, plan_id, status, current_period_end, grace_ends_at)
      values (p_space, p_user, v_plan.id, 'past_due', private.rules_now(), private.lock_at(p_space, p_user, v_today + 5));
      perform private.queue_notification_by_day(p_space, p_user, 'system', 'Your membership is due',
        'Pay ' || private.money_text(v_plan.amount_kobo, v_plan.currency) || ' from Membership within 5 days to keep ticking.',
        '/you/membership', 'no-fee-ended:' || p_user || ':' || v_today, true);
    end if;
    insert into public.audit_log (space_id, actor_id, action, target_table, target_id, details)
    values (p_space, v_actor, 'membership.no_fee_ended', 'memberships', p_user, '{}'::jsonb);
  end if;
end;
$$;
revoke all on function public.set_fee_free(uuid, uuid, boolean, text) from public, anon;
grant execute on function public.set_fee_free(uuid, uuid, boolean, text) to authenticated;

-- 6. What the owner reads on the sheet before changing it.
create function public.fee_free_detail(p_space uuid, p_user uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  f private.fee_free;
  v_sub public.subscriptions;
  v_plan public.member_plans;
  v_today date;
  v_zone text := coalesce((select p.time_zone from public.profiles p where p.id = p_user), 'Africa/Lagos');
begin
  if not private.has_role(p_space, '{owner}') then raise exception 'owner_required' using errcode = '42501'; end if;
  if not exists (select 1 from public.memberships where space_id = p_space and user_id = p_user and status = 'active') then
    raise exception 'not_a_member' using errcode = 'P0001';
  end if;
  select * into f from private.fee_free where space_id = p_space and user_id = p_user;
  select * into v_sub from public.subscriptions
   where space_id = p_space and user_id = p_user and status not in ('cancelled', 'ended') order by created_at desc limit 1;
  select * into v_plan from public.member_plans where space_id = p_space and active order by created_at limit 1;
  v_today := private.member_date(p_space, p_user);
  return jsonb_build_object(
    'on', f.user_id is not null,
    'since', (f.since at time zone v_zone)::date,
    'reason', f.reason,
    -- Paid time still to run, which turning it on doesn't refund: the last paid day, as Membership says it.
    'paid_until', case when v_sub.status = 'active' and v_sub.current_period_end > private.rules_now()
                       then ((v_sub.current_period_end at time zone v_zone) - interval '1 day')::date end,
    'open_request', exists (select 1 from public.extension_requests r where r.space_id = p_space and r.user_id = p_user
                              and r.status = 'pending' and r.subscription_id is not null),
    -- Only a block stops ticking: in the 5 days' grace (past_due) she can still tick.
    'fee_block', coalesce(v_sub.status = 'blocked', false),
    'starts_on', v_today,
    'amount_kobo', case when v_plan.amount_kobo > 0 then v_plan.amount_kobo end,
    'grace_until', v_today + 5);
end;
$$;
revoke all on function public.fee_free_detail(uuid, uuid) from public, anon;
grant execute on function public.fee_free_detail(uuid, uuid) to authenticated;

-- 6. The member's own pages: whether she pays, and why not.
create function public.my_fee_status(p_space uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'exempt', private.pays_no_fee(p_space, private.current_user_id()),
    'why', case when exists (select 1 from public.memberships m where m.space_id = p_space and m.user_id = private.current_user_id()
                               and m.status = 'active' and m.role in ('owner', 'admin')) then 'staff'
                when exists (select 1 from private.fee_free f where f.space_id = p_space and f.user_id = private.current_user_id()) then 'no_fee'
           end)
$$;
revoke all on function public.my_fee_status(uuid) from public, anon;
grant execute on function public.my_fee_status(uuid) to authenticated;

-- 5. Left or removed: it ends with the membership (and is audited). On hold (deactivated) keeps it.
create function private.no_fee_ends_on_leaving()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if old.status = 'active' and new.status in ('left', 'removed')
     and exists (select 1 from private.fee_free f where f.space_id = new.space_id and f.user_id = new.user_id) then
    delete from private.fee_free where space_id = new.space_id and user_id = new.user_id;
    insert into public.audit_log (space_id, actor_id, action, target_table, target_id, details)
    values (new.space_id, null, 'membership.no_fee_ended', 'memberships', new.user_id, jsonb_build_object('left', new.status));
  end if;
  return new;
end;
$$;
revoke all on function private.no_fee_ends_on_leaving() from public, anon, authenticated;
create trigger memberships_no_fee_leaving after update of status on public.memberships
  for each row execute function private.no_fee_ends_on_leaving();

-- 2. The places that decided "free" by role ask pays_no_fee. Each stops this update if its text has changed.
do $$
declare
  def text;
  old text;
  edits text[][] := array[
    -- The checkout (begin_membership_payment's newest form).
    array['public.begin_membership_payment(uuid,uuid,text,uuid)',
          'if exists (select 1 from public.memberships where space_id = p_space and user_id = p_user and role in (''owner'', ''admin'')) then',
          'if private.pays_no_fee(p_space, p_user) then  -- NO-FEE (930000): owners, admins and members made free'],
    -- The free days line before a first check-in.
    array['private.newcomer_free_until(uuid,uuid)',
          '     or not exists (select 1 from public.memberships where space_id = p_space and user_id = p_user and status = ''active'' and role = ''member'') then',
          '     or not exists (select 1 from public.memberships where space_id = p_space and user_id = p_user and status = ''active'' and role = ''member'')
     or private.pays_no_fee(p_space, p_user) then  -- NO-FEE (930000)'],
    -- The trial on a first tick.
    array['private.start_trial()',
          '  -- Moved from the old app (MG-01): their membership comes with them, never a new trial.',
          '  -- NO-FEE (930000): a member made free never starts a trial (and so is never blocked when one would have ended).
  if private.pays_no_fee(new.space_id, new.owner_id) then return new; end if;
  -- Moved from the old app (MG-01): their membership comes with them, never a new trial.'],
    -- The checkout asks again once it holds A-05's lock: a checkout already waiting when the fee was taken off stops here.
    array['public.begin_membership_payment(uuid,uuid,text,uuid)',
          '  perform pg_advisory_xact_lock(hashtextextended(''a05_checkout:'' || p_space::text || '':'' || p_user::text, 0));',
          '  perform pg_advisory_xact_lock(hashtextextended(''a05_checkout:'' || p_space::text || '':'' || p_user::text, 0));
  -- NO-FEE (930000): asked again under the lock, in case the owner took the fee off while this one waited.
  if private.pays_no_fee(p_space, p_user) then raise exception ''exempt'' using errcode = ''P0001''; end if;'],
    -- A payment begun before the fee was taken off that's confirmed after it: kept as paid, flagged for a refund by hand,
    -- no membership started (as F18-11 does after a cancel).
    array['public.apply_payment_success(text,jsonb)',
          '    if v_sub.id is null and (v_cancelled.id is not null or private.leaving_for_good(p.user_id)',
          '    if v_sub.id is null and (v_cancelled.id is not null or private.leaving_for_good(p.user_id) or private.pays_no_fee(p.space_id, p.user_id)'],
    -- Renewals: never claimed for someone who pays no fee (their subscription has ended; this is the second lock).
    array['public.claim_renewals(integer)',
          '       -- PAYMENTS-CHECK: only someone who is in the group.',
          '       -- NO-FEE (930000): never for someone who pays no fee.
       and not private.pays_no_fee(s.space_id, s.user_id)
       -- PAYMENTS-CHECK: only someone who is in the group.'],
    -- Admins see "No fee" (not the reason, not who set it).
    array['public.admin_members(uuid,boolean)',  -- MEMBERS-FILTERS (897600) added p_numbers
          ' as pardon_reviewer,',
          ' as pardon_reviewer,
               exists (select 1 from private.fee_free ff where ff.space_id = p_space and ff.user_id = m.user_id) as fee_free,']
  ];
  i int;
begin
  for i in 1 .. array_length(edits, 1) loop
    def := pg_get_functiondef(edits[i][1]::regprocedure);
    old := edits[i][2];
    if (length(def) - length(replace(def, old, ''))) / length(old) <> 1 then
      raise exception 'NO-FEE: % has changed; update this migration', edits[i][1];
    end if;
    execute replace(def, old, edits[i][3]);
  end loop;
end $$;
