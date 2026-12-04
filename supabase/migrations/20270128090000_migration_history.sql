-- MG-01 part 2, slice 2: the migrated members' history (docs/migration-map.md; Dec-42).
-- After migration.run (slice 1) has moved members, families, pairs, actions and check-ins,
-- migration.run_history(p_email, p_cutover):
--   5b. first, the days that didn't count in the old app: the Space's free days and each member's
--      booked leave, so closing history treats them as it did (not as missed days)
--   6. closes every migrated day in order with v2's own day engine (results, streaks, XP from
--      history; decision 1), once per member and day. History raises no new obligations: the
--      missed-day items closing creates are voided at once, and the old app's own still-open ones
--      come back in step 9. Day coins aren't paid twice (decision 2): the day's and the buddy's
--      day coins are settled back to 0, because the old coin history comes in whole in step 7.
--   7. coins: every old coin transaction as a ledger row (key legacy:<old id>)
--   8. belt floor (DEC-13): nobody below the belt they held in the old app
--   9. obligations still open in the old app (own voice note, donation) come back open, with
--      their due times; an open buddy voice note is reported (the export doesn't say whose day)
-- Payments, pardons, leave, plans and the journal with its images follow in slice 3.

create table migration.old_coin_transactions (id uuid primary key, user_id uuid not null, amount integer not null,
                                              reason text, ref_date date, created_at timestamptz);
create table migration.old_belt_history (id uuid primary key, user_id uuid not null, to_belt text not null,
                                         evaluation_date date, created_at timestamptz);
create table migration.old_leave_bookings (id uuid primary key, user_id uuid not null, leave_date date not null,
                                           status text not null default 'booked', booked_at timestamptz, cancelled_at timestamptz);
-- The old app kept free days as a date list inside its check-in rules, not a table; export-old.sql
-- reads that list from the function definition (the reviewer checked: no free-days table exists).
-- Downtime days handled as "free-pass" check-ins are ordinary completed check-ins and move as such.
create table migration.old_free_days (day date primary key, reason text);
create table migration.old_penalties (id uuid primary key, user_id uuid not null, date date not null, kind text not null,
                                      settled_at timestamptz);

create function migration.run_history(p_email text default null, p_cutover date default null)
returns jsonb
language plpgsql
set search_path = ''
as $$
declare
  v_space uuid := (select id from public.spaces where slug = 'wmt');
  v_cutover date := coalesce(p_cutover, (private.rules_now() at time zone 'Africa/Lagos')::date);
  s public.space_settings;
  m record;
  d date;
  v_first date;
  v_closed integer := 0;
  v_coins integer := 0;
  v_floors integer := 0;
  v_items integer := 0;
  v_n integer;
  v_xp integer;
  v_line integer;
  b record;
  c record;
begin
  if v_space is null then raise exception 'no WMT space'; end if;
  select * into s from public.space_settings where space_id = v_space;

  -- 5b. Free days for the whole Space (before any day is closed).
  insert into public.free_days (space_id, day, reason)
  select v_space, f.day, left(coalesce(nullif(btrim(f.reason), ''), 'Free day (moved from old app)'), 120)
    from migration.old_free_days f where f.day < v_cutover
  on conflict (space_id, day) do nothing;

  for m in select u.id as old_id, im.new_id as uid
             from migration.old_users u
             join migration.id_map im on im.old_table = 'users' and im.old_id = u.id::text
            where p_email is null or lower(u.email) = lower(p_email)
            order by u.id loop

    -- 5b. Booked leave (past and future), before any of their days is closed.
    insert into public.leave_days (space_id, user_id, day, status, created_at)
    select v_space, m.uid, l.leave_date, 'booked', coalesce(l.booked_at, now())
      from migration.old_leave_bookings l
     where l.user_id = m.old_id and l.status = 'booked' and l.cancelled_at is null
       and not exists (select 1 from public.leave_days x where x.space_id = v_space and x.user_id = m.uid
                        and x.day = l.leave_date and x.status = 'booked');

    -- 6. Close every migrated day, oldest first, once.
    select min(t.effective_from) into v_first
      from migration.id_map im join public.tasks t on t.id = im.new_id
     where im.old_table = 'tasks' and t.owner_id = m.uid;
    if v_first is not null then
      d := v_first;
      while d < v_cutover loop
        if migration.new_id('closed_day', m.uid || ':' || d) is null then
          perform private.close_member_day(v_space, m.uid, d);
          -- History raises no new obligations (the old app's own come back in step 9).
          update public.miss_items set status = 'void', voided_at = now()
           where space_id = v_space and member_id = m.uid and day = d and status = 'open';
          -- No day coins twice: the old coin history has them (step 7).
          perform private.settle('coin_ledger', v_space, m.uid, 'day:' || d, 0, 'Moved from the old app: coins come from its history', d);
          for b in select distinct l.user_id from public.coin_ledger l
                    where l.space_id = v_space and l.key = 'buddy:' || m.uid || ':' || d loop
            perform private.settle('coin_ledger', v_space, b.user_id, 'buddy:' || m.uid || ':' || d, 0,
                                   'Moved from the old app: coins come from its history', d);
          end loop;
          perform migration.remember('closed_day', m.uid || ':' || d, m.uid);
          v_closed := v_closed + 1;
        end if;
        d := d + 1;
      end loop;
    end if;

    -- 7. Coins, every old transaction once.
    insert into public.coin_ledger (space_id, user_id, amount, reason, key, day)
    select v_space, m.uid, c2.amount, left('Old app: ' || coalesce(c2.reason, 'coins'), 120), 'legacy:' || c2.id, c2.ref_date
      from migration.old_coin_transactions c2
     where c2.user_id = m.old_id and c2.amount <> 0
    on conflict (space_id, user_id, key) do nothing;
    get diagnostics v_n = row_count;
    v_coins := v_coins + v_n;

    -- 8. Belt floor: XP up to the line of the belt they held, if their history earned less.
    select case lower(split_part(b2.to_belt, ' ', 1))
             when 'yellow' then 1000 when 'green' then 4000 when 'blue' then 9000
             when 'brown' then 18000 when 'black' then 36000 else 0 end
      into v_line
      from migration.old_belt_history b2 where b2.user_id = m.old_id
     order by b2.evaluation_date desc nulls last, b2.created_at desc nulls last limit 1;
    select coalesce(xp, 0) into v_xp from public.member_stats where space_id = v_space and user_id = m.uid;
    if coalesce(v_line, 0) > coalesce(v_xp, 0)
       and not exists (select 1 from public.xp_ledger where space_id = v_space and user_id = m.uid and key = 'legacy:belt-floor') then
      insert into public.xp_ledger (space_id, user_id, amount, reason, key)
      values (v_space, m.uid, v_line - coalesce(v_xp, 0), 'belt_floor', 'legacy:belt-floor');
      v_floors := v_floors + 1;
    end if;

    -- 9. Obligations still open in the old app.
    for c in select * from migration.old_penalties p2 where p2.user_id = m.old_id and p2.settled_at is null and p2.date < v_cutover loop
      if lower(c.kind) ~ 'buddy' then
        perform migration.report('open_buddy_note', 'penalties', c.id::text, jsonb_build_object('kind', c.kind, 'date', c.date));
        continue;
      end if;
      insert into public.miss_items (space_id, owner_id, member_id, day, kind, due_at, min_seconds, amount_kobo)
      values (v_space, m.uid, m.uid, c.date,
              case when lower(c.kind) ~ 'donation' then 'donation' else 'reflection_note' end::public.miss_item_kind,
              case when lower(c.kind) ~ 'donation' then ((c.date + 3) + time '23:00') at time zone 'Africa/Lagos'
                   else ((c.date + 1) + coalesce(s.miss_notes_due_time, time '09:00')) at time zone 'Africa/Lagos' end,
              case when lower(c.kind) ~ 'donation' then null else coalesce(s.reflection_note_min_seconds, 300) end,
              case when lower(c.kind) ~ 'donation' then coalesce(s.miss_pledge_kobo, 500000) end)
      on conflict (space_id, member_id, day, kind) do update
        set status = 'open', voided_at = null, due_at = excluded.due_at
        where public.miss_items.status = 'void';
      get diagnostics v_n = row_count;
      v_items := v_items + v_n;
    end loop;
  end loop;

  return jsonb_build_object('days_closed', v_closed, 'coins', v_coins, 'belt_floors', v_floors, 'obligations', v_items);
end;
$$;

revoke all on all tables in schema migration from public, anon, authenticated;
revoke execute on all functions in schema migration from public, anon, authenticated;
