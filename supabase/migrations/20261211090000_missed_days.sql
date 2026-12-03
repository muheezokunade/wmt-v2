-- D-05: a missed day, and what happens next (07 App Spec C5; 01 Engineering Design 8.5).
--
-- When the day engine closes a day as missed, it opens the items the Space's settings ask for
-- (F-10; WMT asks for all three), each with its deadline on the member's own clock (DEC-19):
--   - reflection_note: the member's voice note, at least 5 minutes, by 9am the next morning;
--   - buddy_note: from the member's buddy on record that day, at least 2 minutes, by 9am the
--     next morning, member's time; none if there is no buddy or the buddy is on leave that day;
--   - donation: NGN 5,000 to a charity, proof by the cutoff 72 hours later (no extensions).
-- The person who owes an item submits it (submit_miss_item, with an uploaded file), and an owner
-- or admin confirms it or asks again (review_miss_item, audited; A-01 builds the queue screen).
-- Bail-outs with earned coins: 100 for one's own voice note, 50 for the donation; never for a
-- buddy note (bail_out_miss_item; each charged once). While an item is overdue (past due and not
-- submitted, bailed out or confirmed) its owner cannot tick (set_task_done), and DEC-21: a day
-- that was blocked at its lock is a missed day, with its own items. If a late tick (DEC-22)
-- turns a missed day into a counted one, its open items are voided and any bail-out refunded.

create type public.miss_item_kind as enum ('reflection_note', 'buddy_note', 'donation');
create type public.miss_item_status as enum ('open', 'submitted', 'confirmed', 'bailed_out', 'void');

alter table public.day_results add column blocked boolean not null default false;

create table public.miss_items (
  id            uuid primary key default gen_random_uuid(),
  space_id      uuid not null references public.spaces (id) on delete cascade,
  owner_id      uuid not null references public.profiles (id) on delete cascade,   -- who owes it
  member_id     uuid not null references public.profiles (id) on delete cascade,   -- whose day was missed
  day           date not null,
  kind          public.miss_item_kind not null,
  due_at        timestamptz not null,
  min_seconds   smallint check (min_seconds between 1 and 900),                    -- voice notes
  amount_kobo   bigint check (amount_kobo > 0),                                    -- donation
  status        public.miss_item_status not null default 'open',
  file_id       uuid references public.files (id) on delete set null,
  note          text check (char_length(note) <= 500),                             -- an admin's "ask again"
  submitted_at  timestamptz,
  confirmed_at  timestamptz,
  confirmed_by  uuid references public.profiles (id) on delete set null,
  bailed_at     timestamptz,
  voided_at     timestamptz,
  created_at    timestamptz not null default now(),
  constraint miss_items_one_each unique (space_id, member_id, day, kind),
  constraint miss_items_shape check ((kind = 'donation') = (amount_kobo is not null) and (kind = 'donation') = (min_seconds is null))
);
create index miss_items_owner_idx on public.miss_items (owner_id, status);
create index miss_items_space_idx on public.miss_items (space_id, status, due_at);

-- Items a member owed at p_at and hadn't dealt with: past due, not submitted, bailed out or
-- confirmed by then, and not voided. At "now" these block ticking; at a day's lock they make it
-- a blocked day (DEC-21).
create function private.overdue_items(p_space uuid, p_user uuid, p_at timestamptz)
returns setof public.miss_items
language sql
stable
security definer
set search_path = ''
as $$
  select * from public.miss_items i
   where i.space_id = p_space and i.owner_id = p_user and i.status <> 'void'
     and i.due_at <= p_at
     and coalesce(least(i.submitted_at, i.bailed_at, i.confirmed_at), 'infinity') > p_at
$$;

