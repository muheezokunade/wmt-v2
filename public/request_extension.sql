-- public.request_extension(p_kind text, p_id uuid, p_reason text)
-- Can run it: authenticated, service_role
-- Migrations that create or patch it:
--   20270220097000_extension_requests.sql

CREATE OR REPLACE FUNCTION public.request_extension(p_kind text, p_id uuid, p_reason text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_user uuid := private.current_user_id();
  v_now timestamptz := private.rules_now();
  v_space uuid;
  v_deadline timestamptz;
  v_id uuid;
  i public.miss_items;
  sub public.subscriptions;
  o record;
begin
  if v_user is null then raise exception 'not_signed_in' using errcode = '42501'; end if;
  if char_length(btrim(coalesce(p_reason, ''))) < 3 then raise exception 'reason_required' using errcode = '22023'; end if;
  if char_length(btrim(p_reason)) > 500 then raise exception 'reason_too_long' using errcode = '22023'; end if;

  if p_kind = 'donation' then
    select * into i from public.miss_items where id = p_id and owner_id = v_user for update;
    if i.id is null then raise exception 'not_found' using errcode = 'P0002'; end if;
    if i.kind <> 'donation' then raise exception 'not_extendable' using errcode = '22023'; end if;   -- voice notes
    if i.status <> 'open' or i.submitted_at is not null or i.bailed_at is not null then
      raise exception 'not_open' using errcode = '22023';
    end if;
    v_space := i.space_id;
    v_deadline := i.due_at;
  elsif p_kind = 'renewal' then
    select * into sub from public.subscriptions where id = p_id and user_id = v_user for update;
    if sub.id is null then raise exception 'not_found' using errcode = 'P0002'; end if;
    if sub.cancel_at_period_end or sub.status not in ('active', 'past_due') then raise exception 'not_open' using errcode = '22023'; end if;
    if sub.status = 'past_due' then
      v_deadline := sub.grace_ends_at;
    elsif sub.next_charge_at is not null and sub.next_charge_at <= v_now + interval '7 days' then
      v_deadline := sub.next_charge_at;
    else
      raise exception 'not_open' using errcode = '22023';
    end if;
    v_space := sub.space_id;
  else
    raise exception 'invalid_kind' using errcode = '22023';
  end if;

  if v_deadline is null or v_deadline <= v_now then raise exception 'too_late' using errcode = '22023'; end if;
  if exists (select 1 from public.extension_requests r where r.status = 'pending' and coalesce(r.miss_item_id, r.subscription_id) = p_id) then
    raise exception 'already_asked' using errcode = '23505';
  end if;

  insert into public.extension_requests (space_id, user_id, kind, miss_item_id, subscription_id, reason, deadline, created_at)
  values (v_space, v_user, p_kind, case when p_kind = 'donation' then p_id end, case when p_kind = 'renewal' then p_id end,
          btrim(p_reason), v_deadline, v_now)
  returning id into v_id;

  insert into public.audit_log (space_id, actor_id, action, target_table, target_id, details)
  values (v_space, v_user, 'extension.requested', 'extension_requests', v_id,
          jsonb_build_object('kind', p_kind, 'deadline', v_deadline));

  for o in select m.user_id from public.memberships m where m.space_id = v_space and m.role = 'owner' and m.status = 'active' loop
    perform private.queue_notification(v_space, o.user_id, 'system',
      left(coalesce((select first_name from public.profiles where id = v_user), 'A member') || ' asks for more time', 80),
      'On a ' || private.extension_label(p_kind) || ' due ' || private.extension_day(v_deadline, v_user) || '. Decide before then.',
      '/admin/extensions', 'extension:' || v_id, true);
  end loop;
  return v_id;
end;
$function$;
