-- CHANGE-REQUEST (Reviewer, 21 Dec 23:45; Muheez's decision): outside the month-end window (DEC-29) a member can
-- no longer change or drop an action herself; she asks, with a reason, and an admin approves or doesn't, the same
-- route as PAUSE-REQUEST (#650).
--
-- * public.action_requests: one row per request to EDIT or DELETE one of her goal actions. Pause requests stay in
--   public.pause_requests exactly as #650 ships them; Admin › Requests shows both kinds in one list.
--   Members read their own rows, admins their Space's (RLS); nobody writes it directly: request_action_change,
--   cancel_action_request and decide_action_request do, each audit-logged.
-- * Until an admin approves, the action counts as it is now: nothing on tasks changes while a request waits.
-- * Approved: from the next day (her time), never today or a past day, on the existing versioning. The version
--   covering tomorrow ends the day before; an edit opens a new version from tomorrow on the same series_id, a
--   delete opens none (the series is closed). Versions that haven't started (next month's copy) are edited in
--   place, or removed for a delete. Past days, ticks and task_days are untouched. A goal whose last action is
--   deleted stays, with no actions, and Goals asks her to add one.
-- * Inside the month-end window she edits directly (save_goal), so a request is refused there.
-- * The optional photo is a private file of #650's kind 'pause_photo' (her and the Space's admins only).

-- 1. The requests ---------------------------------------------------------------------------------------------------
create table public.action_requests (
  id              uuid primary key default gen_random_uuid(),
  space_id        uuid not null references public.spaces (id) on delete cascade,
  user_id         uuid not null references public.profiles (id) on delete cascade,
  kind            text not null check (kind in ('edit', 'delete')),
  task_id         uuid references public.tasks (id) on delete set null,   -- the version she saw
  series_id       uuid not null,                                           -- the action across versions
  goal_id         uuid references public.goals (id) on delete cascade,
  before          jsonb not null,                                          -- the action as it was when she asked
  after           jsonb,                                                   -- an edit: the action as she wants it
  reason          text not null check (char_length(btrim(reason)) between 20 and 1000),
  photo_file_id   uuid references public.files (id) on delete set null,
  status          text not null default 'waiting' check (status in ('waiting','approved','not_approved','cancelled')),
  effective_from  date,                                                    -- set when approved: her next day
  decided_by      uuid references public.profiles (id) on delete set null,
  decided_at      timestamptz,
  note            text check (note is null or char_length(note) <= 500),
  created_at      timestamptz not null default now(),
  constraint action_requests_after check ((kind = 'edit') = (after is not null)),
  constraint action_requests_note check (status <> 'not_approved' or char_length(btrim(coalesce(note, ''))) > 0),
  constraint action_requests_effective check ((status = 'approved') = (effective_from is not null))
);
create index action_requests_member on public.action_requests (space_id, user_id, created_at);
create index action_requests_waiting on public.action_requests (space_id) where status = 'waiting';
-- One waiting request per action at a time.
create unique index action_requests_one_waiting on public.action_requests (series_id) where status = 'waiting';

alter table public.action_requests enable row level security;
revoke all on public.action_requests from public, anon, authenticated;
grant select on public.action_requests to authenticated;
create policy action_requests_select on public.action_requests for select to authenticated using (
  user_id = (select private.current_user_id()) or private.has_role(space_id, '{owner,admin}')
);

-- 2. What an action is, as a request records it ------------------------------------------------------------------
create function private.action_snapshot(t public.tasks)
returns jsonb
language sql
immutable
set search_path = ''
as $$
  select jsonb_build_object(
    'title', t.title, 'schedule', t.schedule, 'days', coalesce(to_jsonb(t.days), 'null'::jsonb),
    'anchor', t.anchor, 'at_time', to_char(t.at_time, 'HH24:MI'), 'must', t.must, 'amount', t.amount, 'target', t.target)
$$;
revoke all on function private.action_snapshot(public.tasks) from public, anon, authenticated;

-- The action as she wants it: every field checked and written the way tasks stores it. Fields she leaves out keep
-- their value from before. Raises bad_change for anything tasks would refuse.
create function private.action_after(p_before jsonb, p jsonb)
returns jsonb
language plpgsql
immutable
set search_path = ''
as $$
declare
  v jsonb := p_before || coalesce(p, '{}'::jsonb);
  v_title text := btrim(coalesce(v ->> 'title', ''));
  v_schedule text := coalesce(v ->> 'schedule', 'daily');
  v_days smallint[];
  v_anchor text := coalesce(v ->> 'anchor', 'any_time');
  v_time time;
  v_amount integer;
begin
  if char_length(v_title) not between 2 and 120 then raise exception 'bad_change' using errcode = '22023', detail = 'title'; end if;
  if v_schedule not in ('daily', 'weekdays', 'days') then raise exception 'bad_change' using errcode = '22023', detail = 'schedule'; end if;
  if v_schedule = 'days' then
    if jsonb_typeof(v -> 'days') <> 'array' then raise exception 'bad_change' using errcode = '22023', detail = 'days'; end if;
    select array_agg(distinct d::smallint order by d::smallint) into v_days from jsonb_array_elements_text(v -> 'days') d;
    if coalesce(cardinality(v_days), 0) = 0 or not v_days <@ array[0,1,2,3,4,5,6]::smallint[] then
      raise exception 'bad_change' using errcode = '22023', detail = 'days';
    end if;
  end if;
  if not exists (select 1 from unnest(enum_range(null::public.time_anchor)) a where a::text = v_anchor) then
    raise exception 'bad_change' using errcode = '22023', detail = 'anchor';
  end if;
  if v_anchor = 'at_time' then
    v_time := nullif(v ->> 'at_time', '')::time;
    if v_time is null then raise exception 'bad_change' using errcode = '22023', detail = 'at_time'; end if;
  end if;
  if jsonb_typeof(v -> 'must') is distinct from 'boolean' then raise exception 'bad_change' using errcode = '22023', detail = 'must'; end if;
  v_amount := (v ->> 'amount')::numeric::integer;
  if v_amount is null or v_amount not between 1 and 1000 or (v ->> 'amount')::numeric <> v_amount then
    raise exception 'bad_change' using errcode = '22023', detail = 'amount';
  end if;
  return jsonb_build_object(
    'title', v_title, 'schedule', v_schedule, 'days', coalesce(to_jsonb(v_days), 'null'::jsonb),
    'anchor', v_anchor, 'at_time', to_char(v_time, 'HH24:MI'), 'must', (v ->> 'must')::boolean, 'amount', v_amount,
    'target', private.action_target(v ->> 'target'));
exception
  when invalid_text_representation or invalid_datetime_format or datetime_field_overflow or numeric_value_out_of_range then
    raise exception 'bad_change' using errcode = '22023';
end;
$$;
revoke all on function private.action_after(jsonb, jsonb) from public, anon, authenticated;

-- Her last 90 days for an admin judging a request: requests of every kind, pauses, leave, pardons, missed days.
create function private.request_history(p_space uuid, p_user uuid, p_except uuid)
returns jsonb
language sql
stable security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'pause_requests', (select count(*) from public.pause_requests o
                        where o.space_id = p_space and o.user_id = p_user and o.created_at > now() - interval '90 days'),
    'change_requests', (select count(*) from public.action_requests o
                         where o.space_id = p_space and o.user_id = p_user and o.id <> p_except
                           and o.created_at > now() - interval '90 days'),
    'pauses', (select coalesce(jsonb_agg(jsonb_build_object('start_day', p.start_day, 'end_day', p.end_day)
                                         order by p.start_day desc), '[]'::jsonb)
                 from public.pauses p
                where p.space_id = p_space and p.user_id = p_user and p.cancelled_at is null and p.end_day >= current_date - 90),
    'leave_days', (select count(*) from public.leave_days l
                    where l.space_id = p_space and l.user_id = p_user and l.status = 'booked' and l.day >= current_date - 90),
    'pardons', (select count(*) from public.pardon_requests pq
                 where pq.space_id = p_space and pq.member_id = p_user and pq.status = 'granted' and pq.day >= current_date - 90),
    'missed_days', (select count(*) from public.day_results d
                     where d.space_id = p_space and d.user_id = p_user and d.status = 'missed' and d.day >= current_date - 90))
