-- COACH: "Plan with me" (docs/engineering/coach-plan.md). The database decides who may use it, keeps the chats, and holds the
-- budget. The coach Worker (workers/coach) is the only thing that calls the model, and it asks here first, every time.
--   * Off until the platform flag `coach` is on AND private.coach_settings.calls_on is true. calls_on is the switch that
--     stops every call at once.
--   * Only the people in private.coach_people. Empty means nobody, whatever the flag says.
--   * Adults who agreed only. Stopping deletes their chats at once and keeps the version and the two dates.
--   * Before a call, the most it could cost is set aside. After it, the real cost replaces that. When we can't tell what a
--     call cost, what was set aside stays counted.
--   * A member reaches only their own rows. No admin function or screen reads a chat.
select private.allow_feature_flag('coach', 'COACH: off until Muheez turns Plan with me on');

create table private.coach_settings (
  only_row         boolean primary key default true check (only_row),
  calls_on         boolean not null default false,
  consent_version  text not null check (consent_version ~ '^\d{4}-\d{2}-\d{2}$'),
  -- How many members may agree while we try it.
  max_members      integer not null default 35 check (max_members between 0 and 100000),
  max_turns        smallint not null default 8 check (max_turns between 1 and 8),
  -- Millionths of a US dollar. Never above $85, whoever changes it.
  budget_micros    bigint not null default 15000000 check (budget_micros between 0 and 85000000),
  -- 'ever' while testing (one pot, never refilled); 'month' when live.
  budget_period    text not null default 'ever' check (budget_period in ('ever', 'month'))
);
insert into private.coach_settings (consent_version) values ('2026-12-28');

-- Who it's open to while we try it. Only the owner's own database access changes it (scripts/oneoff, docs/runbooks/coach.md):
-- the app, its admins and the Worker can't read or write it.
create table private.coach_people (
  user_id   uuid primary key references public.profiles (id) on delete cascade,
  added_at  timestamptz not null default now()
);

insert into private.rate_limit_rules (name, max_hits, period_seconds, note) values
  ('coach_minute', 6, 60, 'COACH: messages to the coach, per member per minute'),
  ('coach_day', 30, 86400, 'COACH: messages to the coach, per member per day');

create table public.coach_consents (
  id          bigint generated always as identity primary key,
  user_id     uuid not null references public.profiles (id) on delete cascade,
  version     text not null,
  adult       boolean not null check (adult),
  agreed_at   timestamptz not null default now(),
  stopped_at  timestamptz check (stopped_at >= agreed_at),
  -- It ended because they said they're under 18: this and the date, never the words. Twice, and it stays closed for them.
  young       boolean not null default false check (not young or stopped_at is not null)
);
create unique index coach_consents_one_open on public.coach_consents (user_id) where stopped_at is null;
create index coach_consents_user on public.coach_consents (user_id);

create table public.coach_sessions (
  id          uuid primary key default gen_random_uuid(),
  space_id    uuid not null references public.spaces (id) on delete cascade,
  user_id     uuid not null references public.profiles (id) on delete cascade,
  month       date not null check (extract(day from month) = 1),
  areas       text[] not null default '{}' check (cardinality(areas) <= 10),
  -- The goals they ticked, by id. Titles are read when they're needed and never copied here.
  goal_ids    uuid[] not null default '{}' check (cardinality(goal_ids) <= 20),
  state       text not null default 'open' check (state in ('open', 'saved', 'ended')),
  created_at  timestamptz not null default now(),
  changed_at  timestamptz not null default now()
);
create index coach_sessions_user on public.coach_sessions (user_id, created_at desc);
create index coach_sessions_created on public.coach_sessions (created_at);

create table public.coach_turns (
  id          uuid primary key,
  session_id  uuid not null references public.coach_sessions (id) on delete cascade,
  space_id    uuid not null references public.spaces (id) on delete cascade,
  user_id     uuid not null references public.profiles (id) on delete cascade,
  said        text not null check (char_length(said) <= 1000),
  -- Empty while the coach is still answering.
  reply       jsonb check (jsonb_typeof(reply) = 'object' and pg_column_size(reply) <= 16384),
  created_at  timestamptz not null default clock_timestamp()
);
create index coach_turns_session on public.coach_turns (session_id, created_at);
create index coach_turns_user on public.coach_turns (user_id);

