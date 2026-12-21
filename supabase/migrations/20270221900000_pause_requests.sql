-- PAUSE-REQUEST (Reviewer, 21 Dec; Muheez's decision): the self-service pause (DEC-24, book_pause) was
-- heavily abused. A pause is now a request that an admin approves or doesn't, and a member can pause some
-- of her actions, not only everything. Muheez confirmed 1 to 30 days, with no 7-day minimum and no
-- once-in-six-months limit: the admin's approval replaces both.
--
-- * public.pause_requests: one row per request. Members read their own; admins read their Space's.
--   Nobody writes it directly: request_pause, cancel_pause_request, decide_pause_request and
--   admin_create_pause do, each audit-logged.
-- * Until an admin approves, her actions count as normal. A request approved on or after its start day
--   takes effect from the next day (effective_from): the days before it counted.
-- * Approved, all actions: a row in public.pauses, exactly as a booked pause was. The day close
--   ('paused', no XP, streak safe), "On pause" for the family, quiet days, the weekly story and
--   pause_fee.sql's fee move all keep working unchanged, and only a full pause moves the fee.
-- * Approved, some actions: those actions are set aside on those days by the same engine as EXCUSED-2
--   (private.set_aside_reason, used by private.tasks_on and private.set_aside_on): not in the day's
--   total, MUST doesn't apply, no miss items. The rest count as normal, so the family sees her % as
--   usual and never the reason or which actions.
-- * book_pause is revoked from members. Pauses already booked stay as they are.
-- * An optional photo (a letter, a ticket) is a private file of kind 'pause_photo': its owner and the
--   Space's admins can open it (files_select), nobody else.

-- 1. Pauses: 1 to 30 days, and which request made them --------------------------------------------------
alter table public.pauses drop constraint pauses_length;
alter table public.pauses add constraint pauses_length check (end_day - start_day + 1 between 1 and 30);

-- 2. The photo: a private file, an image or a PDF ----------------------------------------------------------
alter table public.files drop constraint files_kind_check, drop constraint files_voice_has_duration;
alter table public.files add constraint files_kind_check
  check (kind in ('reflection_note','buddy_note','post_voice_note','community_voice_note','post_image','donation_proof',
                  'journal_note','journal_image','pause_photo')),
  add constraint files_voice_has_duration
  check ((kind in ('donation_proof','post_image','journal_image','pause_photo')) = (duration_seconds is null)),
  add constraint files_pause_photo_type
  check (kind <> 'pause_photo' or mime in ('image/jpeg','image/png','image/webp','application/pdf'));

-- 3. The requests -------------------------------------------------------------------------------------------
create table public.pause_requests (
  id              uuid primary key default gen_random_uuid(),
  space_id        uuid not null references public.spaces (id) on delete cascade,
  user_id         uuid not null references public.profiles (id) on delete cascade,
  start_day       date not null,
  end_day         date not null,
  all_actions     boolean not null,
  task_ids        uuid[] not null default '{}',   -- the actions she ticked, as she saw them
  series_ids      uuid[] not null default '{}',   -- the same actions across edits (tasks.series_id)
  reason          text not null check (char_length(btrim(reason)) between 20 and 1000),
  photo_file_id   uuid references public.files (id) on delete set null,
  status          text not null default 'waiting' check (status in ('waiting','approved','not_approved','cancelled')),
  effective_from  date,                           -- set when approved
  pause_id        uuid references public.pauses (id) on delete set null,
  created_by      uuid references public.profiles (id) on delete set null,
  decided_by      uuid references public.profiles (id) on delete set null,
  decided_at      timestamptz,
  note            text check (note is null or char_length(note) <= 500),
  created_at      timestamptz not null default now(),
  constraint pause_requests_length check (end_day - start_day + 1 between 1 and 30),
  constraint pause_requests_what check (all_actions or cardinality(series_ids) > 0),
  constraint pause_requests_note check (status <> 'not_approved' or char_length(btrim(coalesce(note, ''))) > 0),
  constraint pause_requests_effective check (status <> 'approved' or effective_from between start_day and end_day)
);
create index pause_requests_member on public.pause_requests (space_id, user_id, start_day);
create index pause_requests_waiting on public.pause_requests (space_id) where status = 'waiting';

alter table public.pause_requests enable row level security;
revoke all on public.pause_requests from public, anon, authenticated;
grant select on public.pause_requests to authenticated;
create policy pause_requests_select on public.pause_requests for select to authenticated using (
  user_id = (select private.current_user_id()) or private.has_role(space_id, '{owner,admin}')
);

-- 4. The set-aside engine, shared with EXCUSED-2 -------------------------------------------------------------
-- Is this action approved to pause on this day (a partial pause)?
create function private.action_paused(p_space uuid, p_user uuid, p_series uuid, p_day date)
returns boolean
language sql
stable security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.pause_requests r
     where r.space_id = p_space and r.user_id = p_user and r.status = 'approved' and not r.all_actions
       and p_day between r.effective_from and r.end_day and p_series = any (r.series_ids))