$$;
revoke all on function private.request_history(uuid, uuid, uuid) from public, anon, authenticated;

-- 3. Approving: the change from her next day, on the existing versioning ---------------------------------------------
create function private.apply_action_change(p_request uuid, p_from date)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  r public.action_requests;
  v_cur public.tasks;
  v_touched integer := 0;
  v_n integer;
begin
  select * into r from public.action_requests where id = p_request for update;
  -- The version that would count tomorrow (or the first one after, if tomorrow it has none yet).
  select * into v_cur from public.tasks
   where series_id = r.series_id and owner_id = r.user_id and space_id = r.space_id and builtin is null
     and coalesce(effective_to, p_from) >= p_from
   order by effective_from limit 1;
  if v_cur.id is null then raise exception 'action_gone' using errcode = 'P0001'; end if;
  -- She changed it herself since (in the month-end window): the request no longer describes it.
  if private.action_snapshot(v_cur) is distinct from r.before then raise exception 'action_changed' using errcode = 'P0001'; end if;

  if r.kind = 'delete' then
    delete from public.tasks
     where series_id = r.series_id and owner_id = r.user_id and space_id = r.space_id and effective_from >= p_from;
    get diagnostics v_n = row_count; v_touched := v_touched + v_n;
    update public.tasks set effective_to = p_from - 1
     where series_id = r.series_id and owner_id = r.user_id and space_id = r.space_id
       and effective_from < p_from and coalesce(effective_to, p_from) >= p_from;
    get diagnostics v_n = row_count; v_touched := v_touched + v_n;
  else
    -- Versions that haven't started: edited in place.
    update public.tasks
       set title = r.after ->> 'title',
           schedule = (r.after ->> 'schedule')::public.task_schedule,
           days = case when r.after -> 'days' = 'null'::jsonb then null
                       else (select array_agg(d::smallint order by d::smallint) from jsonb_array_elements_text(r.after -> 'days') d) end,
           anchor = (r.after ->> 'anchor')::public.time_anchor,
           at_time = nullif(r.after ->> 'at_time', '')::time,
           must = (r.after ->> 'must')::boolean,
           amount = (r.after ->> 'amount')::smallint,
           target = r.after ->> 'target'
     where series_id = r.series_id and owner_id = r.user_id and space_id = r.space_id and effective_from >= p_from;
    get diagnostics v_n = row_count; v_touched := v_touched + v_n;
    -- The version counting today: it ends today, and a new one starts tomorrow until the same end.
    select * into v_cur from public.tasks
     where series_id = r.series_id and owner_id = r.user_id and space_id = r.space_id
       and effective_from < p_from and coalesce(effective_to, p_from) >= p_from;
    if v_cur.id is not null then
      update public.tasks set effective_to = p_from - 1 where id = v_cur.id;
      insert into public.tasks (space_id, owner_id, goal_id, series_id, title, schedule, days, anchor, at_time, must, amount,
                                target, excused, effective_from, effective_to)
      values (v_cur.space_id, v_cur.owner_id, v_cur.goal_id, v_cur.series_id, r.after ->> 'title',
              (r.after ->> 'schedule')::public.task_schedule,
              case when r.after -> 'days' = 'null'::jsonb then null
                   else (select array_agg(d::smallint order by d::smallint) from jsonb_array_elements_text(r.after -> 'days') d) end,
              (r.after ->> 'anchor')::public.time_anchor, nullif(r.after ->> 'at_time', '')::time, (r.after ->> 'must')::boolean,
              (r.after ->> 'amount')::smallint, r.after ->> 'target', v_cur.excused, p_from, v_cur.effective_to);
      v_touched := v_touched + 1;
    end if;
  end if;
  if v_touched = 0 then raise exception 'action_gone' using errcode = 'P0001'; end if;