-- One row a call: money, time and how it went. No words, and nothing that says whose it was.
create table private.coach_calls (
  id               uuid primary key default gen_random_uuid(),
  model            text not null check (char_length(model) between 1 and 64),
  started_at       timestamptz not null default now(),
  ended_at         timestamptz,
  reserved_micros  bigint not null check (reserved_micros > 0),
  -- Empty until we know it. While it's empty, reserved_micros counts.
  cost_micros      bigint check (cost_micros >= 0),
  input_tokens     integer,
  output_tokens    integer,
  cached_tokens    integer,
  ms               integer,
  result           text check (result ~ '^[a-z_]{1,40}$')
);
create index coach_calls_started on private.coach_calls (started_at);

alter table private.coach_settings enable row level security;
alter table private.coach_calls enable row level security;
alter table private.coach_people enable row level security;
revoke all on private.coach_settings, private.coach_calls, private.coach_people from public, anon, authenticated, service_role;

alter table public.coach_consents enable row level security;
alter table public.coach_sessions enable row level security;
alter table public.coach_turns enable row level security;
revoke all on public.coach_consents, public.coach_sessions, public.coach_turns from public, anon, authenticated, service_role;
grant select on public.coach_consents, public.coach_sessions, public.coach_turns to authenticated;
create policy coach_consents_own on public.coach_consents for select to authenticated using (user_id = (select private.current_user_id()));
create policy coach_sessions_own on public.coach_sessions for select to authenticated using (user_id = (select private.current_user_id()));
create policy coach_turns_own on public.coach_turns for select to authenticated using (user_id = (select private.current_user_id()));

-- What a member's app asks for ----------------------------------------------------------------------------------------
create function private.coach_open_for(p_user uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from private.coach_people p where p.user_id = p_user)
     and exists (select 1 from public.memberships m
                  where m.user_id = p_user and m.status = 'active' and public.feature_enabled('coach', m.space_id))
$$;

create function private.coach_full()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select (select count(*) from public.coach_consents where stopped_at is null) >= (select max_members from private.coach_settings)
$$;