$$;
revoke all on function private.action_paused(uuid, uuid, uuid, date) from public, anon, authenticated;

-- Why an action is set aside on a day ('excused' or 'paused'), or null when it counts. The one rule for
-- both: private.tasks_on leaves these out (so totals, MUST and miss items skip them) and
-- private.set_aside_on lists them for her own Today.
create function private.set_aside_reason(p_space uuid, p_user uuid, p_series uuid, p_excused boolean, p_day date)
returns text
language sql
stable security definer
set search_path = ''
as $$
  select case
           when p_excused and private.is_excused(p_user, p_day) then 'excused'
           when private.action_paused(p_space, p_user, p_series, p_day) then 'paused'
         end
$$;
revoke all on function private.set_aside_reason(uuid, uuid, uuid, boolean, date) from public, anon, authenticated;

do $$
declare
  def text := pg_get_functiondef('private.tasks_on(uuid, uuid, date)'::regprocedure);
  old text := '     -- EXCUSED-2: an "Excused-days action" is set aside on a day inside her excused period.
     and not (t.excused and private.is_excused(p_user, p_day))';
begin
  if position(old in def) = 0 then raise exception 'PAUSE-REQUEST: tasks_on has changed; update this migration'; end if;
  def := replace(def, old, '     -- EXCUSED-2 and PAUSE-REQUEST: an action set aside today (excused days, or an approved partial pause).
     and private.set_aside_reason(p_space, p_user, t.series_id, t.excused, p_day) is null');
  execute def;
end $$;

create or replace function private.set_aside_on(p_space uuid, p_user uuid, p_day date)
returns jsonb
language sql
stable security definer
set search_path = ''
as $$
  select coalesce(jsonb_agg(jsonb_build_object(
           'id', t.id, 'title', t.title, 'anchor', t.anchor, 'at_time', to_char(t.at_time, 'HH24:MI'),
           'must', t.must, 'goal_id', t.goal_id, 'pillar', coalesce(g.pillar, 'faith'), 'why', x.why)
           order by t.title), '[]'::jsonb)
    from public.tasks t
    join public.goals g on g.id = t.goal_id
   cross join lateral (select private.set_aside_reason(p_space, p_user, t.series_id, t.excused, p_day) as why) x
   where x.why is not null
     and t.space_id = p_space and t.owner_id = p_user and t.builtin is null
     and g.month = date_trunc('month', p_day)::date and (g.dropped_from is null or p_day < g.dropped_from)
     and p_day >= t.effective_from and (t.effective_to is null or p_day <= t.effective_to)
     and case t.schedule
           when 'daily' then true
           when 'weekdays' then extract(isodow from p_day) between 1 and 5
           else extract(dow from p_day)::smallint = any (t.days)
         end
$$;
revoke all on function private.set_aside_on(uuid, uuid, date) from public, anon, authenticated;

-- 5. Checks shared by a member's request and an admin's direct pause ------------------------------------
-- The actions to pause: hers, goal actions (not the built-in prayers), live at some point in the dates.
-- Returns their series, or raises.
create function private.pause_series(p_space uuid, p_user uuid, p_task_ids uuid[], p_start date, p_end date)
returns uuid[]
language plpgsql
stable security definer
set search_path = ''
as $$
declare
  v_series uuid[];
  v_found integer;
begin
  select array_agg(distinct t.series_id), count(distinct t.id) into v_series, v_found
    from public.tasks t
    join public.goals g on g.id = t.goal_id
   where t.id = any (p_task_ids) and t.space_id = p_space and t.owner_id = p_user and t.builtin is null
     and t.effective_from <= p_end and (t.effective_to is null or t.effective_to >= p_start)
     and g.month <= date_trunc('month', p_end)::date and g.month >= date_trunc('month', p_start)::date
     and (g.dropped_from is null or g.dropped_from > p_start);
  if coalesce(cardinality(p_task_ids), 0) = 0 or v_found is distinct from (select count(distinct x) from unnest(p_task_ids) x) then
    raise exception 'bad_actions' using errcode = '22023';
  end if;
  return v_series;
end;
$$;
revoke all on function private.pause_series(uuid, uuid, uuid[], date, date) from public, anon, authenticated;

-- No two pauses at once: a waiting or approved request, or a pause already booked, overlapping the dates.
create function private.pause_overlaps(p_space uuid, p_user uuid, p_start date, p_end date, p_except uuid default null)
returns boolean
language sql
stable security definer
set search_path = ''
as $$
  select exists (select 1 from public.pause_requests r
                  where r.space_id = p_space and r.user_id = p_user and r.id is distinct from p_except
                    and r.status in ('waiting', 'approved')
                    and coalesce(r.effective_from, r.start_day) <= p_end and r.end_day >= p_start)
      or exists (select 1 from public.pauses p
                  where p.space_id = p_space and p.user_id = p_user and p.cancelled_at is null
                    and p.start_day <= p_end and p.end_day >= p_start
                    and not exists (select 1 from public.pause_requests r where r.pause_id = p.id and r.id = p_except))
$$;
revoke all on function private.pause_overlaps(uuid, uuid, date, date, uuid) from public, anon, authenticated;

-- Approve: a full pause becomes a row in public.pauses (which moves the fee); a partial one sets its
-- actions aside from effective_from. Only for a waiting request; the caller has checked who may.
create function private.apply_pause_request(p_request uuid, p_from date, p_by uuid, p_note text)
returns public.pause_requests
language plpgsql
security definer
set search_path = ''
as $$
declare
  r public.pause_requests;
  v_pause uuid;
begin
  select * into r from public.pause_requests where id = p_request for update;
  if p_from > r.end_day then raise exception 'too_late' using errcode = 'P0001'; end if;
  if private.pause_overlaps(r.space_id, r.user_id, p_from, r.end_day, r.id) then
    raise exception 'overlaps_pause' using errcode = 'P0001';
  end if;
  if r.all_actions then
    insert into public.pauses (space_id, user_id, start_day, end_day) values (r.space_id, r.user_id, p_from, r.end_day)
    returning id into v_pause;
  end if;
  update public.pause_requests
     set status = 'approved', effective_from = p_from, pause_id = v_pause, decided_by = p_by, decided_at = now(),
         note = nullif(btrim(coalesce(p_note, '')), '')
   where id = r.id
  returning * into r;
  return r;
end;
$$;
revoke all on function private.apply_pause_request(uuid, date, uuid, text) from public, anon, authenticated;

create function private.pause_dates(p_start date, p_end date)
returns text
language sql
immutable
set search_path = ''
as $$
  select case when p_start = p_end then to_char(p_start, 'Dy FMDD Mon')
              else to_char(p_start, 'Dy FMDD Mon') || ' to ' || to_char(p_end, 'Dy FMDD Mon') end
$$;
revoke all on function private.pause_dates(date, date) from public, anon, authenticated;

-- A pause from a request that's cancelled another way (cancel_pause, an old screen) cancels its request too.
create function private.pause_cancels_request()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.pause_requests set status = 'cancelled' where pause_id = new.id and status = 'approved';
  return null;
end;
$$;
revoke all on function private.pause_cancels_request() from public, anon, authenticated;
create trigger pauses_cancel_request after update of cancelled_at on public.pauses
  for each row when (old.cancelled_at is null and new.cancelled_at is not null)
  execute function private.pause_cancels_request();

-- 6. Member: ask, see, cancel ---------------------------------------------------------------------------------
create function public.request_pause(p_space uuid, p_start date, p_end date, p_all_actions boolean,
                                     p_task_ids uuid[], p_reason text, p_photo uuid default null)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := private.current_user_id();
  v_series uuid[] := '{}';
  v_id uuid;
begin
  if v_user is null or not private.is_member(p_space) then raise exception 'not_allowed' using errcode = '42501'; end if;
  if p_start is null or p_end is null or p_start <= private.member_date(p_space, v_user) then
    raise exception 'start_tomorrow' using errcode = '22023';
  end if;
  if p_end < p_start or p_end - p_start + 1 > 30 then raise exception 'one_to_thirty' using errcode = '22023'; end if;
  if char_length(btrim(coalesce(p_reason, ''))) < 20 then raise exception 'reason_too_short' using errcode = '22023'; end if;
  if char_length(btrim(p_reason)) > 1000 then raise exception 'reason_too_long' using errcode = '22023'; end if;
  if not coalesce(p_all_actions, false) then
    v_series := private.pause_series(p_space, v_user, p_task_ids, p_start, p_end);
  end if;
  if p_photo is not null and not exists (
       select 1 from public.files f
        where f.id = p_photo and f.owner_id = v_user and f.space_id = p_space and f.kind = 'pause_photo'
          and f.stored_at is not null and f.removed_at is null) then
    raise exception 'bad_photo' using errcode = '22023';
  end if;
  if private.pause_overlaps(p_space, v_user, p_start, p_end) then raise exception 'overlaps_pause' using errcode = 'P0001'; end if;

  insert into public.pause_requests (space_id, user_id, start_day, end_day, all_actions, task_ids, series_ids, reason, photo_file_id, created_by)
  values (p_space, v_user, p_start, p_end, coalesce(p_all_actions, false),
          case when coalesce(p_all_actions, false) then '{}' else p_task_ids end, v_series, btrim(p_reason), p_photo, v_user)
  returning id into v_id;
  insert into public.audit_log (space_id, actor_id, action, target_table, target_id, details)
  values (p_space, v_user, 'pause.requested', 'pause_requests', v_id,
          jsonb_build_object('start', p_start, 'end', p_end, 'all_actions', coalesce(p_all_actions, false),
                             'actions', cardinality(v_series), 'photo', p_photo is not null));
  return v_id;
end;
$$;

-- Her requests, newest first, with the titles of the actions she picked.
create function public.my_pause_requests(p_space uuid)
returns jsonb
language sql
stable security definer
set search_path = ''
as $$
  select coalesce(jsonb_agg(jsonb_build_object(
           'id', r.id, 'start_day', r.start_day, 'end_day', r.end_day, 'effective_from', r.effective_from,
           'all_actions', r.all_actions, 'status', r.status, 'reason', r.reason, 'note', r.note,
           'has_photo', r.photo_file_id is not null, 'created_at', r.created_at, 'decided_at', r.decided_at,
           'by_admin', r.created_by is distinct from r.user_id,
           'actions', (select coalesce(jsonb_agg(t.title order by t.title), '[]'::jsonb)
                         from public.tasks t where t.id = any (r.task_ids)))
           order by r.created_at desc), '[]'::jsonb)
    from public.pause_requests r
   where r.space_id = p_space and r.user_id = private.current_user_id() and private.is_member(p_space)
     and (r.status in ('waiting', 'approved') and r.end_day >= private.member_date(p_space, r.user_id)
          or r.created_at > now() - interval '90 days')
$$;

-- While it's waiting, or before it starts once approved. Cancelling an approved full pause cancels its
-- row in public.pauses, which moves the fee back (pause_fee.sql).
create function public.cancel_pause_request(p_request uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := private.current_user_id();
  r public.pause_requests;
begin
  select * into r from public.pause_requests where id = p_request and user_id = v_user for update;
  if r.id is null or not private.is_member(r.space_id) then raise exception 'not_found' using errcode = 'P0002'; end if;
  if not (r.status = 'waiting'
          or (r.status = 'approved' and r.effective_from > private.member_date(r.space_id, v_user))) then
    raise exception 'already_started' using errcode = 'P0001';
  end if;
  if r.pause_id is not null then
    update public.pauses set cancelled_at = now() where id = r.pause_id and cancelled_at is null;
  end if;
  update public.pause_requests set status = 'cancelled' where id = r.id;
  insert into public.audit_log (space_id, actor_id, action, target_table, target_id, details)
  values (r.space_id, v_user, 'pause.cancelled', 'pause_requests', r.id, jsonb_build_object('was', r.status));
end;
$$;

-- 7. Admin: see, decide, pause directly -----------------------------------------------------------------------
-- Waiting requests, and those decided in the last 30 days, each with what an admin needs to judge it:
-- her family, the actions, the reason, whether there's a photo, and her last 90 days (pauses, leave
-- days, pardons, missed days).
create function public.pause_requests_for_admin(p_space uuid)
returns jsonb
language plpgsql
stable security definer
set search_path = ''
as $$
begin
  perform private.require_admin(p_space);
  return (
    select coalesce(jsonb_agg(jsonb_build_object(
             'id', r.id, 'status', r.status, 'start_day', r.start_day, 'end_day', r.end_day,
             'effective_from', r.effective_from, 'all_actions', r.all_actions, 'reason', r.reason, 'note', r.note,
             'photo_file_id', r.photo_file_id, 'created_at', r.created_at, 'decided_at', r.decided_at,
             'by_admin', r.created_by is distinct from r.user_id,
             'member', jsonb_build_object('id', r.user_id, 'first_name', pr.first_name, 'time_zone', pr.time_zone),
             'family', (select bf.name from public.buddy_family_members fm
                          join public.buddy_families bf on bf.id = fm.family_id
                         where fm.space_id = r.space_id and fm.user_id = r.user_id and fm.left_on is null
                         order by fm.joined_on desc limit 1),
             'actions', (select coalesce(jsonb_agg(t.title order by t.title), '[]'::jsonb)
                           from public.tasks t where t.id = any (r.task_ids)),
             'history', jsonb_build_object(
               'pauses', (select coalesce(jsonb_agg(jsonb_build_object('start_day', p.start_day, 'end_day', p.end_day)
                                                    order by p.start_day desc), '[]'::jsonb)
                            from public.pauses p
                           where p.space_id = r.space_id and p.user_id = r.user_id and p.cancelled_at is null
                             and p.end_day >= current_date - 90 and p.id is distinct from r.pause_id),
               'partial_pauses', (select count(*) from public.pause_requests o
                                   where o.space_id = r.space_id and o.user_id = r.user_id and o.id <> r.id
                                     and o.status = 'approved' and not o.all_actions and o.end_day >= current_date - 90),
               'leave_days', (select count(*) from public.leave_days l
                               where l.space_id = r.space_id and l.user_id = r.user_id and l.status = 'booked'
                                 and l.day >= current_date - 90),
               'pardons', (select count(*) from public.pardon_requests pq
                            where pq.space_id = r.space_id and pq.member_id = r.user_id and pq.status = 'granted'
                              and pq.day >= current_date - 90),
               'missed_days', (select count(*) from public.day_results d
                                where d.space_id = r.space_id and d.user_id = r.user_id and d.status = 'missed'
                                  and d.day >= current_date - 90)))
             order by (r.status = 'waiting') desc, r.start_day, r.created_at), '[]'::jsonb)
      from public.pause_requests r
      join public.profiles pr on pr.id = r.user_id
     where r.space_id = p_space
       and (r.status = 'waiting' or coalesce(r.decided_at, r.created_at) > now() - interval '30 days')
  );
end;
$$;

create function public.decide_pause_request(p_request uuid, p_approve boolean, p_note text default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_admin uuid := private.current_user_id();
  r public.pause_requests;
  v_from date;
begin
  select * into r from public.pause_requests where id = p_request for update;
  if r.id is null then raise exception 'not_found' using errcode = 'P0002'; end if;
  perform private.require_admin(r.space_id);
  if r.status <> 'waiting' then raise exception 'already_decided' using errcode = 'P0001'; end if;

  if p_approve then
    -- Approved on or after the start day: the days before counted, so it starts tomorrow (her time).
    v_from := greatest(r.start_day, private.member_date(r.space_id, r.user_id) + 1);
    r := private.apply_pause_request(r.id, v_from, v_admin, p_note);
    perform private.queue_notification(r.space_id, r.user_id, 'system', 'Your pause is approved',
      left(case when r.all_actions then 'Paused ' else 'Your chosen actions are paused ' end
           || private.pause_dates(r.effective_from, r.end_day) || '. Your streak is safe.', 200),
      '/you/grace/pause', 'pause-decided:' || r.id);
  else
    if char_length(btrim(coalesce(p_note, ''))) = 0 then raise exception 'note_required' using errcode = '22023'; end if;
    update public.pause_requests set status = 'not_approved', decided_by = v_admin, decided_at = now(), note = btrim(p_note)
     where id = r.id
    returning * into r;
    perform private.queue_notification(r.space_id, r.user_id, 'system', 'Your pause wasn''t approved',
      left('An admin left a note. Your actions count as normal.', 200), '/you/grace/pause', 'pause-decided:' || r.id);
  end if;
  insert into public.audit_log (space_id, actor_id, action, target_table, target_id, details)
  values (r.space_id, v_admin, case when p_approve then 'pause.approved' else 'pause.not_approved' end, 'pause_requests', r.id,
          jsonb_build_object('member', r.user_id, 'from', r.effective_from, 'end', r.end_day, 'all_actions', r.all_actions));
end;
$$;

-- An emergency raised on WhatsApp: an admin pauses a member directly, from her today at the earliest,
-- with a reason. It's approved at once and she's told.
create function public.admin_create_pause(p_space uuid, p_member uuid, p_start date, p_end date, p_all_actions boolean,
                                          p_task_ids uuid[], p_reason text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_admin uuid := private.current_user_id();
  v_series uuid[] := '{}';
  r public.pause_requests;
begin
  perform private.require_admin(p_space);
  if not exists (select 1 from public.memberships m where m.space_id = p_space and m.user_id = p_member and m.status = 'active') then
    raise exception 'not_a_member' using errcode = '22023';
  end if;
  if p_start is null or p_end is null or p_start < private.member_date(p_space, p_member) then
    raise exception 'start_today' using errcode = '22023';
  end if;
  if p_end < p_start or p_end - p_start + 1 > 30 then raise exception 'one_to_thirty' using errcode = '22023'; end if;
  if char_length(btrim(coalesce(p_reason, ''))) < 20 then raise exception 'reason_too_short' using errcode = '22023'; end if;
  if char_length(btrim(p_reason)) > 1000 then raise exception 'reason_too_long' using errcode = '22023'; end if;
  if not coalesce(p_all_actions, false) then
    v_series := private.pause_series(p_space, p_member, p_task_ids, p_start, p_end);
  end if;
  if private.pause_overlaps(p_space, p_member, p_start, p_end) then raise exception 'overlaps_pause' using errcode = 'P0001'; end if;

  insert into public.pause_requests (space_id, user_id, start_day, end_day, all_actions, task_ids, series_ids, reason, created_by)
  values (p_space, p_member, p_start, p_end, coalesce(p_all_actions, false),
          case when coalesce(p_all_actions, false) then '{}' else p_task_ids end, v_series, btrim(p_reason), v_admin)
  returning * into r;
  r := private.apply_pause_request(r.id, p_start, v_admin, null);
  perform private.queue_notification(p_space, p_member, 'system', 'An admin paused you',
    left(case when r.all_actions then 'Paused ' else 'Some of your actions are paused ' end
         || private.pause_dates(r.effective_from, r.end_day) || '. Your streak is safe.', 200),
    '/you/grace/pause', 'pause-decided:' || r.id);
  insert into public.audit_log (space_id, actor_id, action, target_table, target_id, details)
  values (p_space, v_admin, 'pause.created_by_admin', 'pause_requests', r.id,
          jsonb_build_object('member', p_member, 'from', r.effective_from, 'end', r.end_day, 'all_actions', r.all_actions));
  return r.id;
end;
$$;

-- Family space: "On pause" for a full pause (an approved all-actions request, or a pause booked before).
-- Only that it's a pause: never the reason, the dates or, for a partial pause, which actions.
do $$
declare
  def text := pg_get_functiondef('public.family_space(uuid)'::regprocedure);
  old text := '''quiet_days'', case when fm.user_id <> v_user';
begin
  if position(old in def) = 0 then raise exception 'PAUSE-REQUEST: family_space has changed; update this migration'; end if;
  def := replace(def, old, '''paused'', exists (select 1 from public.pauses pz
                                where pz.space_id = p_space and pz.user_id = fm.user_id and pz.cancelled_at is null
                                  and private.member_date(p_space, fm.user_id) between pz.start_day and pz.end_day),
                 ' || old);
  execute def;
end $$;

-- 8. Who may call what -------------------------------------------------------------------------------------------
revoke execute on function public.request_pause(uuid, date, date, boolean, uuid[], text, uuid), public.my_pause_requests(uuid),
  public.cancel_pause_request(uuid), public.pause_requests_for_admin(uuid), public.decide_pause_request(uuid, boolean, text),
  public.admin_create_pause(uuid, uuid, date, date, boolean, uuid[], text)
  from public, anon;
grant execute on function public.request_pause(uuid, date, date, boolean, uuid[], text, uuid), public.my_pause_requests(uuid),
  public.cancel_pause_request(uuid), public.pause_requests_for_admin(uuid), public.decide_pause_request(uuid, boolean, text),
  public.admin_create_pause(uuid, uuid, date, date, boolean, uuid[], text)
  to authenticated;

-- The self-service pause is gone. Pauses already booked stay, and cancel_pause still cancels one
-- before it starts.
revoke execute on function public.book_pause(uuid, date, integer) from public, anon, authenticated;

-- 9. Download my data includes her pause requests ---------------------------------------------------------------
do $$
declare
  def text := pg_get_functiondef('public.export_my_data()'::regprocedure);
  old text := '(''excused_periods'',       ''user_id = $1''),';
begin
  if position(old in def) = 0 then raise exception 'PAUSE-REQUEST: export_my_data has changed; update this migration'; end if;
  def := replace(def, old, old || '
      (''pause_requests'',        ''user_id = $1''),');
  execute def;
end $$;
