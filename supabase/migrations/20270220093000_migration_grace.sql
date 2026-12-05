-- MG-01: pardons, comeback plans and support plans (docs/migration-map.md, rows for D-06).
--   - Pardon requests move with their status as the old app decided it (granted when the yes votes
--     of its reviewers reached a strict majority, floor(n/2) + 1; rejected when decided otherwise;
--     open when not decided) and their votes, for history. They go in BEFORE history is closed,
--     so a day the old app pardoned closes as 'pardoned' in v2, not missed (no broken streak).
--     The sponsor's coins are already in the old coin history (moved by slice 2), so nothing is
--     settled again. v2 keeps no reason text on a request; the old reasons stay in the export.
--     Open requests are decided by v2's own panel (pardon_reviewers, DEC-18).
--   - Comeback plans: the ones still running at the cutover, onto that month's v2 actions.
--   - Support plans: the old PIP plans still active, with their lead as the mentor.
-- migration.run_history now runs this first (the previous wrapper is kept, renamed).

create table migration.old_pardon_requests (id uuid primary key, user_id uuid not null, date date not null, reason text,
                                            requested_by uuid, sponsor_user_id uuid, decision_processed_at timestamptz,
                                            created_at timestamptz);
create table migration.old_pardon_reviewers (request_id uuid not null, user_id uuid not null, primary key (request_id, user_id));
create table migration.old_pardon_votes (request_id uuid not null, user_id uuid not null, vote text not null,
                                         primary key (request_id, user_id));
create table migration.old_comeback_plans (id uuid primary key, user_id uuid not null, goal_ids uuid[] not null,
                                           starts_on date not null, ends_on date not null, status text not null);
create table migration.old_pip_plans (id uuid primary key, member_id uuid not null, start_date date not null,
                                      assigned_lead_id uuid, status text not null, created_at timestamptz);

create function migration.run_grace(p_email text default null, p_cutover date default null)
returns jsonb
language plpgsql
set search_path = ''
as $$
declare
  v_space uuid := (select id from public.spaces where slug = 'wmt');
  v_cutover date := coalesce(p_cutover, (private.rules_now() at time zone 'Africa/Lagos')::date);
  v_pardons integer := 0;
  v_votes integer := 0;
  v_comebacks integer := 0;
  v_plans integer := 0;
  v_n integer;
  r record;
  v_id uuid;
  v_tasks uuid[];
