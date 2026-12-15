-- MG-04: "Move me to the new app", one member at a time, on her own request.
--
-- A WMT member taps the button (public.request_move); one request is queued. The mover (the
-- move-me workflow, production only with Muheez's yes) claims it (public.claim_move_requests),
-- exports the old app read-only and calls migration.move_one for it. In one transaction that runs
-- MG-01's steps for her alone and MG-02's totals check scoped to her: if any gated check doesn't
-- match, everything rolls back and she stays on the old app (kept_on_old_app, with the names of
-- the checks, no data). If all match, she's moved and her old account is marked read-only on the
-- v2 side (public.old_app_accounts). Nothing is ever written to the old app.
--
-- Until #404 merges, a member moved before the cutover day is never run again (the moved_before
-- rule): her request is closed as moved without re-running her history.

-- The button is behind a per-Space flag (F-13), off by default: Muheez turns it on for WMT when
-- he starts moves (set_feature_flag(space, 'move_me', true, reason)).
alter table public.platform_flags drop constraint platform_flags_key_check,
  add constraint platform_flags_key_check check (key in ('payments_checkout', 'file_uploads', 'move_me'));
alter table public.feature_flags drop constraint feature_flags_key_check,
  add constraint feature_flags_key_check check (key in ('payments_checkout', 'file_uploads', 'move_me'));
insert into public.platform_flags (key, enabled, reason)
values ('move_me', false, 'MG-04: off until Muheez starts the opt-in moves')
on conflict (key) do nothing;

create table public.old_app_accounts (
  user_id uuid primary key references public.profiles (id) on delete cascade,
  read_only_at timestamptz not null default now(),
  source text not null check (source in ('move_me', 'beta', 'switch'))
);
alter table public.old_app_accounts enable row level security;
revoke all on public.old_app_accounts from anon, authenticated;
grant select on public.old_app_accounts to authenticated;
create policy old_app_accounts_select on public.old_app_accounts for select to authenticated
  using (user_id = (select private.current_user_id()));

create table public.move_requests (
  id uuid primary key default gen_random_uuid(),
  space_id uuid not null references public.spaces (id) on delete cascade,
  user_id uuid references public.profiles (id) on delete set null,
  status text not null default 'queued'
    check (status in ('queued', 'moving', 'moved', 'kept_on_old_app', 'no_old_account')),
  requested_at timestamptz not null default now(),
  started_at timestamptz,
  finished_at timestamptz,
  failed_checks text[] not null default '{}',
  attempts smallint not null default 0 check (attempts between 0 and 10)
);
create unique index move_requests_one_open on public.move_requests (space_id, user_id) where status in ('queued', 'moving');
create index move_requests_queue on public.move_requests (requested_at) where status in ('queued', 'moving');
alter table public.move_requests enable row level security;
revoke all on public.move_requests from anon, authenticated;
grant select on public.move_requests to authenticated;
create policy move_requests_select on public.move_requests for select to authenticated
  using (user_id = (select private.current_user_id()) or private.has_role(space_id, '{owner,admin}'));

-- The member's tap. Asking again returns the open request; after "kept on the old app" she can
-- ask again the next day.
create function public.request_move(p_space uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := private.current_user_id();
  r public.move_requests;
begin
  if v_user is null or not private.is_member(p_space) then raise exception 'not_allowed' using errcode = '42501'; end if;
  -- The old app was WMT's alone.
  if not exists (select 1 from public.spaces where id = p_space and slug = 'wmt') then
    raise exception 'not_available' using errcode = 'P0001';
  end if;
  if not public.feature_enabled('move_me', p_space) then
    raise exception 'not_open' using errcode = 'P0001';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('wmt.move_request:' || v_user, 0));
  if exists (select 1 from public.old_app_accounts where user_id = v_user)
     or exists (select 1 from migration.id_map where old_table = 'users' and new_id = v_user) then
    return jsonb_build_object('status', 'moved');
  end if;
  select * into r from public.move_requests where space_id = p_space and user_id = v_user order by requested_at desc limit 1;
  if r.id is not null and (r.status in ('queued', 'moving')
                           or (r.status in ('kept_on_old_app', 'no_old_account') and r.finished_at > now() - interval '1 day')) then
    return jsonb_build_object('request_id', r.id, 'status', r.status);
  end if;
  insert into public.move_requests (space_id, user_id) values (p_space, v_user) returning * into r;
  insert into public.audit_log (space_id, actor_id, action, target_table, target_id, details)
  values (p_space, v_user, 'migration.move_requested', 'move_requests', r.id, '{}'::jsonb);
  return jsonb_build_object('request_id', r.id, 'status', r.status);
