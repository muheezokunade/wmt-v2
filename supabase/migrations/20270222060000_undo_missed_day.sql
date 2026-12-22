-- UNDO-MISS (Muheez, 22 Dec, from the UX audit's launch gaps): an admin undoes a day that wrongly counted as missed.
--
-- * public.missed_day_undos: one row per day undone. Only admins read it, and only undo_missed_day writes it.
-- * What the admin wrote stays with admins (Reviewer, 22 Dec): it can be about someone else, since a buddy's day is
--   undone along with it. It is only in the audit log, on the day the admin chose. A member's own download has the day
--   and when it was undone.
-- * An undone day closes as 'pardoned', like a day the pardon panel granted: the streak is kept, what the day asked for
--   is cancelled (private.sync_miss_items, the buddy's note too) and bail-out coins come back. It earns no coins or XP:
--   nobody can say what would have been ticked. Items already confirmed stay as they are, but no longer count as late.
-- * It follows the chain. While an item is overdue nothing can be ticked, so that day is missed too (DEC-21), and its
--   own items block the next one. Every later day that was blocked by the undone day, and by nothing else, is undone
--   with it: the member's, and the buddy's when it was the buddy note. A day something else blocked as well (the
--   membership fee, another missed day) stays missed.
-- * Limits: 31 days back; never your own day, chosen or followed (another admin's job, as with voice notes); a day the pardon panel is
--   voting on waits for the panel, as I slept off does. Every day undone is audit-logged. D-05c is unchanged: a
--   WhatsApp note confirmed late reopens nothing by itself.

create table public.missed_day_undos (
  space_id     uuid not null references public.spaces (id) on delete cascade,
  user_id      uuid not null references public.profiles (id) on delete cascade,
  day          date not null,
  undone_at    timestamptz not null default now(),
  batch        uuid not null default gen_random_uuid(),   -- the days undone together
  followed     boolean not null default false,            -- undone because the day the admin chose was
  primary key (space_id, user_id, day)
);
create index missed_day_undos_space on public.missed_day_undos (space_id, undone_at desc);
alter table public.missed_day_undos enable row level security;
revoke all on public.missed_day_undos from public, anon, authenticated;
grant select on public.missed_day_undos to authenticated;
create policy missed_day_undos_select on public.missed_day_undos for select to authenticated
  using (private.has_role(space_id, '{owner,admin}'));

-- An undone day closes as pardoned, and what it asked for never counts as overdue. Both functions keep every other line.
do $$
declare
  def text;
  old text;
begin
  def := pg_get_functiondef('private.close_member_day(uuid, uuid, date)'::regprocedure);
  old := '  select * into v_old from public.day_results where space_id = p_space and user_id = p_user and day = p_day;';
  if position(old in def) = 0 then raise exception 'UNDO-MISS: close_member_day has changed; update this migration'; end if;
  execute replace(def, old, '  -- UNDO-MISS: so does an admin undoing it.
  if v_status = ''missed'' and exists (select 1 from public.missed_day_undos
                                      where space_id = p_space and user_id = p_user and day = p_day) then
    v_status := ''pardoned'';
  end if;

' || old);

  def := pg_get_functiondef('private.overdue_items(uuid, uuid, timestamp with time zone)'::regprocedure);
  old := '     and i.due_at <= p_at';
  if position(old in def) = 0 then raise exception 'UNDO-MISS: overdue_items has changed; update this migration'; end if;
  execute replace(def, old, old || '
     -- UNDO-MISS: what an undone day asked for never blocked anything.
     and not exists (select 1 from public.missed_day_undos m
                      where m.space_id = i.space_id and m.user_id = i.member_id and m.day = i.day)');
end $$;

-- Undoes one missed day, then the days it alone had blocked, earliest first, and the days those had blocked in turn.
-- Returns the admin's own days it left as they were, for another admin.
create function private.undo_day(p_space uuid, p_user uuid, p_day date, p_reason text, p_by uuid, p_batch uuid, p_followed boolean)
returns date[]
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_next record;
  v_blocked jsonb;
  v_kept date[] := '{}';
begin
  -- Which days this one blocked, before its items are cancelled: whoever owed something for it (the member, and the
  -- buddy for the buddy note), on a missed day whose lock found that item overdue.
  select coalesce(jsonb_agg(jsonb_build_object('user', r.user_id, 'day', r.day) order by r.day, r.user_id), '[]'::jsonb) into v_blocked
    from (select distinct owner_id from public.miss_items where space_id = p_space and member_id = p_user and day = p_day) o
    join public.day_results r on r.space_id = p_space and r.user_id = o.owner_id and r.day > p_day and r.status = 'missed' and r.blocked
   where exists (select 1 from private.overdue_items(p_space, r.user_id, private.lock_at(p_space, r.user_id, r.day)) i
                   join public.miss_items m on m.id = i.id
                  where m.member_id = p_user and m.day = p_day);

  insert into public.missed_day_undos (space_id, user_id, day, undone_at, batch, followed)
  values (p_space, p_user, p_day, private.rules_now(), p_batch, p_followed);
  perform private.close_member_day(p_space, p_user, p_day);
  insert into public.audit_log (space_id, actor_id, action, target_table, target_id, details)
  values (p_space, p_by, 'missed_day.undone', 'day_results', p_user,
          jsonb_build_object('day', p_day, 'followed', p_followed, 'batch', p_batch)
            || case when p_followed then '{}'::jsonb else jsonb_build_object('reason', p_reason) end);

  for v_next in select (x ->> 'user')::uuid as user_id, (x ->> 'day')::date as day from jsonb_array_elements(v_blocked) x loop
    -- Already undone on the way here, still blocked by something else, or with the pardon panel: left alone.
    continue when not exists (select 1 from public.day_results where space_id = p_space and user_id = v_next.user_id and day = v_next.day and status = 'missed')
      or exists (select 1 from private.overdue_items(p_space, v_next.user_id, private.lock_at(p_space, v_next.user_id, v_next.day)))
      or exists (select 1 from public.pardon_requests where space_id = p_space and member_id = v_next.user_id and day = v_next.day and status = 'open');
    if v_next.user_id = p_by then
      v_kept := v_kept || v_next.day;                        -- nobody undoes their own, not even this way
    else
      v_kept := v_kept || private.undo_day(p_space, v_next.user_id, v_next.day, p_reason, p_by, p_batch, true);
    end if;
  end loop;
  return v_kept;
end;
$$;
revoke all on function private.undo_day(uuid, uuid, date, text, uuid, uuid, boolean) from public, anon, authenticated;

create function public.undo_missed_day(p_space uuid, p_user uuid, p_day date, p_reason text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_admin uuid := private.current_user_id();
  v_reason text := btrim(coalesce(p_reason, ''));
  v_batch uuid := gen_random_uuid();
  v_kept date[];
begin
  perform private.require_admin(p_space);
  if p_user = v_admin then raise exception 'own_day' using errcode = '42501'; end if;
  if not exists (select 1 from public.memberships where space_id = p_space and user_id = p_user) then
    raise exception 'not_found' using errcode = 'P0002';
  end if;
  if char_length(v_reason) < 10 then raise exception 'reason_too_short' using errcode = '22023'; end if;
  if char_length(v_reason) > 500 then raise exception 'reason_too_long' using errcode = '22023'; end if;
  perform private.lock_member_day(p_space, p_user, p_day);
  if not exists (select 1 from public.day_results where space_id = p_space and user_id = p_user and day = p_day and status = 'missed') then
    raise exception 'not_missed' using errcode = 'P0001';
  end if;
  if p_day < private.member_date(p_space, p_user) - 31 then raise exception 'too_old' using errcode = 'P0001'; end if;
  if exists (select 1 from public.pardon_requests where space_id = p_space and member_id = p_user and day = p_day and status = 'open') then
    raise exception 'pardon_open' using errcode = 'P0001';
  end if;

  v_kept := private.undo_day(p_space, p_user, p_day, v_reason, v_admin, v_batch, false);

  -- One notice each, however many days.
  perform private.queue_notification(p_space, d.user_id, 'system', 'A missed day was undone',
            left(case when d.n = 1 then to_char(d.first_day, 'Dy FMDD Mon') || ' no longer counts as missed'
                      else d.n || ' days from ' || to_char(d.first_day, 'Dy FMDD Mon') || ' no longer count as missed' end
                 || '. Your streak is kept, and what was owed for ' || case when d.n = 1 then 'it' else 'them' end || ' is cancelled.', 200),
            '/today', 'miss-undone:' || v_batch || ':' || d.user_id, true)
     from (select u.user_id, count(*) as n, min(u.day) as first_day from public.missed_day_undos u
            where u.space_id = p_space and u.batch = v_batch group by u.user_id) d;

  return jsonb_build_object('kept_own', (select coalesce(jsonb_agg(distinct k), '[]'::jsonb) from unnest(v_kept) k), 'undone', (
    select jsonb_agg(jsonb_build_object('user_id', u.user_id, 'first_name', p.first_name, 'day', u.day, 'followed', u.followed) order by u.followed, u.day, p.first_name)
      from public.missed_day_undos u join public.profiles p on p.id = u.user_id
     where u.space_id = p_space and u.batch = v_batch));
end;
$$;

-- For the admin's screen: the missed days of the last 31 days, and the ones undone.
create function public.missed_days_for_admin(p_space uuid)
returns jsonb
language plpgsql
stable security definer
set search_path = ''
as $$
begin
  perform private.require_admin(p_space);
  return jsonb_build_object(
    'missed', (select coalesce(jsonb_agg(jsonb_build_object(
                 'day', r.day, 'done', r.tasks_done, 'total', r.tasks_total, 'pct', r.pct, 'blocked', r.blocked, 'must_missed', r.must_missed,
                 'pardon_open', exists (select 1 from public.pardon_requests q where q.space_id = r.space_id and q.member_id = r.user_id and q.day = r.day and q.status = 'open'),
                 'own', r.user_id = private.current_user_id(),
                 'member', jsonb_build_object('id', r.user_id, 'first_name', p.first_name)) order by r.day desc, p.first_name, r.user_id), '[]'::jsonb)
               from public.day_results r join public.profiles p on p.id = r.user_id
              where r.space_id = p_space and r.status = 'missed' and r.day >= private.member_date(r.space_id, r.user_id) - 31),
    'undone', (with why as (select a.details ->> 'batch' as batch, a.details ->> 'reason' as reason, a.actor_id from public.audit_log a
                             where a.space_id = p_space and a.action = 'missed_day.undone' and a.details ? 'reason' and a.created_at > now() - interval '32 days')
              select coalesce(jsonb_agg(jsonb_build_object('day', u.day, 'reason', w.reason, 'followed', u.followed, 'undone_at', u.undone_at,
                 'by', a.first_name, 'member', jsonb_build_object('id', u.user_id, 'first_name', p.first_name)) order by u.undone_at desc, u.followed, u.day), '[]'::jsonb)
               from public.missed_day_undos u join public.profiles p on p.id = u.user_id left join why w on w.batch = u.batch::text left join public.profiles a on a.id = w.actor_id
              where u.space_id = p_space and u.undone_at > private.rules_now() - interval '31 days'));
end;
$$;

revoke execute on function public.undo_missed_day(uuid, uuid, date, text), public.missed_days_for_admin(uuid) from public, anon;
grant execute on function public.undo_missed_day(uuid, uuid, date, text), public.missed_days_for_admin(uuid) to authenticated;

-- Download my data includes the days undone for the member: the day and when, never what the admin wrote.
do $$
declare
  def text := pg_get_functiondef('public.export_my_data()'::regprocedure);
  old text := '  return v_out;';
begin
  if (length(def) - length(replace(def, old, ''))) / length(old) <> 1 then
    raise exception 'UNDO-MISS: export_my_data has changed; update this migration';
  end if;
  execute replace(def, old, '  v_out := v_out || jsonb_build_object(''missed_day_undos'', (
    select coalesce(jsonb_agg(jsonb_build_object(''day'', u.day, ''undone_at'', u.undone_at) order by u.day), ''[]''::jsonb)
      from public.missed_day_undos u where u.user_id = v_user));
' || old);
end $$;
