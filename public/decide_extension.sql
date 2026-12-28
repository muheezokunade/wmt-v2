-- public.decide_extension(p_request uuid, p_approve boolean, p_new_date date, p_note text)
-- Can run it: authenticated, service_role
-- Migrations that create or patch it:
--   20270220097000_extension_requests.sql
--   20270221453000_d20_request_follows_item.sql
--   20270222940000_fee_deadline.sql

CREATE OR REPLACE FUNCTION public.decide_extension(p_request uuid, p_approve boolean, p_new_date date DEFAULT NULL::date, p_note text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_user uuid := private.current_user_id();
  v_now timestamptz := private.rules_now();
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
  v_tz text;
  v_new timestamptz;
  r public.extension_requests;
  sub public.subscriptions;
begin
  if v_user is null then raise exception 'not_signed_in' using errcode = '42501'; end if;
  -- What it's about first, then the request: the order the member's own steps take them in, so an answer and a
  -- payment at the same moment wait for each other instead of one failing.
  select * into r from public.extension_requests where id = p_request;
  perform 1 from public.miss_items where id = r.miss_item_id for update;
  perform 1 from public.subscriptions where id = r.subscription_id for update;
  select * into r from public.extension_requests where id = p_request for update;
  if r.id is null then raise exception 'not_found' using errcode = 'P0002'; end if;
  if not private.has_role(r.space_id, '{owner}') then raise exception 'owner_only' using errcode = '42501'; end if;
  if r.status <> 'pending' then raise exception 'already_decided' using errcode = '22023'; end if;
  if r.deadline <= v_now then raise exception 'too_late' using errcode = '22023'; end if;
  if char_length(v_note) > 500 then raise exception 'note_too_long' using errcode = '22023'; end if;

  if p_approve then
    if p_new_date is null then raise exception 'date_required' using errcode = '22023'; end if;
    v_tz := coalesce((select time_zone from public.profiles where id = r.user_id), 'Africa/Lagos');
    -- The new date at the same time of day as the old deadline, in the member's own zone.
    v_new := (p_new_date + (r.deadline at time zone v_tz)::time) at time zone v_tz;
    if v_new <= r.deadline then raise exception 'date_too_early' using errcode = '22023'; end if;

    -- Before the deadline moves, so this request is answered and not closed by the triggers below.
    update public.extension_requests set status = 'approved', new_due_at = v_new, note = v_note,
           decided_by = v_user, decided_at = v_now
     where id = r.id;

    if r.kind = 'donation' then
      update public.miss_items set due_at = v_new
       where id = r.miss_item_id and status = 'open' and submitted_at is null and bailed_at is null;
      if not found then raise exception 'not_open' using errcode = '22023'; end if;
      -- The 6-hour reminder goes out once for each item. If it already has, set it aside, so the new deadline gets its own.
      update public.notifications set dedupe_key = dedupe_key || ':before:' || r.id
       where space_id = r.space_id and user_id = r.user_id and dedupe_key = 'item:' || r.miss_item_id || ':6h';
    else
      select * into sub from public.subscriptions where id = r.subscription_id for update;
      if sub.status = 'past_due' then
        -- Back to a renewal due on the new date: no grace running, the retry count starts again.
        update public.subscriptions set status = 'active', failed_attempts = 0, grace_ends_at = null, unpaid_since = null,
               next_charge_at = v_new, updated_at = now()
         where id = sub.id;
      elsif sub.status = 'active' and not sub.cancel_at_period_end then
        update public.subscriptions set next_charge_at = v_new, updated_at = now() where id = sub.id;
      else
        raise exception 'not_open' using errcode = '22023';
      end if;
    end if;

    perform private.queue_notification(r.space_id, r.user_id, 'system', 'You have more time',
      left('Your ' || private.extension_label(r.kind) || ' is now due ' || private.extension_day(v_new, r.user_id) || '.'
           || coalesce(' ' || v_note, ''), 200),
      case r.kind when 'donation' then '/today/item/' || r.miss_item_id else '/you/membership' end, 'extension-decided:' || r.id, true);
  else
    update public.extension_requests set status = 'declined', note = v_note, decided_by = v_user, decided_at = v_now
     where id = r.id;
    perform private.queue_notification(r.space_id, r.user_id, 'system', 'Your request for more time was declined',
      left(case when r.kind = 'renewal' then 'Your ' || private.extension_label(r.kind) || ' is still due: pay by '
                     || private.deadline_words(r.space_id, r.user_id, r.deadline) || '.'
                else 'Your ' || private.extension_label(r.kind) || ' is still due ' || private.extension_day(r.deadline, r.user_id) || '.' end
           || coalesce(' ' || v_note, ''), 200),
      case r.kind when 'donation' then '/today/item/' || r.miss_item_id else '/you/membership' end, 'extension-decided:' || r.id, true);
  end if;

  insert into public.audit_log (space_id, actor_id, action, target_table, target_id, details)
  values (r.space_id, v_user, case when p_approve then 'extension.approved' else 'extension.declined' end,
          'extension_requests', r.id,
          jsonb_build_object('kind', r.kind, 'deadline', r.deadline, 'new_due_at', v_new, 'note', v_note));
  return jsonb_build_object('status', case when p_approve then 'approved' else 'declined' end, 'new_due_at', v_new);
end;
$function$;