end;
$$;
revoke all on function private.apply_action_change(uuid, date) from public, anon, authenticated;

-- 4. Member: ask, see, cancel -------------------------------------------------------------------------------------------
create function public.request_action_change(p_task uuid, p_kind text, p_after jsonb, p_reason text, p_photo uuid default null)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := private.current_user_id();
  t public.tasks;
  g public.goals;
  v_today date;
  v_before jsonb;
  v_after jsonb;
  v_id uuid;
begin
  if v_user is null then raise exception 'not_allowed' using errcode = '42501'; end if;
  select * into t from public.tasks where id = p_task and owner_id = v_user and builtin is null and goal_id is not null;
  if t.id is null or not private.is_member(t.space_id) then raise exception 'not_found' using errcode = 'P0002'; end if;
  v_today := private.member_date(t.space_id, v_user);
  select * into g from public.goals where id = t.goal_id;
  -- Hers, still counting today or later, on a goal she hasn't dropped.
  if coalesce(t.effective_to, v_today) < v_today or (g.dropped_from is not null and g.dropped_from <= v_today + 1) then
    raise exception 'not_found' using errcode = 'P0002';
  end if;
  if p_kind not in ('edit', 'delete') then raise exception 'bad_kind' using errcode = '22023'; end if;
  -- In the month-end window (noon on the last day to noon on the 1st) she changes her plan herself, as now.
  if private.goal_window_open(g.month, v_user) or private.goal_window_open((g.month + interval '1 month')::date, v_user) then
    raise exception 'edit_directly' using errcode = 'P0001';
  end if;
  if exists (select 1 from public.action_requests a where a.series_id = t.series_id and a.status = 'waiting') then
    raise exception 'already_waiting' using errcode = 'P0001';
  end if;
  if char_length(btrim(coalesce(p_reason, ''))) < 20 then raise exception 'reason_too_short' using errcode = '22023'; end if;
  if char_length(btrim(p_reason)) > 1000 then raise exception 'reason_too_long' using errcode = '22023'; end if;
  if p_photo is not null and not exists (
       select 1 from public.files f
        where f.id = p_photo and f.owner_id = v_user and f.space_id = t.space_id and f.kind = 'pause_photo'
          and f.stored_at is not null and f.removed_at is null) then
    raise exception 'bad_photo' using errcode = '22023';
  end if;

  v_before := private.action_snapshot(t);
  if p_kind = 'edit' then
    v_after := private.action_after(v_before, p_after);
    if v_after = v_before then raise exception 'no_change' using errcode = '22023'; end if;
  end if;

  insert into public.action_requests (space_id, user_id, kind, task_id, series_id, goal_id, before, after, reason, photo_file_id)
  values (t.space_id, v_user, p_kind, t.id, t.series_id, t.goal_id, v_before, v_after, btrim(p_reason), p_photo)
  returning id into v_id;
  insert into public.audit_log (space_id, actor_id, action, target_table, target_id, details)
  values (t.space_id, v_user, 'action_change.requested', 'action_requests', v_id,
          jsonb_build_object('kind', p_kind, 'series', t.series_id, 'photo', p_photo is not null));
  return v_id;
