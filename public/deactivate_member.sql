-- public.deactivate_member(p_space uuid, p_user uuid, p_reason text)
-- Can run it: authenticated, service_role
-- Migrations that create or patch it:
--   20270222166000_deactivate_member.sql
--   20270222800000_owner_only.sql

CREATE OR REPLACE FUNCTION public.deactivate_member(p_space uuid, p_user uuid, p_reason text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
  perform private.require_owner(p_space); /* OWNER-ONLY */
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
$function$;