begin
  -- Pardon requests, with the old outcome.
  for r in
    select p.*, migration.new_id('users', p.user_id::text) as uid,
           migration.new_id('users', coalesce(p.sponsor_user_id, p.requested_by)::text) as by_uid,
           (select count(*) from migration.old_pardon_reviewers rv where rv.request_id = p.id) as panel,
           (select count(*) from migration.old_pardon_reviewers rv
              join migration.old_pardon_votes v on v.request_id = rv.request_id and v.user_id = rv.user_id and v.vote = 'yes'
             where rv.request_id = p.id) as yes
      from migration.old_pardon_requests p
      join migration.old_users u on u.id = p.user_id
     where (p_email is null or lower(u.email) = lower(p_email))
       and migration.new_id('users', p.user_id::text) is not null
  loop
    v_id := null;
    continue when migration.new_id('pardon_requests', r.id::text) is not null;
    insert into public.pardon_requests (space_id, member_id, day, requested_by, status, created_at, decided_at)
    values (v_space, r.uid, r.date, r.by_uid,
            case when r.decision_processed_at is null then 'open'
                 when r.yes >= greatest(1, floor(r.panel / 2.0)::integer + 1) then 'granted'
                 else 'rejected' end,
            coalesce(r.created_at, now()), r.decision_processed_at)
    on conflict (space_id, member_id, day) do nothing
    returning id into v_id;
    if v_id is null then
      perform migration.report('pardon_day_taken', 'pardon_requests', r.id::text, jsonb_build_object('day', r.date));
      continue;
    end if;
    perform migration.remember('pardon_requests', r.id::text, v_id);
    v_pardons := v_pardons + 1;
    -- The votes, for history (a reviewer without a v2 account is reported, not guessed).
    insert into public.pardon_votes (request_id, space_id, reviewer_id, yes, created_at)
    select v_id, v_space, migration.new_id('users', v.user_id::text), v.vote = 'yes', now()
      from migration.old_pardon_votes v
     where v.request_id = r.id and migration.new_id('users', v.user_id::text) is not null
    on conflict do nothing;
    get diagnostics v_n = row_count;
    v_votes := v_votes + v_n;
  end loop;

  -- Comeback plans still running at the cutover, onto that month's moved actions.
  for r in
    select c.*, migration.new_id('users', c.user_id::text) as uid
      from migration.old_comeback_plans c
      join migration.old_users u on u.id = c.user_id
     where c.status = 'active' and c.ends_on >= v_cutover
       and (p_email is null or lower(u.email) = lower(p_email))
       and migration.new_id('users', c.user_id::text) is not null
  loop
    continue when migration.new_id('comeback_plans', r.id::text) is not null;
    select array_agg(t) into v_tasks from (
      select migration.new_id('tasks', g || ':' || date_trunc('month', r.starts_on)::date) as t from unnest(r.goal_ids) g
    ) x where t is not null;
    if coalesce(cardinality(v_tasks), 0) = 0 then
      perform migration.report('comeback_without_actions', 'comeback_plans', r.id::text, jsonb_build_object('starts_on', r.starts_on));
      continue;
    end if;
    insert into public.comeback_plans (space_id, user_id, start_day, end_day, task_ids)
    values (v_space, r.uid, r.starts_on, r.starts_on + 2, v_tasks[1:3])
    returning id into v_id;
    perform migration.remember('comeback_plans', r.id::text, v_id);
    v_comebacks := v_comebacks + 1;
  end loop;

  -- Support plans: PIP plans still active, with their lead as mentor.
  for r in
    select p.*, migration.new_id('users', p.member_id::text) as uid, migration.new_id('users', p.assigned_lead_id::text) as mentor
      from migration.old_pip_plans p
      join migration.old_users u on u.id = p.member_id
     where p.status = 'active' and (p_email is null or lower(u.email) = lower(p_email))
       and migration.new_id('users', p.member_id::text) is not null
  loop
    continue when migration.new_id('support_plans', r.id::text) is not null;
    if r.assigned_lead_id is not null and r.mentor is null then
      perform migration.report('support_mentor_not_moved', 'pip_plans', r.id::text, '{}'::jsonb);
    end if;
    insert into public.support_plans (space_id, user_id, mentor_id, started_on, created_at)
    values (v_space, r.uid, r.mentor, r.start_date, coalesce(r.created_at, now()))
    returning id into v_id;
    perform migration.remember('support_plans', r.id::text, v_id);
    v_plans := v_plans + 1;
  end loop;

  return jsonb_build_object('pardons', v_pardons, 'pardon_votes', v_votes, 'comeback_plans', v_comebacks, 'support_plans', v_plans);
end;
$$;

-- run_history: pardons and plans first, then everything it did before (Dec-45's wrapper, renamed).
alter function migration.run_history(text, date) rename to run_history_kept_belts;
create function migration.run_history(p_email text default null, p_cutover date default null)
returns jsonb
language plpgsql
set search_path = ''
as $$
declare
  g jsonb;
begin
  perform set_config('wmt.migrating', 'on', true);
  g := migration.run_grace(p_email, p_cutover);
  perform set_config('wmt.migrating', 'off', true);
  return migration.run_history_kept_belts(p_email, p_cutover) || g;
end;
$$;

revoke execute on function migration.run_grace(text, date), migration.run_history(text, date),
  migration.run_history_kept_belts(text, date) from public, anon, authenticated;