-- They said twice that they're under 18. Closed for them until somebody checks (docs/runbooks/coach.md).
create function private.coach_shut(p_user uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select (select count(*) from public.coach_consents where user_id = p_user and young) >= 2
$$;

-- `agreed` stays filled in when the coach is closed, so Settings can still offer to stop and delete.
create function public.my_coach()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_user uuid := private.current_user_id();
  v_agreed text;
  v_session jsonb;
begin
  if v_user is null then raise exception 'not_signed_in' using errcode = '42501'; end if;
  select version into v_agreed from public.coach_consents where user_id = v_user and stopped_at is null;
  if v_agreed is not null then
    select jsonb_build_object('id', c.id, 'month', c.month,
             'turns', coalesce((select jsonb_agg(jsonb_build_object('id', t.id, 'said', t.said, 'reply', t.reply) order by t.created_at)
                                  from public.coach_turns t where t.session_id = c.id and t.reply is not null), '[]'::jsonb),
             'turns_left', greatest(0, (select max_turns from private.coach_settings)
                                       - (select count(*) from public.coach_turns t where t.session_id = c.id and t.reply is not null)))
      into v_session
      from public.coach_sessions c
     where c.user_id = v_user and c.state = 'open' and c.created_at > now() - interval '30 days'
       and exists (select 1 from public.coach_turns t where t.session_id = c.id and t.reply is not null)
     order by c.created_at desc limit 1;
  end if;
  return jsonb_build_object('open', private.coach_open_for(v_user) and not private.coach_shut(v_user), 'shut', private.coach_shut(v_user), 'agreed', v_agreed,
                            'full', v_agreed is null and private.coach_full(), 'session', v_session);
end;
$$;

create function public.coach_agree(p_version text, p_adult boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := private.current_user_id();
  v_settings private.coach_settings;
begin
  if v_user is null then raise exception 'not_signed_in' using errcode = '42501'; end if;
  if p_adult is not true then raise exception 'adults_only' using errcode = '22023'; end if;
  if not private.coach_open_for(v_user) or private.coach_shut(v_user) then raise exception 'closed' using errcode = '22023'; end if;
  -- One at a time, so the last place can't go to two people.
  select * into v_settings from private.coach_settings for update;
  if p_version is distinct from v_settings.consent_version then raise exception 'old_version' using errcode = '22023'; end if;
  if exists (select 1 from public.coach_consents where user_id = v_user and stopped_at is null and version = p_version) then return; end if;
  update public.coach_consents set stopped_at = now() where user_id = v_user and stopped_at is null;   -- an older version
  if private.coach_full() then raise exception 'full' using errcode = '22023'; end if;
  insert into public.coach_consents (user_id, version, adult) values (v_user, p_version, true);
end;
$$;

-- Works whether the coach is open or not. p_young: they said they're under 18. Answers whether it's now closed for them.
create function public.coach_stop(p_young boolean default false)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare v_user uuid := private.current_user_id();
begin
  if v_user is null then raise exception 'not_signed_in' using errcode = '42501'; end if;
  update public.coach_consents set stopped_at = now(), young = coalesce(p_young, false) where user_id = v_user and stopped_at is null;
  delete from public.coach_sessions where user_id = v_user;
  return private.coach_shut(v_user);
end;
$$;

create function public.coach_finish(p_session uuid, p_saved boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare v_user uuid := private.current_user_id();
begin
  if v_user is null then raise exception 'not_signed_in' using errcode = '42501'; end if;
  update public.coach_sessions set state = case when p_saved then 'saved' else 'ended' end, changed_at = now()
   where id = p_session and user_id = v_user and state = 'open';
end;
$$;

-- What the Worker asks for (service role only) ------------------------------------------------------------------------
-- p_user comes from the member's own sign-in, checked by the Worker. Everything else is checked again here.
-- Answers {"error": …}, {"again": true, …} with the reply they already had, or {"call": …} and what to send the model.
create function public.coach_turn_begin(p_user uuid, p_space uuid, p_session uuid, p_turn uuid, p_month date, p_areas text[],
                                        p_goals uuid[], p_said text, p_model text, p_reserve bigint)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_settings private.coach_settings;
  v_session public.coach_sessions;
  v_turn public.coach_turns;
  v_today date;
  v_done integer;
  v_used bigint;
  v_call uuid;
  v_limit text;
begin
  if p_user is null or p_turn is null or coalesce(btrim(p_said), '') = '' or char_length(p_said) > 1000
     or p_reserve is null or p_reserve not between 1 and 1000000 then
    raise exception 'bad_request' using errcode = '22023';
  end if;
  if not exists (select 1 from public.memberships m where m.space_id = p_space and m.user_id = p_user and m.status = 'active')
     or not public.feature_enabled('coach', p_space)
     or not exists (select 1 from private.coach_people p where p.user_id = p_user) then
    return jsonb_build_object('error', 'closed');
  end if;

  -- Everybody's turns pass here one at a time: the budget is read and set aside in one step.
  select * into v_settings from private.coach_settings for update;
  perform 1 from public.coach_consents
   where user_id = p_user and stopped_at is null and version = v_settings.consent_version for update;
  if not found then return jsonb_build_object('error', 'not_agreed'); end if;

  -- The same message again (their phone lost the answer): the same answer, and nothing more is used.
  select * into v_turn from public.coach_turns where id = p_turn;
  if found then
    if v_turn.user_id <> p_user or (p_session is not null and v_turn.session_id <> p_session) then
      return jsonb_build_object('error', 'ended');
    end if;
    if v_turn.reply is not null then
      select count(*) into v_done from public.coach_turns where session_id = v_turn.session_id and reply is not null;
      return jsonb_build_object('again', true, 'session_id', v_turn.session_id, 'said', v_turn.said, 'reply', v_turn.reply,
                                'turns_left', greatest(0, v_settings.max_turns - v_done));
    end if;
    if v_turn.created_at > clock_timestamp() - interval '30 seconds' then return jsonb_build_object('error', 'slow'); end if;
    p_session := v_turn.session_id;
    delete from public.coach_turns where id = p_turn;   -- it never answered. What was set aside for it stays counted.
  end if;
  if not v_settings.calls_on then return jsonb_build_object('error', 'closed'); end if;

  if p_session is not null then
    select * into v_session from public.coach_sessions
     where id = p_session and user_id = p_user and space_id = p_space and state = 'open' and created_at > now() - interval '30 days' for update;
    if not found then return jsonb_build_object('error', 'ended'); end if;
    if exists (select 1 from public.coach_turns where session_id = p_session and reply is null and created_at > clock_timestamp() - interval '30 seconds') then
      return jsonb_build_object('error', 'slow');
    end if;
    delete from public.coach_turns where session_id = p_session and reply is null;
    select count(*) into v_done from public.coach_turns where session_id = p_session;
    if v_done >= v_settings.max_turns then return jsonb_build_object('error', 'ended'); end if;
  else
    v_today := private.member_today(p_user);
    if p_month is null or p_month not in (date_trunc('month', v_today)::date, (date_trunc('month', v_today) + interval '1 month')::date) then
      raise exception 'bad_month' using errcode = '22023';
    end if;
    v_done := 0;
  end if;

  begin
    v_limit := 'slow';
    perform private.rate_limit_hit('coach_minute', p_user::text);
    v_limit := 'today';
    perform private.rate_limit_hit('coach_day', p_user::text);
  exception when sqlstate 'PT429' then
    return jsonb_build_object('error', v_limit);
  end;

  select coalesce(sum(coalesce(cost_micros, reserved_micros)), 0) into v_used from private.coach_calls
   where v_settings.budget_period = 'ever' or started_at >= date_trunc('month', now() at time zone 'UTC') at time zone 'UTC';
  if v_used + p_reserve > v_settings.budget_micros then return jsonb_build_object('error', 'resting'); end if;

  if p_session is null then
    update public.coach_sessions set state = 'ended', changed_at = now() where user_id = p_user and state = 'open';
    insert into public.coach_sessions (space_id, user_id, month, areas, goal_ids)
    values (p_space, p_user, p_month, coalesce(p_areas, '{}'),
            -- Only their own goals, in this group.
            coalesce((select array_agg(g.id) from public.goals g where g.id = any (p_goals) and g.owner_id = p_user and g.space_id = p_space), '{}'))
    returning * into v_session;
  end if;
  insert into private.coach_calls (model, reserved_micros) values (p_model, p_reserve) returning id into v_call;
  insert into public.coach_turns (id, session_id, space_id, user_id, said) values (p_turn, v_session.id, p_space, p_user, p_said);

  return jsonb_build_object('call', v_call, 'session_id', v_session.id, 'areas', to_jsonb(v_session.areas),
    'goals', coalesce((select jsonb_agg(g.title order by g.created_at) from public.goals g
                        where g.id = any (v_session.goal_ids) and g.owner_id = p_user and g.space_id = p_space), '[]'::jsonb),
    'before', coalesce((select jsonb_agg(jsonb_build_object('said', t.said, 'reply', t.reply) order by t.created_at)
                         from public.coach_turns t where t.session_id = v_session.id and t.reply is not null), '[]'::jsonb),
    -- How many actions they have now, or already have in the month being planned: prayers and one-day actions left out. The
    -- Worker turns it into "suggest at most one, two or three". The number itself is never sent to the model.
    'actions', (select greatest(count(*) filter (where t.effective_from <= private.member_today(p_user) and (t.effective_to is null or t.effective_to >= private.member_today(p_user))),
                                count(*) filter (where g.month = v_session.month))
                  from public.tasks t join public.goals g on g.id = t.goal_id
                 where t.owner_id = p_user and t.space_id = p_space and t.builtin is null and not t.one_off
                   and (t.effective_to is null or t.effective_to >= private.member_today(p_user))),
    'turns_left', v_settings.max_turns - v_done - 1);
end;
$$;

-- After a call, whatever happened. p_reply is empty when there's nothing to show: the message isn't counted and the member
-- can send it again. p_cost is empty when we couldn't read what it cost: what was set aside stays counted.
create function public.coach_turn_end(p_call uuid, p_turn uuid, p_reply jsonb, p_cost bigint, p_result text,
                                      p_input integer default null, p_output integer default null, p_cached integer default null, p_ms integer default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_turn public.coach_turns;
  v_done integer;
begin
  update private.coach_calls set ended_at = now(), cost_micros = p_cost, result = p_result, input_tokens = p_input,
         output_tokens = p_output, cached_tokens = p_cached, ms = p_ms
   where id = p_call and ended_at is null;
  if not found then raise exception 'no_such_call' using errcode = '22023'; end if;

  if p_reply is null then
    delete from public.coach_turns where id = p_turn and reply is null returning * into v_turn;
    delete from public.coach_sessions c where c.id = v_turn.session_id
       and not exists (select 1 from public.coach_turns t where t.session_id = c.id);
    return '{}'::jsonb;
  end if;

  -- They said they're under 18: the chats and the agreement go, and nothing they typed stays.
  if p_reply ->> 'kind' = 'minor' then
    select * into v_turn from public.coach_turns where id = p_turn and reply is null;
    if not found then return jsonb_build_object('error', 'ended'); end if;
    delete from public.coach_sessions where user_id = v_turn.user_id;
    update public.coach_consents set stopped_at = now(), young = true where user_id = v_turn.user_id and stopped_at is null;
    return jsonb_build_object('session_id', v_turn.session_id, 'turns_left', 0);
  end if;

  update public.coach_turns set reply = p_reply, said = case when p_reply ->> 'kind' = 'distress' then '' else said end
   where id = p_turn and reply is null returning * into v_turn;
  -- They stopped, or deleted their account, while the coach was answering.
  if not found then return jsonb_build_object('error', 'ended'); end if;
  update public.coach_sessions set changed_at = now(), state = case when p_reply ->> 'kind' = 'distress' then 'ended' else state end
   where id = v_turn.session_id;
  select count(*) into v_done from public.coach_turns where session_id = v_turn.session_id and reply is not null;
  return jsonb_build_object('session_id', v_turn.session_id, 'turns_left', greatest(0, (select max_turns from private.coach_settings) - v_done));
end;
$$;

-- For the Worker's health check: is it switched on? Nothing about anyone.
create function public.coach_ready()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object('calls_on', calls_on, 'consent_version', consent_version) from private.coach_settings
$$;

-- Every night -----------------------------------------------------------------------------------------------------------
-- Chats go after 30 days, and one that ended in distress after a day. The record of calls (no words, no names) after 13 months.
create function private.coach_nightly()
returns void
language plpgsql
security definer
set search_path = ''
set lock_timeout = '3s'
as $$
declare
  v_started timestamptz := clock_timestamp();
  v_gone bigint;
begin
  delete from public.coach_sessions c
   where c.created_at < now() - interval '30 days'
      or (c.changed_at < now() - interval '1 day' and exists
           (select 1 from public.coach_turns t where t.session_id = c.id and t.reply ->> 'kind' = 'distress'));
  get diagnostics v_gone = row_count;
  delete from public.coach_turns where reply is null and created_at < now() - interval '1 day';
  delete from private.coach_calls where started_at < now() - interval '13 months';
  perform public.record_job_run('wmt-coach-cleanup', v_started, true, null, v_gone);
exception when others then
  perform public.record_job_run('wmt-coach-cleanup', v_started, false, sqlstate, null);
end;
$$;
insert into private.job_expectations (job, max_age, calendar_hour, calendar_iso_days)
values ('wmt-coach-cleanup', interval '1 hour', '03:45', array[1,2,3,4,5,6,7]::smallint[]);
select cron.schedule('wmt-coach-cleanup', '45 3 * * *', 'select private.coach_nightly();');

-- Download my data ------------------------------------------------------------------------------------------------------
do $$
declare
  def text := pg_get_functiondef('public.export_my_data()'::regprocedure);
  old text := '      (''problem_reports'',       ''user_id = $1'')            -- Dec-58';
begin
  if (length(def) - length(replace(def, old, ''))) / length(old) <> 1 then
    raise exception 'COACH: export_my_data has changed; update this migration';
  end if;
  execute replace(def, old,
    '      (''coach_consents'',        ''user_id = $1''),           -- COACH: what they agreed to, and when' || chr(10) ||
    '      (''coach_sessions'',        ''user_id = $1''),' || chr(10) ||
    '      (''coach_turns'',           ''user_id = $1''),' || chr(10) || old);
end $$;

revoke execute on function private.coach_open_for(uuid), private.coach_full(), private.coach_shut(uuid), private.coach_nightly() from public, anon, authenticated, service_role;
revoke execute on function public.my_coach(), public.coach_agree(text, boolean), public.coach_stop(boolean), public.coach_finish(uuid, boolean) from public, anon;
grant execute on function public.my_coach(), public.coach_agree(text, boolean), public.coach_stop(boolean), public.coach_finish(uuid, boolean) to authenticated;
revoke execute on function public.coach_turn_begin(uuid, uuid, uuid, uuid, date, text[], uuid[], text, text, bigint),
  public.coach_turn_end(uuid, uuid, jsonb, bigint, text, integer, integer, integer, integer), public.coach_ready() from public, anon, authenticated;
grant execute on function public.coach_turn_begin(uuid, uuid, uuid, uuid, date, text[], uuid[], text, text, bigint),
  public.coach_turn_end(uuid, uuid, jsonb, bigint, text, integer, integer, integer, integer), public.coach_ready() to service_role;