end;
$$;

-- Her requests: waiting ones, and any from the last 90 days, newest first (Goals shows each on its action).
create function public.my_action_requests(p_space uuid)
returns jsonb
language sql
stable security definer
set search_path = ''
as $$
  select coalesce(jsonb_agg(jsonb_build_object(
           'id', r.id, 'kind', r.kind, 'task_id', r.task_id, 'series_id', r.series_id, 'goal_id', r.goal_id,
           'before', r.before, 'after', r.after, 'status', r.status, 'reason', r.reason, 'note', r.note,
           'has_photo', r.photo_file_id is not null, 'effective_from', r.effective_from,
           'created_at', r.created_at, 'decided_at', r.decided_at)
           order by r.created_at desc), '[]'::jsonb)
    from public.action_requests r
   where r.space_id = p_space and r.user_id = private.current_user_id() and private.is_member(p_space)
     and (r.status = 'waiting' or r.created_at > now() - interval '90 days')
$$;

create function public.cancel_action_request(p_request uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := private.current_user_id();
  r public.action_requests;
begin
  select * into r from public.action_requests where id = p_request and user_id = v_user for update;
  if r.id is null or not private.is_member(r.space_id) then raise exception 'not_found' using errcode = 'P0002'; end if;
  if r.status <> 'waiting' then raise exception 'already_decided' using errcode = 'P0001'; end if;
  update public.action_requests set status = 'cancelled' where id = r.id;
  insert into public.audit_log (space_id, actor_id, action, target_table, target_id, details)
  values (r.space_id, v_user, 'action_change.cancelled', 'action_requests', r.id, jsonb_build_object('kind', r.kind));
end;
$$;

-- 5. Admin: see, decide -------------------------------------------------------------------------------------------------
create function public.action_requests_for_admin(p_space uuid)
returns jsonb
language plpgsql
stable security definer
set search_path = ''
as $$
begin
  perform private.require_admin(p_space);
  return (
    select coalesce(jsonb_agg(jsonb_build_object(
             'id', r.id, 'kind', r.kind, 'status', r.status, 'before', r.before, 'after', r.after,
             'reason', r.reason, 'note', r.note, 'photo_file_id', r.photo_file_id, 'effective_from', r.effective_from,
             'created_at', r.created_at, 'decided_at', r.decided_at,
             'goal', (select g.title from public.goals g where g.id = r.goal_id),
             'member', jsonb_build_object('id', r.user_id, 'first_name', pr.first_name, 'gender', pr.gender, 'time_zone', pr.time_zone),
             'family', (select bf.name from public.buddy_family_members fm
                          join public.buddy_families bf on bf.id = fm.family_id
                         where fm.space_id = r.space_id and fm.user_id = r.user_id and fm.left_on is null
                         order by fm.joined_on desc limit 1),
             'history', private.request_history(r.space_id, r.user_id, r.id))
             order by (r.status = 'waiting') desc, r.created_at), '[]'::jsonb)
      from public.action_requests r
      join public.profiles pr on pr.id = r.user_id
     where r.space_id = p_space
       and (r.status = 'waiting' or coalesce(r.decided_at, r.created_at) > now() - interval '30 days')
  );
end;
$$;

create function public.decide_action_request(p_request uuid, p_approve boolean, p_note text default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_admin uuid := private.current_user_id();
  r public.action_requests;
  v_from date;
  v_title text;
begin
  select * into r from public.action_requests where id = p_request for update;
  if r.id is null then raise exception 'not_found' using errcode = 'P0002'; end if;
  perform private.require_admin(r.space_id);
  if r.status <> 'waiting' then raise exception 'already_decided' using errcode = 'P0001'; end if;
  v_title := left(r.before ->> 'title', 60);

  if p_approve then
    -- Never today or a past day: from her next day.
    v_from := private.member_date(r.space_id, r.user_id) + 1;
    perform private.apply_action_change(r.id, v_from);
    update public.action_requests
       set status = 'approved', effective_from = v_from, decided_by = v_admin, decided_at = now(),
           note = nullif(btrim(coalesce(p_note, '')), '')
     where id = r.id
    returning * into r;
    perform private.queue_notification(r.space_id, r.user_id, 'system',
      case when r.kind = 'delete' then 'Your action is removed' else 'Your change is approved' end,
      left(case when r.kind = 'delete' then '"' || v_title || '" stops from ' else '"' || v_title || '" changes from ' end
           || to_char(v_from, 'Dy FMDD Mon') || '.', 200),
      '/goals', 'action-change-decided:' || r.id);
  else
    if char_length(btrim(coalesce(p_note, ''))) = 0 then raise exception 'note_required' using errcode = '22023'; end if;
    update public.action_requests set status = 'not_approved', decided_by = v_admin, decided_at = now(), note = btrim(p_note)
     where id = r.id
    returning * into r;
    perform private.queue_notification(r.space_id, r.user_id, 'system',
      case when r.kind = 'delete' then 'Your removal wasn''t approved' else 'Your change wasn''t approved' end,
      left('An admin left a note. "' || v_title || '" counts as it is.', 200), '/goals', 'action-change-decided:' || r.id);
  end if;
  insert into public.audit_log (space_id, actor_id, action, target_table, target_id, details)
  values (r.space_id, v_admin, case when p_approve then 'action_change.approved' else 'action_change.not_approved' end,
          'action_requests', r.id, jsonb_build_object('member', r.user_id, 'kind', r.kind, 'from', r.effective_from));
end;
$$;

-- 6. Who may call what ------------------------------------------------------------------------------------------------------
revoke execute on function public.request_action_change(uuid, text, jsonb, text, uuid), public.my_action_requests(uuid),
  public.cancel_action_request(uuid), public.action_requests_for_admin(uuid), public.decide_action_request(uuid, boolean, text)
  from public, anon;
grant execute on function public.request_action_change(uuid, text, jsonb, text, uuid), public.my_action_requests(uuid),
  public.cancel_action_request(uuid), public.action_requests_for_admin(uuid), public.decide_action_request(uuid, boolean, text)
  to authenticated;

-- 7. Download my data includes her change requests ----------------------------------------------------------------------
do $$
declare
  def text := pg_get_functiondef('public.export_my_data()'::regprocedure);
  old text := '(''pause_requests'',        ''user_id = $1''),';
begin
  if position(old in def) = 0 then raise exception 'CHANGE-REQUEST: export_my_data has changed; update this migration'; end if;
  def := replace(def, old, old || '
      (''action_requests'',       ''user_id = $1''),');
  execute def;
end $$;

-- 8. A refused request's photo can be thrown away (Reviewer, 22 Dec) ----------------------------------------------------
-- The same function as PAUSE-FOLLOWUPS (#669), which knows only pause requests: both kinds of request keep their photo
-- under the kind 'pause_photo', so it must spare one a change request uses too, waiting or decided. Written in full;
-- #669's migration must run first, as its number says (it uses a plain create).
create or replace function public.discard_pause_photo(p_file uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := private.current_user_id();
begin
  if v_user is null then raise exception 'not_signed_in' using errcode = '42501'; end if;
  update public.files f set removed_at = now(), retention_until = now()
   where f.id = p_file and f.owner_id = v_user and f.kind = 'pause_photo' and f.removed_at is null
     and not exists (select 1 from public.pause_requests r where r.photo_file_id = f.id)
     and not exists (select 1 from public.action_requests r where r.photo_file_id = f.id);
end;
$$;
revoke all on function public.discard_pause_photo(uuid) from public, anon;
grant execute on function public.discard_pause_photo(uuid) to authenticated;