-- Opens (or re-opens, starting clean) the items for a missed day, or voids them when the day no longer counts
-- as missed (a late tick). Voiding a bailed-out item gives its coins back.
create function private.sync_miss_items(p_space uuid, p_user uuid, p_day date, p_missed boolean, p_buddy uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  s public.space_settings;
  v_tz text := private.member_time_zone(p_space, p_user);
  v_notes_due timestamptz;
  v_item record;
begin
  if not p_missed then
    for v_item in
      update public.miss_items set status = 'void', voided_at = now()
       where space_id = p_space and member_id = p_user and day = p_day and status in ('open', 'submitted', 'bailed_out')
      returning id, owner_id, bailed_at
    loop
      if v_item.bailed_at is not null then
        perform private.settle('coin_ledger', p_space, v_item.owner_id, 'bail:' || v_item.id, 0, 'Bail-out refunded: the day counted', p_day);
      end if;
    end loop;
    return;
  end if;

  select * into s from public.space_settings where space_id = p_space;
  v_notes_due := ((p_day + 1) + coalesce(s.miss_notes_due_time, time '09:00')) at time zone v_tz;

  if coalesce(s.miss_reflection_note, true) then
    insert into public.miss_items (space_id, owner_id, member_id, day, kind, due_at, min_seconds)
    values (p_space, p_user, p_user, p_day, 'reflection_note', v_notes_due, coalesce(s.reflection_note_min_seconds, 300))
    on conflict (space_id, member_id, day, kind) do update
      set status = 'open', voided_at = null, submitted_at = null, bailed_at = null, confirmed_at = null,
          confirmed_by = null, file_id = null, note = null
      where miss_items.status = 'void';
  end if;

  if coalesce(s.miss_buddy_note, true) and p_buddy is not null
     and not exists (select 1 from public.leave_days where space_id = p_space and user_id = p_buddy
                      and day = p_day + 1 and status = 'booked') then
    insert into public.miss_items (space_id, owner_id, member_id, day, kind, due_at, min_seconds)
    values (p_space, p_buddy, p_user, p_day, 'buddy_note', v_notes_due, coalesce(s.buddy_note_min_seconds, 120))
    on conflict (space_id, member_id, day, kind) do update
      set status = 'open', voided_at = null, submitted_at = null, bailed_at = null, confirmed_at = null,
          confirmed_by = null, file_id = null, note = null
      where miss_items.status = 'void';
  end if;

  if s.miss_pledge_kobo is not null then
    insert into public.miss_items (space_id, owner_id, member_id, day, kind, due_at, amount_kobo)
    values (p_space, p_user, p_user, p_day, 'donation',
            private.lock_at(p_space, p_user, p_day) + make_interval(hours => coalesce(s.miss_pledge_due_hours, 72)),
            s.miss_pledge_kobo)
    on conflict (space_id, member_id, day, kind) do update
      set status = 'open', voided_at = null, submitted_at = null, bailed_at = null, confirmed_at = null,
          confirmed_by = null, file_id = null, note = null
      where miss_items.status = 'void';
  end if;
end;
$$;

-- The day engine, now with missed-day items and blocked days (D-03's functions, extended) ---

create or replace function private.close_member_day(p_space uuid, p_user uuid, p_day date)
returns public.day_status
language plpgsql
security definer
set search_path = ''
as $$
declare
  s public.space_settings;
  v_total integer := 0;
  v_done integer := 0;
  v_must_missed boolean := false;
  v_status public.day_status;
  v_pct integer := 0;
  v_old public.day_results;
  v_buddy uuid;
  v_blocked boolean := false;
begin
  if private.rules_now() < private.lock_at(p_space, p_user, p_day) then
    return null;
  end if;
  select * into s from public.space_settings where space_id = p_space;

  if exists (select 1 from public.free_days where space_id = p_space and day = p_day) then
    v_status := 'free';
  elsif exists (select 1 from public.leave_days
                 where space_id = p_space and user_id = p_user and day = p_day and status = 'booked') then
    v_status := 'leave';
  else
    -- DEC-21: a day on which ticking was blocked (something overdue at the lock) is a missed day.
    v_blocked := coalesce(s.blocked_day_is_missed, true)
      and exists (select 1 from private.overdue_items(p_space, p_user, private.lock_at(p_space, p_user, p_day)));
    select count(*), count(*) filter (where d.done), coalesce(bool_or(t.must and not coalesce(d.done, false)), false)
      into v_total, v_done, v_must_missed
      from private.tasks_on(p_space, p_user, p_day) t
      left join public.task_days d on d.task_id = t.id and d.day = p_day;
    if v_total = 0 then
      v_status := case when v_blocked then 'missed' else 'no_tasks' end;
    else
      v_pct := floor(v_done * 100.0 / v_total);
      v_status := case
        when v_blocked then 'missed'
        when v_must_missed and coalesce(s.non_negotiable_miss_is_missed_day, true) then 'missed'
        when v_done = v_total then 'perfect'
        when v_done * 100 >= coalesce(s.daily_standard_pct, 80) * v_total then 'met'
        else 'missed'
      end;
    end if;
  end if;

  select * into v_old from public.day_results where space_id = p_space and user_id = p_user and day = p_day;
  insert into public.day_results (space_id, user_id, day, status, tasks_total, tasks_done, pct, must_missed, blocked)
  values (p_space, p_user, p_day, v_status, v_total, v_done, v_pct, v_must_missed, v_blocked)
  on conflict (space_id, user_id, day) do update
    set status = excluded.status, tasks_total = excluded.tasks_total, tasks_done = excluded.tasks_done,
        pct = excluded.pct, must_missed = excluded.must_missed, blocked = excluded.blocked, corrected_at = now()
    where (day_results.status, day_results.tasks_total, day_results.tasks_done, day_results.must_missed)
          is distinct from (excluded.status, excluded.tasks_total, excluded.tasks_done, excluded.must_missed);
  if v_old.day is not null and (v_old.status, v_old.tasks_total, v_old.tasks_done, v_old.must_missed)
       is distinct from (v_status, v_total, v_done, v_must_missed) then
    insert into public.audit_log (space_id, actor_id, action, target_table, target_id, details)
    values (p_space, null, 'day.corrected', 'day_results', p_user,
            jsonb_build_object('day', p_day, 'from', v_old.status, 'to', v_status,
                               'done', v_done, 'total', v_total));
  end if;

  -- Coins and XP for the day (+1 / +3, 10 / 20 XP; never both).
  perform private.settle('coin_ledger', p_space, p_user, 'day:' || p_day,
    case v_status when 'perfect' then 3 when 'met' then 1 else 0 end, 'Day ' || v_status::text, p_day);
  perform private.settle('xp_ledger', p_space, p_user, 'day:' || p_day,
    case v_status when 'perfect' then 20 when 'met' then 10 else 0 end, 'Day ' || v_status::text, p_day);

  -- The buddy on record that day gets +1 coin when the member is perfect (C10).
  select case when member_a = p_user then member_b else member_a end into v_buddy
    from public.buddy_pairs
   where space_id = p_space and kind = 'buddy' and p_user in (member_a, member_b)
     and started_on <= p_day and (ended_on is null or p_day < ended_on)
   order by started_on desc limit 1;
  if v_buddy is not null then
    perform private.settle('coin_ledger', p_space, v_buddy, 'buddy:' || p_user || ':' || p_day,
      case when v_status = 'perfect' then 1 else 0 end, 'Your buddy had a perfect day', p_day);
  end if;

  -- The missed-day items the Space asks for (D-05), or none if the day isn't (or is no longer) missed.
  perform private.sync_miss_items(p_space, p_user, p_day, v_status = 'missed', v_buddy);

  perform private.refresh_streak(p_space, p_user);
  return v_status;
end;
$$;

create or replace function public.set_task_done(p_task uuid, p_day date, p_done boolean, p_mutation uuid,
                                     p_ticked_at timestamptz default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := private.current_user_id();
  v_task public.tasks;
  v_at timestamptz := least(coalesce(p_ticked_at, private.rules_now()), private.rules_now());
  v_total integer;
  v_done integer;
begin
  if v_user is null then raise exception 'not_signed_in' using errcode = '42501'; end if;
  select * into v_task from public.tasks where id = p_task and owner_id = v_user;
  if v_task.id is null then raise exception 'not_allowed' using errcode = '42501'; end if;
  -- C5: while a missed-day item is overdue, ticking is blocked. Judged at the tap: an offline
  -- tick made before anything was overdue still counts when it syncs (DEC-22).
  if exists (select 1 from private.overdue_items(v_task.space_id, v_user, v_at)) then
    raise exception 'ticking_blocked' using errcode = 'P0001';
  end if;
  if not exists (select 1 from private.tasks_on(v_task.space_id, v_user, p_day) t where t.id = p_task) then
    raise exception 'task_not_on_day' using errcode = 'P0001';
  end if;

  if not exists (select 1 from public.task_days where mutation_id = p_mutation) then
    insert into public.task_days as d (space_id, task_id, owner_id, day, done, ticked_at, mutation_id)
    values (v_task.space_id, p_task, v_user, p_day, p_done, v_at, p_mutation)
    on conflict (task_id, day) do update
      set done = excluded.done, ticked_at = excluded.ticked_at, synced_at = now(), mutation_id = excluded.mutation_id
      where d.ticked_at <= excluded.ticked_at;
    if exists (select 1 from public.day_results where space_id = v_task.space_id and user_id = v_user and day = p_day) then
      perform private.close_member_day(v_task.space_id, v_user, p_day);
    end if;
  end if;

  select count(*), count(*) filter (where d.done) into v_total, v_done
    from private.tasks_on(v_task.space_id, v_user, p_day) t
    left join public.task_days d on d.task_id = t.id and d.day = p_day;
  return jsonb_build_object('day', p_day, 'done', v_done, 'total', v_total,
                            'pct', case when v_total = 0 then 0 else floor(v_done * 100.0 / v_total) end);
end;
$$;

-- Submitting an item ----------------------------------------------------------------------------
-- The owner hands in their voice note or proof (already uploaded through the files Worker). Late
-- submissions are taken too: they clear the block, though the blocked days stay missed.
create function public.submit_miss_item(p_item uuid, p_file uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := private.current_user_id();
  v_item public.miss_items;
  v_file public.files;
begin
  select * into v_item from public.miss_items where id = p_item and owner_id = v_user;
  if v_item.id is null then raise exception 'not_allowed' using errcode = '42501'; end if;
  if v_item.status <> 'open' then raise exception 'not_open' using errcode = 'P0001'; end if;
  select * into v_file from public.files where id = p_file and owner_id = v_user and space_id = v_item.space_id;
  if v_file.id is null then raise exception 'wrong_file' using errcode = 'P0001'; end if;
  if v_file.kind <> (case v_item.kind when 'donation' then 'donation_proof' else v_item.kind::text end) then
    raise exception 'wrong_file' using errcode = 'P0001';
  end if;
  if v_item.min_seconds is not null and coalesce(v_file.duration_seconds, 0) < v_item.min_seconds then
    raise exception 'too_short' using errcode = 'P0001';
  end if;
  update public.miss_items set status = 'submitted', file_id = p_file, submitted_at = now(), note = null where id = p_item;
end;
$$;

-- Bail-outs (C5): 100 coins for one's own voice note, 50 for the donation, never a buddy note.
-- Charged once (the ledger key is the item); the balance must cover it.
create function public.bail_out_miss_item(p_item uuid)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := private.current_user_id();
  v_item public.miss_items;
  v_cost integer;
begin
  select * into v_item from public.miss_items where id = p_item and owner_id = v_user for update;
  if v_item.id is null then raise exception 'not_allowed' using errcode = '42501'; end if;
  if v_item.kind = 'buddy_note' then raise exception 'no_bail_out' using errcode = 'P0001'; end if;
  if v_item.status not in ('open', 'submitted') then raise exception 'not_open' using errcode = 'P0001'; end if;
  v_cost := case v_item.kind when 'reflection_note' then 100 else 50 end;
  if coalesce((select coins from public.member_stats where space_id = v_item.space_id and user_id = v_user), 0) < v_cost then
    raise exception 'not_enough_coins' using errcode = 'P0001';
  end if;
  -- Through settle, so a bail-out after a refund (the item voided, then opened again) is a new
  -- correction row rather than a clash on the ledger key.
  perform private.settle('coin_ledger', v_item.space_id, v_user, 'bail:' || v_item.id, -v_cost,
          case v_item.kind when 'reflection_note' then 'Bail-out: voice note' else 'Bail-out: donation' end,
          v_item.day);
  update public.miss_items set status = 'bailed_out', bailed_at = now() where id = p_item;
  return v_cost;
end;
$$;

-- An owner or admin confirms a submitted item, or asks again with a note (it opens again). Never
-- their own. Both are in the audit log. A confirmed donation proof is kept 90 days from now (F-14).
create function public.review_miss_item(p_item uuid, p_accept boolean, p_note text default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := private.current_user_id();
  v_item public.miss_items;
begin
  select * into v_item from public.miss_items where id = p_item;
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
  end if;
  insert into public.audit_log (space_id, actor_id, action, target_table, target_id, details)
  values (v_item.space_id, v_user, case when p_accept then 'miss_item.confirmed' else 'miss_item.asked_again' end,
          'miss_items', p_item, jsonb_build_object('kind', v_item.kind, 'member', v_item.member_id, 'day', v_item.day,
                                                   'note', nullif(btrim(p_note), '')));
end;
$$;

-- RLS: the person who owes an item, the member whose day it was, and the Space's owner and
-- admins see it. Nobody writes it directly.
alter table public.miss_items enable row level security;
revoke all on public.miss_items from public, anon, authenticated;
grant select on public.miss_items to authenticated;
create policy miss_items_select on public.miss_items for select to authenticated
  using (owner_id = (select private.current_user_id()) or member_id = (select private.current_user_id())
         or private.has_role(space_id, '{owner,admin}'));

revoke execute on function public.submit_miss_item(uuid, uuid), public.bail_out_miss_item(uuid),
  public.review_miss_item(uuid, boolean, text) from public, anon;
grant execute on function public.submit_miss_item(uuid, uuid), public.bail_out_miss_item(uuid),
  public.review_miss_item(uuid, boolean, text) to authenticated;
revoke execute on function private.overdue_items(uuid, uuid, timestamptz),
  private.sync_miss_items(uuid, uuid, date, boolean, uuid) from public, anon, authenticated;
