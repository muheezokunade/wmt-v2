-- AUD2-03 (#27, re-audit 18 Dec; Muheez's decision): a WhatsApp voice note confirmed after the 11pm lock never changes
-- that day. Until now (D-05c) a confirmation the next morning re-judged every day that had locked while it waited:
-- a missed, blocked day could turn perfect, its pledge and debts cancelled and its coins added.
--   * Confirming is still recorded, and it clears the note itself: from that moment it no longer blocks ticking.
--   * The day, its pledge and its coins stay as the 11pm close left them.
--   * A confirmation before the lock unlocks the day as before: it is judged at the lock with the note already cleared.
--   * The admin's "LATE" or "ON TIME" still goes by the tap (DEC-22); only what blocks a day goes by the confirmation.

-- As 20270221456000 left it, with a WhatsApp note counted from its confirmation.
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
     -- AUD2-03: a note sent on WhatsApp counts from the moment an admin confirms it, never from the tap, so a
     -- confirmation after the 11pm lock can't reach back into a day that has closed.
     and coalesce(least(case when i.submitted_via = 'whatsapp' then null else i.submitted_at end,
                    i.bailed_at, i.confirmed_at), 'infinity') > p_at
     and not (i.member_id = i.owner_id and exists (
           select 1 from public.pardon_requests r
            where r.space_id = i.space_id and r.member_id = i.member_id and r.day = i.day
              and r.created_at <= p_at and coalesce(r.decided_at, 'infinity') > p_at))
     -- D-21b: while I slept off holds the day open, what that day owes doesn't block ticking, and it
     -- can't make the day the voucher was used on missed when that day closes at the window's end
     -- (open_until is that cutoff, so the end is included here). It blocks again from the next day.
     and not exists (select 1 from public.slept_off_uses u
                      where u.space_id = i.space_id and u.user_id = i.member_id and u.day = i.day
                        and u.used_at <= p_at and p_at <= u.open_until)
  union all
  select (jsonb_populate_record(null::public.miss_items, jsonb_build_object(
           'id', s.id, 'space_id', s.space_id, 'owner_id', s.user_id, 'member_id', s.user_id,
           'day', (s.grace_ends_at at time zone 'UTC')::date, 'kind', 'donation', 'due_at', s.grace_ends_at,
           'status', 'open', 'note', 'membership fee'))).*
    from public.subscriptions s
   where s.space_id = p_space and s.user_id = p_user
     and s.status in ('past_due', 'blocked') and s.grace_ends_at is not null and s.grace_ends_at <= p_at
$$;

-- As 20270221450000 left it, without judging locked days again.
CREATE OR REPLACE FUNCTION public.review_miss_item(p_item uuid, p_accept boolean, p_note text DEFAULT NULL::text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_user uuid := private.current_user_id();
  v_item public.miss_items;
begin
  -- F18-03: lock the item, so a bail-out or a second reviewer at the same moment waits and the
  -- status below is checked against what they did.
  select * into v_item from public.miss_items where id = p_item for update;
  if v_item.id is null or not private.has_role(v_item.space_id, '{owner,admin}') or v_item.owner_id = v_user then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  if v_item.status <> 'submitted' then raise exception 'not_submitted' using errcode = 'P0001'; end if;
  if p_accept then
    -- AUD2-03: a WhatsApp note counts from here, so its time is the rules clock's (the same as now() outside tests).
    update public.miss_items set status = 'confirmed', confirmed_by = v_user,
           confirmed_at = case when v_item.submitted_via = 'whatsapp' then private.rules_now() else now() end
     where id = p_item;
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
  insert into public.audit_log (space_id, actor_id, action, target_table, target_id, details)
  values (v_item.space_id, v_user, case when p_accept then 'miss_item.confirmed' else 'miss_item.asked_again' end,
          'miss_items', p_item, jsonb_build_object('kind', v_item.kind, 'member', v_item.member_id, 'day', v_item.day,
                                                   'note', nullif(btrim(p_note), '')));
end;
$function$;
