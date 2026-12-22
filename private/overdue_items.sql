-- private.overdue_items(p_space uuid, p_user uuid, p_at timestamp with time zone)
-- Can run it: only other database functions
-- Migrations that create or patch it:
--   20261211090000_missed_days.sql
--   20270120090000_renewals.sql
--   20270221350000_d05_pardon_holds_deadline.sql
--   20270221450000_d05c_whatsapp.sql
--   20270221456000_d21b_slept_off_above_80.sql
--   20270221580000_aud2_03_whatsapp_late.sql
--   20270222060000_undo_missed_day.sql

CREATE OR REPLACE FUNCTION private.overdue_items(p_space uuid, p_user uuid, p_at timestamp with time zone)
 RETURNS SETOF miss_items
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select * from public.miss_items i
   where i.space_id = p_space and i.owner_id = p_user and i.status <> 'void'
     and i.due_at <= p_at
     -- UNDO-MISS: what an undone day asked for never blocked anything.
     and not exists (select 1 from public.missed_day_undos m
                      where m.space_id = i.space_id and m.user_id = i.member_id and m.day = i.day)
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
$function$;
