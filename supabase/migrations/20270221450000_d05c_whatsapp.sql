-- D-05c "I sent it on WhatsApp" (Muheez, #27, 17 Dec): a reflection or buddy note can be sent in the WMT
-- WhatsApp group, as members do now, as well as recorded in the app.
--   * The member's tap is when it was sent: an admin sees "LATE" or "ON TIME" by that moment (DEC-22).
--   * The tap unlocks nothing. Until an admin confirms, the item counts as still owed: past its deadline
--     it blocks ticking, as if nothing had been sent. Recording in the app is unchanged.
--   * Confirm unlocks, and counts from the tap: a day that locked while it waited is judged again, so
--     the wait for an admin doesn't leave it marked as blocked. Ask again puts the item back to owed.
--   * Until then she can still record it in the app instead, or use her coins: a tap by mistake traps nobody.
--   * No file, so it never shows on Community > Voice notes. The app can't check its length; the admin
--     does, in WhatsApp. A donation still needs its proof.
--   * Space by Space: space_settings.miss_notes_whatsapp, on for WMT. Turning it off stops new taps;
--     what was sent before can still be confirmed.

alter table public.space_settings add column miss_notes_whatsapp boolean not null default false;
grant update (miss_notes_whatsapp) on public.space_settings to authenticated;
update public.space_settings s set miss_notes_whatsapp = true
  from public.spaces sp where sp.id = s.space_id and sp.slug = 'wmt';

alter table public.miss_items add column submitted_via text check (submitted_via in ('app', 'whatsapp'));
update public.miss_items set submitted_via = 'app' where submitted_at is not null;
alter table public.miss_items add constraint miss_items_whatsapp_notes
  check (submitted_via is distinct from 'whatsapp' or (kind <> 'donation' and file_id is null));

-- How it was sent goes with when: whatever puts an item back to owed clears both, and every other way of
-- handing one in is the app's.
create function private.miss_item_sent_via()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.submitted_via := case when new.submitted_at is null then null else coalesce(new.submitted_via, 'app') end;
  return new;
end;
$$;
create trigger miss_items_sent_via before insert or update on public.miss_items
  for each row execute function private.miss_item_sent_via();
revoke execute on function private.miss_item_sent_via() from public, anon, authenticated;

create function public.submit_miss_item_whatsapp(p_item uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := private.current_user_id();
  v_item public.miss_items;
begin
  select * into v_item from public.miss_items where id = p_item and owner_id = v_user for update;
  if v_item.id is null or not private.is_member(v_item.space_id) then raise exception 'not_allowed' using errcode = '42501'; end if;
  if v_item.status <> 'open' then raise exception 'not_open' using errcode = 'P0001'; end if;
  if v_item.kind = 'donation' then raise exception 'wrong_file' using errcode = 'P0001'; end if;
  if not coalesce((select miss_notes_whatsapp from public.space_settings where space_id = v_item.space_id), false) then
    raise exception 'whatsapp_off' using errcode = 'P0001';
  end if;
  update public.miss_items set status = 'submitted', submitted_via = 'whatsapp', file_id = null, submitted_at = private.rules_now(), note = null
   where id = p_item;
  insert into public.audit_log (space_id, actor_id, action, target_table, target_id, details)
  values (v_item.space_id, v_user, 'miss_item.sent_on_whatsapp', 'miss_items', p_item, jsonb_build_object('kind', v_item.kind, 'day', v_item.day));
end;
$$;
revoke execute on function public.submit_miss_item_whatsapp(uuid) from public, anon;
grant execute on function public.submit_miss_item_whatsapp(uuid) to authenticated;

-- As 20270221420000 left it, plus: she can record it in the app after all, which unlocks at once as any recording does.
CREATE OR REPLACE FUNCTION public.submit_miss_item(p_item uuid, p_file uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_user uuid := private.current_user_id();
  v_item public.miss_items;
  v_file public.files;
begin
  -- F18-03: lock the item, so a bail-out or review at the same moment waits and is then re-checked.
  select * into v_item from public.miss_items where id = p_item and owner_id = v_user for update;
  if v_item.id is null then raise exception 'not_allowed' using errcode = '42501'; end if;
  -- D-05c: a note she said she sent on WhatsApp can still be recorded here while nobody has checked it.
  if v_item.status <> 'open' and not (v_item.status = 'submitted' and v_item.submitted_via = 'whatsapp') then
    raise exception 'not_open' using errcode = 'P0001';
  end if;
  -- D-05: one file clears one item. The file is locked too, so two items can't take it at once.
  -- Sending the same file again for the same item (an admin asked again) is still allowed.
  select * into v_file from public.files where id = p_file and owner_id = v_user and space_id = v_item.space_id for update;
  -- A deleted note can't be handed in again: deleting it emptied file_id, so the check below can't see it was used.
  if v_file.id is null or v_file.removed_at is not null then raise exception 'wrong_file' using errcode = 'P0001'; end if;
  if v_file.kind <> (case v_item.kind when 'donation' then 'donation_proof' else v_item.kind::text end) then
    raise exception 'wrong_file' using errcode = 'P0001';
  end if;
  if v_item.min_seconds is not null and coalesce(v_file.duration_seconds, 0) < v_item.min_seconds then
    raise exception 'too_short' using errcode = 'P0001';
  end if;
  if exists (select 1 from public.miss_items i where i.file_id = p_file and i.id <> p_item) then
    raise exception 'file_already_used' using errcode = 'P0001';
  end if;
  update public.miss_items set status = 'submitted', submitted_via = 'app', file_id = p_file, submitted_at = now(), note = null where id = p_item;
end;
$function$;

-- As 20270221350000 left it, with one difference: a WhatsApp note counts from the tap only once it's confirmed.
create or replace function private.overdue_items(p_space uuid, p_user uuid, p_at timestamptz)
returns setof public.miss_items
language sql
stable
security definer
set search_path = ''
as $$
  select * from public.miss_items i
   where i.space_id = p_space and i.owner_id = p_user and i.status <> 'void'
     and i.due_at <= p_at
     and coalesce(least(case when i.submitted_via = 'whatsapp' and i.status <> 'confirmed' then null else i.submitted_at end,
                    i.bailed_at, i.confirmed_at), 'infinity') > p_at
     and not (i.member_id = i.owner_id and exists (
           select 1 from public.pardon_requests r
            where r.space_id = i.space_id and r.member_id = i.member_id and r.day = i.day
              and r.created_at <= p_at and coalesce(r.decided_at, 'infinity') > p_at))
  union all
  select (jsonb_populate_record(null::public.miss_items, jsonb_build_object(
           'id', s.id, 'space_id', s.space_id, 'owner_id', s.user_id, 'member_id', s.user_id,
           'day', (s.grace_ends_at at time zone 'UTC')::date, 'kind', 'donation', 'due_at', s.grace_ends_at,
           'status', 'open', 'note', 'membership fee'))).*
    from public.subscriptions s
   where s.space_id = p_space and s.user_id = p_user
     and s.status in ('past_due', 'blocked') and s.grace_ends_at is not null and s.grace_ends_at <= p_at
$$;

-- As 20270221340000 left it, plus the days judged again.
CREATE OR REPLACE FUNCTION public.review_miss_item(p_item uuid, p_accept boolean, p_note text DEFAULT NULL::text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_user uuid := private.current_user_id();
  v_item public.miss_items;
  v_days date[] := '{}';
  v_day date;
begin
  -- D-05c: confirming a WhatsApp note re-judges the days it was blocking. Those days are locked before the
  -- item, the order close_member_day and use_slept_off take, so two of them at once can't deadlock.
  select * into v_item from public.miss_items where id = p_item;
  if p_accept and v_item.status = 'submitted' and v_item.submitted_via = 'whatsapp' and private.has_role(v_item.space_id, '{owner,admin}') then
    select coalesce(array_agg(r.day order by r.day), '{}') into v_days from public.day_results r
     where r.space_id = v_item.space_id and r.user_id = v_item.owner_id and r.blocked
       and private.lock_at(r.space_id, r.user_id, r.day) >= v_item.submitted_at;
    foreach v_day in array v_days loop
      perform private.lock_member_day(v_item.space_id, v_item.owner_id, v_day);
    end loop;
  end if;
  -- F18-03: lock the item, so a bail-out or a second reviewer at the same moment waits and the
  -- status below is checked against what they did.
  select * into v_item from public.miss_items where id = p_item for update;
  if v_item.id is null or not private.has_role(v_item.space_id, '{owner,admin}') or v_item.owner_id = v_user then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  if v_item.status <> 'submitted' then raise exception 'not_submitted' using errcode = 'P0001'; end if;
  if p_accept then
    update public.miss_items set status = 'confirmed', confirmed_at = now(), confirmed_by = v_user where id = p_item;
    if v_item.kind = 'donation' and v_item.file_id is not null then
      perform private.set_file_retention_from_confirmation(v_item.file_id, now());
    end if;
  else
    update public.miss_items set status = 'open', submitted_at = null, note = nullif(btrim(p_note), '') where id = p_item;
    -- D-05: tell them. Past the deadline this blocks ticking at once, and nothing said so. Not urgent,
    -- so it waits for quiet hours to end. Once per time they're asked; the admin's note stays in the app.
    perform private.queue_notification(v_item.space_id, v_item.owner_id, 'deadline', 'Please send it again',
      case v_item.kind when 'donation' then 'An admin asked you to upload your donation proof again. Open it to see why.'
                       else 'An admin asked you to redo your voice note. Open it to see why.' end,
      '/today/item/' || v_item.id, 'item-again:' || v_item.id || ':' || extract(epoch from v_item.submitted_at)::text);
  end if;
  -- D-05c: the tap was the moment it was sent, so a day locked while it waited is judged again by that.
  if p_accept and v_item.submitted_via = 'whatsapp' then
    foreach v_day in array v_days loop
      perform private.close_member_day(v_item.space_id, v_item.owner_id, v_day);
      -- close_member_day leaves the row alone when its status and ticks come out the same, the blocked mark too.
      update public.day_results set blocked = false, corrected_at = now()
       where space_id = v_item.space_id and user_id = v_item.owner_id and day = v_day and blocked
         and not exists (select 1 from private.overdue_items(space_id, user_id, private.lock_at(space_id, user_id, day)));
    end loop;
  end if;
  insert into public.audit_log (space_id, actor_id, action, target_table, target_id, details)
  values (v_item.space_id, v_user, case when p_accept then 'miss_item.confirmed' else 'miss_item.asked_again' end,
          'miss_items', p_item, jsonb_build_object('kind', v_item.kind, 'member', v_item.member_id, 'day', v_item.day,
                                                   'note', nullif(btrim(p_note), '')));
end;
$function$;

-- As 20270221440000 left it, plus: a WhatsApp note nobody has checked is voided like one never sent.
-- Otherwise it would go on blocking the very day the voucher reopens.
create or replace function public.use_slept_off(p_space uuid, p_day date)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := private.current_user_id();
  v_now timestamptz := private.rules_now();
  v_today date;
  v_open_until timestamptz;
  v_result public.day_results;
  v_use public.slept_off_uses;
  v_buddy uuid;
  v_name text;
  v_item record;
begin
  if v_user is null then raise exception 'not_signed_in' using errcode = '42501'; end if;
  if not private.is_member(p_space) then raise exception 'not_allowed' using errcode = '42501'; end if;
  if not coalesce((select slept_off from public.space_settings where space_id = p_space), false) then
    raise exception 'slept_off_off' using errcode = 'P0001';
  end if;

  perform private.lock_member_day(p_space, v_user, p_day);
  select * into v_result from public.day_results where space_id = p_space and user_id = v_user and day = p_day;
  if v_result.day is null or v_result.status <> 'missed' then
    raise exception 'not_missed' using errcode = 'P0001';
  end if;
  if v_result.blocked then
    raise exception 'day_blocked' using errcode = 'P0001';
  end if;
  if exists (select 1 from public.pardon_requests where space_id = p_space and member_id = v_user and day = p_day and status = 'open') then
    raise exception 'pardon_open' using errcode = 'P0001';
  end if;

  -- The day stays open until the member's next cutoff after now, and at least an hour.
  v_today := private.member_date(p_space, v_user);
  v_open_until := private.lock_at(p_space, v_user, v_today - 1);
  if v_open_until <= v_now then v_open_until := private.lock_at(p_space, v_user, v_today); end if;
  if v_open_until <= v_now then v_open_until := private.lock_at(p_space, v_user, v_today + 1); end if;
  v_open_until := greatest(v_open_until, v_now + interval '1 hour');

  begin
    insert into public.slept_off_uses (space_id, user_id, day, month, used_at, open_until)
    values (p_space, v_user, p_day, date_trunc('month', v_today)::date, v_now, v_open_until)
    returning * into v_use;
  exception when unique_violation then
    raise exception 'slept_off_used' using errcode = 'P0001';
  end;

  -- The day's missed-day items still open are voided. What was sent, confirmed or paid stays.
  for v_item in
    update public.miss_items set status = 'void', voided_at = now()
     where space_id = p_space and member_id = v_user and day = p_day
       and (status = 'open' or (status = 'submitted' and submitted_via = 'whatsapp'))   -- D-05c: not yet checked
    returning id
  loop
    update public.extension_requests set status = 'expired', decided_at = v_now
     where miss_item_id = v_item.id and status = 'pending';
  end loop;

  v_buddy := private.current_buddy(p_space, v_user);
  select coalesce(first_name, 'Your buddy') into v_name from public.profiles where id = v_user;
  perform private.queue_notification(p_space, v_buddy, 'system',
    left(coalesce(v_name, 'Your buddy') || ' used their I slept off', 80),
    left(coalesce(v_name, 'Your buddy') || ' used their I slept off for ' || to_char(p_day, 'FMDay FMDD FMMonth') || '.', 200),
    '/today', 'slept_off:' || v_use.id);

  insert into public.audit_log (space_id, actor_id, action, target_table, target_id, details)
  values (p_space, v_user, 'slept_off.used', 'slept_off_uses', v_use.id,
          jsonb_build_object('day', p_day, 'month', v_use.month, 'open_until', v_open_until));

  return jsonb_build_object('day', p_day, 'used_at', v_use.used_at, 'open_until', v_open_until);
end;
$$;
