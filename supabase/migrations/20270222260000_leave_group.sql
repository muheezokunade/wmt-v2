-- SPACES-EXIT, part 1: a member can leave a group (a Space) they're in, as long as they're still in another.
--
-- Muheez, 22 Dec: no charge for leaving, and nothing is deleted. So:
--   * paid time left: they stay until it runs out, nothing more is charged, and then they're out;
--   * nothing paid ahead (free, in the trial, or the paid time is over): they're out at once.
-- Everything they did there is kept, and an invite brings them back to it.
--
-- Not from here:
--   * the owner, who runs it;
--   * their only open group, or the last one they aren't already leaving: they'd end up in none;
--   * a paid or trial membership of WMT itself. Membership › Cancel ends that one, which is free too (NO-EXIT-CHARGE)
--     and says when their access ends. One way out of WMT, not two.
--
-- Whoever leaves this way is taken out of their family and buddy pair there, and that family is told. Cancelling a
-- membership (Membership › Cancel) works exactly as before.

alter table public.membership_exits add column left_group boolean not null default false;
comment on column public.membership_exits.left_group is 'SPACES-EXIT: they left the group, so their family there is told when their access ends.';

-- What leaving would do now, for the confirm screen and for leave_space itself. why is set when they can't.
create function private.leaving(p_space uuid, p_user uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_now timestamptz := private.rules_now();
  v_role public.space_role;
  sp public.spaces;
  s public.subscriptions;
  v_until timestamptz;
  v_trial boolean;
begin
  select m.role into v_role from public.memberships m where m.space_id = p_space and m.user_id = p_user and m.status = 'active';
  select * into sp from public.spaces where id = p_space;
  if v_role is null or sp.status <> 'active' then raise exception 'not_allowed' using errcode = '42501'; end if;

  -- They cancelled, or left, already: that date stands.
  select x.access_until, x.in_trial into v_until, v_trial from public.membership_exits x
   where x.space_id = p_space and x.user_id = p_user and x.ended_at is null
   order by x.cancelled_at desc limit 1;
  if v_until is not null then return jsonb_build_object('why', 'already', 'until', v_until, 'trial', v_trial); end if;

  if v_role = 'owner' then return jsonb_build_object('why', 'owner', 'until', null); end if;
  if not exists (select 1 from public.memberships m join public.spaces o on o.id = m.space_id and o.status = 'active'
                  where m.user_id = p_user and m.status = 'active' and m.space_id <> p_space) then
    return jsonb_build_object('why', 'only_group', 'until', null);
  end if;
  -- A group they're on their way out of won't be there to stay in.
  if not exists (select 1 from public.memberships m join public.spaces o on o.id = m.space_id and o.status = 'active'
                  where m.user_id = p_user and m.status = 'active' and m.space_id <> p_space
                    and not exists (select 1 from public.membership_exits x where x.space_id = m.space_id and x.user_id = p_user and x.ended_at is null)) then
    return jsonb_build_object('why', 'leaving_other', 'until', null);
  end if;
  select * into s from public.subscriptions
   where space_id = p_space and user_id = p_user and status not in ('cancelled', 'ended') order by created_at desc limit 1;
  if s.id is not null and sp.slug = 'wmt' then return jsonb_build_object('why', 'cancel_first', 'until', null); end if;
  -- The same rule as cancelling (F18-11): no payment can land on a membership they've just left.
  if exists (select 1 from public.payments x
              where x.space_id = p_space and x.user_id = p_user and x.kind = 'membership' and x.status = 'pending'
                and x.created_at > v_now - case when x.reference like 'wmt\_r%' then interval '1 day' else interval '1 hour' end) then
    return jsonb_build_object('why', 'payment_in_progress', 'until', null);
  end if;
  return jsonb_build_object('why', null, 'until', case when s.current_period_end > v_now then s.current_period_end end);
end;
$$;

-- They're out: the membership, their family and buddy pair, and their Qur'an circles. Their record stays.
create function private.left_group(p_space uuid, p_user uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_family uuid;
  v_tomorrow date := private.member_today(p_user) + 1;
  v_member uuid;
begin
  update public.memberships set status = 'left' where space_id = p_space and user_id = p_user and status = 'active' returning id into v_member;
  if v_member is null then return; end if;
  update public.quran_circle_members set status = 'left', goal_week = null where space_id = p_space and user_id = p_user and status in ('active', 'pending');
  -- As when an admin takes someone out of a family: from tomorrow, theirs.
  update public.buddy_family_members set left_on = v_tomorrow where space_id = p_space and user_id = p_user and left_on is null returning family_id into v_family;
  update public.buddy_pairs set ended_on = v_tomorrow where space_id = p_space and ended_on is null and p_user in (member_a, member_b);
  if v_family is null then return; end if;
  perform private.queue_notification(p_space, f.user_id, 'system',
      left(coalesce(nullif(btrim(p.first_name), ''), 'Someone') || ' has left your family', 80),
      left('They’ve left ' || s.name || '.', 200), '/community', 'left-group:' || v_member || ':' || v_tomorrow)
     from public.buddy_family_members f
     join public.memberships m on m.space_id = f.space_id and m.user_id = f.user_id and m.status = 'active'
     join public.profiles p on p.id = p_user
     join public.spaces s on s.id = p_space
    where f.family_id = v_family and f.left_on is null;
end;
$$;

create function public.leaving_space(p_space uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$ select private.leaving(p_space, private.current_user_id()) $$;

-- p_until: the date the confirm screen showed (null: at once). If it has changed since, nothing happens and it's shown again.
create function public.leave_space(p_space uuid, p_until timestamptz)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := private.current_user_id();
  v_now timestamptz := private.rules_now();
  l jsonb;
  v_until timestamptz;
  v_sub uuid;
begin
  if v_user is null then raise exception 'not_signed_in' using errcode = '42501'; end if;
  -- One leave at a time for a person: two at once, from their last two groups, would leave them with none.
  perform pg_advisory_xact_lock(hashtext('leave_space'), hashtext(v_user::text));
  perform pg_advisory_xact_lock(hashtext('cancel_membership'), hashtext(v_user::text || p_space::text));
  perform 1 from public.subscriptions where space_id = p_space and user_id = v_user and status not in ('cancelled', 'ended') for update;
  l := private.leaving(p_space, v_user);
  if l ->> 'why' is not null then raise exception '%', l ->> 'why' using errcode = 'P0001'; end if;
  v_until := (l ->> 'until')::timestamptz;
  if v_until is distinct from p_until then raise exception 'date_changed' using errcode = 'P0001'; end if;

  if v_until is null then
    update public.subscriptions set status = 'ended', ended_at = v_now, cancelled_at = coalesce(cancelled_at, v_now), cancel_at_period_end = true, next_charge_at = null
     where space_id = p_space and user_id = v_user and status not in ('cancelled', 'ended');
    perform private.left_group(p_space, v_user);
  else
    update public.subscriptions set status = 'cancelled', cancel_at_period_end = true, cancelled_at = v_now, next_charge_at = null
     where space_id = p_space and user_id = v_user and status not in ('cancelled', 'ended') returning id into v_sub;
    insert into public.membership_exits (space_id, user_id, subscription_id, cancelled_at, access_until, in_trial, days_remaining, amount_kobo, voice_notes, left_group)
    values (p_space, v_user, v_sub, v_now, v_until, false,
            greatest(0, (v_until at time zone private.member_time_zone(p_space, v_user))::date - private.member_date(p_space, v_user)), 0, 0, true);
  end if;
  insert into public.audit_log (space_id, actor_id, action, target_table, target_id, details)
  values (p_space, v_user, 'membership.leave', 'spaces', p_space, jsonb_build_object('until', v_until));
  return l;
end;
$$;

-- As before, and whoever left the group is taken out of their family there too, whatever their role.
create or replace function private.end_cancelled_memberships()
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
    select x.id, x.space_id, x.user_id, x.subscription_id, x.left_group
      from public.membership_exits x
      join public.subscriptions s on s.id = x.subscription_id and s.status = 'cancelled'
     where x.ended_at is null and x.access_until <= private.rules_now()
     for update of x
  loop
    update public.subscriptions set status = 'ended' where id = e.subscription_id;
    if e.left_group then
      perform private.left_group(e.space_id, e.user_id);
    else
      update public.memberships set status = 'left', updated_at = now()
       where space_id = e.space_id and user_id = e.user_id and status = 'active' and role = 'member';
    end if;
    update public.membership_exits set ended_at = private.rules_now() where id = e.id;
    insert into public.audit_log (space_id, actor_id, action, target_table, target_id, details)
    values (e.space_id, null, 'subscription.ended', 'subscriptions', e.subscription_id, jsonb_build_object('exit_id', e.id));
    v_count := v_count + 1;
  end loop;
  return v_count;
end;
$$;

revoke execute on function private.leaving(uuid, uuid), private.left_group(uuid, uuid), private.end_cancelled_memberships() from public, anon, authenticated;
revoke execute on function public.leaving_space(uuid), public.leave_space(uuid, timestamptz) from public, anon;
grant execute on function public.leaving_space(uuid), public.leave_space(uuid, timestamptz) to authenticated;
