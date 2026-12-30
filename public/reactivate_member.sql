-- public.reactivate_member(p_space uuid, p_user uuid, p_family uuid)
-- Can run it: authenticated, service_role
-- Migrations that create or patch it:
--   20270222166000_deactivate_member.sql
--   20270222420000_goals_carry_on.sql
--   20270222800000_owner_only.sql
--   20270222920000_solo.sql
--   20270222940000_fee_deadline.sql
--   20270222996000_pause_keeps_fee_date.sql

CREATE OR REPLACE FUNCTION public.reactivate_member(p_space uuid, p_user uuid, p_family uuid DEFAULT NULL::uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_admin uuid := private.current_user_id();
  v_now timestamptz := private.rules_now();
  v_role public.space_role;
  x public.member_deactivations;
  v_until date;
  v_days integer;
  v_shift interval;
begin
  perform private.require_owner(p_space); /* OWNER-ONLY */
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
     set grace_ends_at = grace_ends_at + v_shift, next_charge_at = next_charge_at + v_shift, unpaid_since = unpaid_since + v_shift
   where id = x.subscription_id and status = 'past_due';

  update public.memberships set status = 'active' where space_id = p_space and user_id = p_user;

  -- Leave they had booked in those days is given back; a pause they already had keeps its own days (and its fee).
  update public.leave_days set status = 'cancelled', cancelled_at = v_now
   where space_id = p_space and user_id = p_user and status = 'booked' and day between x.from_day and v_until;
  -- PAUSE-FEE: a pause doesn't move the fee date any more, but every day away still does.
  perform private.away_days_keep_fee(p_space, p_user, x.from_day, v_until, x.id);
  perform set_config('wmt.days_away', 'on', true);
  insert into public.pauses (space_id, user_id, start_day, end_day)
  select p_space, p_user, min(day), max(day)
    from (select day, run, (row_number() over (partition by run order by day) - 1) / 30 as part    -- 30 days a pause at most
            from (select d::date as day, d::date - (row_number() over (order by d))::int as run
                    from generate_series(x.from_day, v_until, interval '1 day') d
                   where not exists (select 1 from public.pauses p where p.space_id = p_space and p.user_id = p_user
                                       and p.cancelled_at is null and d::date between p.start_day and p.end_day)) g) h
   group by run, part;
  perform set_config('wmt.days_away', '', true);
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
    update public.memberships set solo_since = null where space_id = p_space and user_id = p_user and solo_since is not null; -- SOLO
    perform private.family_audit(p_space, 'family.add_member', p_family, jsonb_build_object('user_id', p_user, 'reactivated', true));
  end if;

  perform private.goals_come_back(p_space, p_user, v_until + 1);   -- GOALS-CARRY
  update public.member_deactivations set reactivated_by = v_admin, reactivated_at = v_now, until_day = v_until where id = x.id;
  perform private.queue_notification(p_space, p_user, 'system', 'Welcome back',
    'Your membership is active again. Your days count from tomorrow.', '/today', 'reactivated:' || x.id);
  insert into public.audit_log (space_id, actor_id, action, target_table, target_id, details)
  values (p_space, v_admin, 'membership.reactivated', 'memberships', p_user,
          jsonb_build_object('from_day', x.from_day, 'until_day', v_until, 'days', v_days, 'family', p_family));
end;
$function$;