end;
$$;
revoke execute on function public.request_move(uuid) from public, anon;
grant execute on function public.request_move(uuid) to authenticated;

-- The mover claims queued requests (and ones left "moving" for over 30 minutes). Ids only.
create function public.claim_move_requests(p_limit integer default 1)
returns setof uuid
language sql
security definer
set search_path = ''
as $$
  update public.move_requests r
     set status = 'moving', started_at = now(), attempts = r.attempts + 1
   where r.id in (select q.id from public.move_requests q
                   where (q.status = 'queued' or (q.status = 'moving' and q.started_at < now() - interval '30 minutes'))
                     and q.attempts < 10
                   order by q.requested_at
                   limit greatest(1, least(p_limit, 5))
                   for update skip locked)
  returning r.id;
$$;
revoke execute on function public.claim_move_requests(integer) from public, anon, authenticated;
grant execute on function public.claim_move_requests(integer) to service_role;

-- One member's move, all or nothing. Run by the operator's role (never a member or the service key).
create function migration.move_one(p_request uuid, p_cutover date)
returns jsonb
language plpgsql
set search_path = ''
as $$
declare
  r public.move_requests;
  v_email text;
  v_old uuid;
  v_moved_at timestamptz;
  v_bad text[];
  v_err text;
begin
  select * into r from public.move_requests where id = p_request for update;
  if r.id is null or r.status <> 'moving' then
    return jsonb_build_object('status', coalesce(r.status, 'unknown'));
  end if;
  select u.email into v_email from auth.users u where u.id = r.user_id;
  select o.id into v_old from migration.old_users o where v_email is not null and lower(o.email) = lower(v_email);
  if v_old is null then
    update public.move_requests set status = 'no_old_account', finished_at = now() where id = r.id;
    insert into public.audit_log (space_id, actor_id, action, target_table, target_id, details)
    values (r.space_id, null, 'migration.no_old_account', 'move_requests', r.id, '{}'::jsonb);
    return jsonb_build_object('status', 'no_old_account');
  end if;

  -- moved_before (until #404): moved on an earlier day than the cutover, so never run again.
  select m.moved_at into v_moved_at from migration.id_map m where m.old_table = 'users' and m.old_id = v_old::text;
  if v_moved_at is not null and (v_moved_at at time zone 'Africa/Lagos')::date < p_cutover then
    update public.move_requests set status = 'moved', finished_at = now() where id = r.id;
    insert into public.old_app_accounts (user_id, source) values (r.user_id, 'move_me') on conflict (user_id) do nothing;
    insert into public.audit_log (space_id, actor_id, action, target_table, target_id, details)
    values (r.space_id, null, 'migration.moved', 'move_requests', r.id, jsonb_build_object('already_moved', true));
    return jsonb_build_object('status', 'moved', 'already_moved', true);
  end if;

  begin
    perform migration.run(v_email);
    perform migration.run_history(v_email, p_cutover);
    perform migration.run_records(v_email, p_cutover);
    select array_agg(t.check_name order by t.check_name) into v_bad
      from migration.compare_totals(array[v_old]) t where t.gated and not t.ok;
    if v_bad is not null then
      raise exception 'mg04_totals_differ' using errcode = 'P0001';
    end if;
  exception when others then
    -- Everything the move did is rolled back; she stays on the old app.
    v_err := case when sqlerrm = 'mg04_totals_differ' then null else sqlstate end;
    update public.move_requests
       set status = 'kept_on_old_app', finished_at = now(),
           failed_checks = coalesce(v_bad, array['error ' || coalesce(v_err, '?')])
     where id = r.id;
    insert into public.audit_log (space_id, actor_id, action, target_table, target_id, details)
    values (r.space_id, null, 'migration.kept_on_old_app', 'move_requests', r.id,
            jsonb_build_object('failed_checks', coalesce(v_bad, array['error ' || coalesce(v_err, '?')])));
    return jsonb_build_object('status', 'kept_on_old_app', 'failed_checks', coalesce(v_bad, array['error ' || coalesce(v_err, '?')]));
  end;

  update public.move_requests set status = 'moved', finished_at = now() where id = r.id;
  insert into public.old_app_accounts (user_id, source) values (r.user_id, 'move_me') on conflict (user_id) do nothing;
  insert into public.audit_log (space_id, actor_id, action, target_table, target_id, details)
  values (r.space_id, null, 'migration.moved', 'move_requests', r.id, jsonb_build_object('cutover', p_cutover));
  return jsonb_build_object('status', 'moved');
end;
$$;
revoke execute on function migration.move_one(uuid, date) from public;
