-- D-20 Extensions (Dec-52, Muheez 5 Dec): a member asks for more time on an open ₦5,000 donation or a
-- membership renewal, with a reason, before the deadline. Voice notes can't be extended. The request
-- goes to the Space owner (push); only the owner decides, other admins can see it.
--   * Approve: the owner picks any new date and may add a note. A donation's deadline moves to that
--     date (same time of day, member's own zone), so it isn't a miss and ticking isn't blocked
--     meanwhile. A renewal's charge, or renew link, moves to that date; if that charge then fails,
--     the usual 5-day grace runs from it (PAY-04).
--   * Decline, or no answer by the deadline: the original deadline stands. The member is told either way.
--   * No monthly limit; one open request per item at a time. Every request and decision is audited.
-- "Deadline": a donation's due_at; a renewal in grace, the end of its grace; an upcoming renewal (due
-- within 7 days), its charge date.

create table public.extension_requests (
  id              uuid primary key default gen_random_uuid(),
  space_id        uuid not null references public.spaces (id) on delete cascade,
  user_id         uuid not null references public.profiles (id) on delete cascade,
  kind            text not null check (kind in ('donation', 'renewal')),
  miss_item_id    uuid references public.miss_items (id) on delete cascade,
  subscription_id uuid references public.subscriptions (id) on delete cascade,
  reason          text not null check (char_length(btrim(reason)) between 3 and 500),
  deadline        timestamptz not null,                 -- the deadline when they asked
  status          text not null default 'pending' check (status in ('pending', 'approved', 'declined', 'expired')),
  new_due_at      timestamptz,
  note            text check (char_length(note) <= 500),
  decided_by      uuid references public.profiles (id) on delete set null,
  decided_at      timestamptz,
  created_at      timestamptz not null default now(),
  constraint extension_requests_target check ((kind = 'donation') = (miss_item_id is not null)
                                              and (kind = 'renewal') = (subscription_id is not null)),
  constraint extension_requests_new_due check ((status = 'approved') = (new_due_at is not null))
);
create unique index extension_requests_one_open on public.extension_requests (coalesce(miss_item_id, subscription_id))
  where status = 'pending';
create index extension_requests_space_idx on public.extension_requests (space_id, status, created_at desc);
create index extension_requests_user_idx on public.extension_requests (user_id, created_at desc);

alter table public.extension_requests enable row level security;
revoke all on public.extension_requests from public, anon, authenticated;
grant select on public.extension_requests to authenticated;
-- The member sees their own; the owner and admins see the Space's (only the owner can decide).
create policy extension_requests_select on public.extension_requests for select to authenticated
  using (user_id = (select private.current_user_id()) or private.has_role(space_id, '{owner,admin}'));

create function private.extension_label(p_kind text) returns text language sql immutable set search_path = '' as $$
  select case p_kind when 'donation' then 'missed-day donation' else 'membership renewal' end
$$;

create function private.extension_day(p_at timestamptz, p_user uuid) returns text language sql stable set search_path = '' as $$
  select to_char(p_at at time zone coalesce((select time_zone from public.profiles where id = p_user), 'Africa/Lagos'), 'Dy FMDD Mon')
$$;

create function public.request_extension(p_kind text, p_id uuid, p_reason text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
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
$$;

create function public.decide_extension(p_request uuid, p_approve boolean, p_new_date date default null, p_note text default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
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

    if r.kind = 'donation' then
      update public.miss_items set due_at = v_new
       where id = r.miss_item_id and status = 'open' and submitted_at is null and bailed_at is null;
      if not found then raise exception 'not_open' using errcode = '22023'; end if;
    else
      select * into sub from public.subscriptions where id = r.subscription_id for update;
      if sub.status = 'past_due' then
        -- Back to a renewal due on the new date: no grace running, the retry count starts again.
        update public.subscriptions set status = 'active', failed_attempts = 0, grace_ends_at = null,
               next_charge_at = v_new, updated_at = now()
         where id = sub.id;
      elsif sub.status = 'active' and not sub.cancel_at_period_end then
        update public.subscriptions set next_charge_at = v_new, updated_at = now() where id = sub.id;
      else
        raise exception 'not_open' using errcode = '22023';
      end if;
    end if;

    update public.extension_requests set status = 'approved', new_due_at = v_new, note = v_note,
           decided_by = v_user, decided_at = v_now
     where id = r.id;
    perform private.queue_notification(r.space_id, r.user_id, 'system', 'You have more time',
      left('Your ' || private.extension_label(r.kind) || ' is now due ' || private.extension_day(v_new, r.user_id) || '.'
           || coalesce(' ' || v_note, ''), 200),
      case r.kind when 'donation' then '/today/item/' || r.miss_item_id else '/you/membership' end, 'extension-decided:' || r.id, true);
  else
    update public.extension_requests set status = 'declined', note = v_note, decided_by = v_user, decided_at = v_now
     where id = r.id;
    perform private.queue_notification(r.space_id, r.user_id, 'system', 'Your request for more time was declined',
      left('Your ' || private.extension_label(r.kind) || ' is still due ' || private.extension_day(r.deadline, r.user_id) || '.'
           || coalesce(' ' || v_note, ''), 200),
      case r.kind when 'donation' then '/today/item/' || r.miss_item_id else '/you/membership' end, 'extension-decided:' || r.id, true);
  end if;

  insert into public.audit_log (space_id, actor_id, action, target_table, target_id, details)
  values (r.space_id, v_user, case when p_approve then 'extension.approved' else 'extension.declined' end,
          'extension_requests', r.id,
          jsonb_build_object('kind', r.kind, 'deadline', r.deadline, 'new_due_at', v_new, 'note', v_note));
  return jsonb_build_object('status', case when p_approve then 'approved' else 'declined' end, 'new_due_at', v_new);
end;
$$;

-- No answer by the deadline: the original deadline stands, and the member is told.
create function private.expire_extension_requests()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  r record;
  n integer := 0;
begin
  for r in select * from public.extension_requests
            where status = 'pending' and deadline <= private.rules_now()
            for update skip locked loop
    update public.extension_requests set status = 'expired', decided_at = private.rules_now() where id = r.id;
    perform private.queue_notification(r.space_id, r.user_id, 'system', 'No answer on your request for more time',
      'Your ' || private.extension_label(r.kind) || ' was due ' || private.extension_day(r.deadline, r.user_id) || ', as before.',
      case r.kind when 'donation' then '/today/item/' || r.miss_item_id else '/you/membership' end, 'extension-decided:' || r.id, true);
    insert into public.audit_log (space_id, actor_id, action, target_table, target_id, details)
    values (r.space_id, null, 'extension.expired', 'extension_requests', r.id, jsonb_build_object('kind', r.kind, 'deadline', r.deadline));
    n := n + 1;
  end loop;
  return n;
end;
$$;

revoke execute on function public.request_extension(text, uuid, text), public.decide_extension(uuid, boolean, date, text)
  from public, anon;
grant execute on function public.request_extension(text, uuid, text), public.decide_extension(uuid, boolean, date, text)
  to authenticated;
revoke execute on function private.expire_extension_requests(), private.extension_label(text), private.extension_day(timestamptz, uuid)
  from public, anon, authenticated;

select cron.schedule('wmt-expire-extension-requests', '*/10 * * * *', 'select private.expire_extension_requests()');
