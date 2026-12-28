-- COACH-REPORT: "This answer isn't right" (docs/engineering/coach-plan.md). A member can tell the group's owner that one of the
-- coach's answers was wrong. Off for everyone until the platform flag `coach_report` is on.
--   * We keep the reason, their line, the day and the app's version. The coach's answer is there only when they ticked to send it.
--     What they typed to the coach is never copied here.
--   * Only the owner reads them, through a function that never says who sent one. Admins can't.
--   * They go after 30 days, when the member stops the coach, and with the account.
-- It can go in again after its undo (scripts/oneoff/2026-12-30-coach-reports-undo.sql), which leaves the table and its rows.
select private.allow_feature_flag('coach_report', 'COACH-REPORT: off until Muheez lets members report an answer');
insert into private.rate_limit_rules (name, max_hits, period_seconds, note) values
  ('coach_report', 10, 86400, 'COACH-REPORT: answers reported, per member per day') on conflict (name) do nothing;

create table if not exists public.coach_reports (
  id           uuid primary key default gen_random_uuid(),
  space_id     uuid not null references public.spaces (id) on delete cascade,
  -- For deleting and Download my data only. The owner's screen is never given it.
  user_id      uuid not null references public.profiles (id) on delete cascade,
  -- One report for each answer: sending again changes it. Empty once the chat is gone.
  turn_id      uuid unique references public.coach_turns (id) on delete set null,
  reason       text not null check (reason in ('wrong', 'unkind', 'religion', 'other')),
  line         text check (char_length(btrim(line)) between 1 and 200),
  answer       text check (char_length(btrim(answer)) between 1 and 6000),
  app_version  text check (char_length(app_version) between 1 and 64),
  created_at   timestamptz not null default now(),
  handled_at   timestamptz
);
create index if not exists coach_reports_space on public.coach_reports (space_id, created_at desc);
create index if not exists coach_reports_user on public.coach_reports (user_id);
alter table public.coach_reports enable row level security;
revoke all on public.coach_reports from public, anon, authenticated, service_role;
grant select on public.coach_reports to authenticated;
drop policy if exists coach_reports_own on public.coach_reports;
create policy coach_reports_own on public.coach_reports for select to authenticated using (user_id = (select private.current_user_id()));
-- Going in again: nothing took these away while it was undone. They go now for anyone who stopped the coach since they sent them.
-- (A new version of the agreement also closes the old one, at the moment the new one opens. That isn't stopping.)
delete from public.coach_reports r
 where exists (select 1 from public.coach_consents c
                where c.user_id = r.user_id and c.stopped_at >= r.created_at
                  and not exists (select 1 from public.coach_consents n where n.user_id = c.user_id and n.id <> c.id and n.agreed_at = c.stopped_at));

-- What the Worker asks for (service role only) ------------------------------------------------------------------------
-- The coach's own answer, if it's this member's and it's one the model wrote. It doesn't need the calls to be on, or any budget.
create function private.coach_report_reply(p_user uuid, p_space uuid, p_turn uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select t.reply from public.coach_turns t
   where t.id = p_turn and t.user_id = p_user and t.space_id = p_space and t.reply ->> 'kind' in ('ask', 'plan')
     and private.coach_open_for(p_user) and not private.coach_shut(p_user)
     and exists (select 1 from public.coach_consents c where c.user_id = p_user and c.stopped_at is null)
     and exists (select 1 from public.memberships m where m.user_id = p_user and m.space_id = p_space and m.status = 'active')
     and public.feature_enabled('coach', p_space) and public.feature_enabled('coach_report', p_space)
$$;

-- So the Worker copies the answer from their chat, and nobody can make up words for the coach.
create function public.coach_report_answer(p_user uuid, p_space uuid, p_turn uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((select jsonb_build_object('reply', r) from private.coach_report_reply(p_user, p_space, p_turn) r where r is not null), '{"error":"gone"}'::jsonb)
$$;

create function public.coach_report_save(p_user uuid, p_space uuid, p_turn uuid, p_reason text, p_line text, p_answer text, p_version text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
begin
  if private.coach_report_reply(p_user, p_space, p_turn) is null then return '{"error":"gone"}'::jsonb; end if;
  begin
    perform private.rate_limit_hit('coach_report', p_user::text);
  exception when sqlstate 'PT429' then
    return '{"error":"today"}'::jsonb;
  end;
  insert into public.coach_reports as r (space_id, user_id, turn_id, reason, line, answer, app_version)
  values (p_space, p_user, p_turn, p_reason, nullif(btrim(p_line), ''), nullif(btrim(p_answer), ''), nullif(left(btrim(p_version), 64), ''))
  on conflict (turn_id) do update set reason = excluded.reason, line = excluded.line, answer = excluded.answer, app_version = excluded.app_version,
    created_at = now(), handled_at = null;
  return '{"sent":true}'::jsonb;
end;
$$;

-- For the owner -----------------------------------------------------------------------------------------------------------
create function private.coach_report_owner(p_space uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from public.memberships m
                  where m.space_id = p_space and m.user_id = private.current_user_id() and m.role = 'owner' and m.status = 'active')
     and public.feature_enabled('coach_report', p_space)
$$;

-- The day, not the time, and no name, id or chat: nothing here says who sent it.
create function public.coach_reports_for_owner(p_space uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not private.coach_report_owner(p_space) then raise exception 'only the owner can read these' using errcode = '42501'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id', x.id, 'reason', x.reason, 'line', x.line, 'answer', x.answer, 'version', x.app_version,
                                                       'day', (x.created_at at time zone 'Africa/Lagos')::date, 'handled', x.handled_at is not null)
                                    order by x.handled_at is not null, x.created_at desc)
                     from (select * from public.coach_reports r where r.space_id = p_space
                            order by r.handled_at is not null, r.created_at desc limit 200) x), '[]'::jsonb);
end;
$$;

create function public.coach_report_handled(p_id uuid, p_handled boolean default true)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare v_space uuid;
begin
  select space_id into v_space from public.coach_reports where id = p_id;
  if v_space is null or not private.coach_report_owner(v_space) then raise exception 'only the owner can do this' using errcode = '42501'; end if;
  update public.coach_reports set handled_at = case when p_handled then coalesce(handled_at, now()) end where id = p_id;
end;
$$;

revoke execute on function private.coach_report_reply(uuid, uuid, uuid), private.coach_report_owner(uuid) from public, anon, authenticated, service_role;
revoke execute on function public.coach_report_answer(uuid, uuid, uuid), public.coach_report_save(uuid, uuid, uuid, text, text, text, text) from public, anon, authenticated;
grant execute on function public.coach_report_answer(uuid, uuid, uuid), public.coach_report_save(uuid, uuid, uuid, text, text, text, text) to service_role;
revoke execute on function public.coach_reports_for_owner(uuid), public.coach_report_handled(uuid, boolean) from public, anon, service_role;
grant execute on function public.coach_reports_for_owner(uuid), public.coach_report_handled(uuid, boolean) to authenticated;

-- The functions that are there already, changed in place ------------------------------------------------------------------
create function pg_temp.patch(p_function regprocedure, p_old text, p_new text) returns void language plpgsql as $patch$
declare def text := pg_get_functiondef(p_function);
begin
  if (length(def) - length(replace(def, p_old, ''))) / length(p_old) <> 1 then raise exception 'COACH-REPORT: % has changed; update this migration', p_function; end if;
  execute replace(def, p_old, p_new);
end;
$patch$;

-- my_coach() says whether it's offered, also to somebody who hasn't agreed yet, so it's there in their first chat. The key isn't there
-- at all while the flag is off.
select pg_temp.patch('public.my_coach()', 'return jsonb_build_object(''open'',',
  'return case when private.coach_open_for(v_user) and exists (select 1 from public.memberships m where m.user_id = v_user and m.status = ''active'' and public.feature_enabled(''coach_report'', m.space_id))' || chr(10) ||
  '              then ''{"report":true}''::jsonb else ''{}''::jsonb end ||' || chr(10) || '         jsonb_build_object(''open'',');

-- Stop, and somebody who says they're under 18: their reports go with their chats.
select pg_temp.patch('public.coach_stop(boolean)', 'delete from public.coach_sessions where user_id = v_user;',
  'delete from public.coach_reports where user_id = v_user;' || chr(10) || '  delete from public.coach_sessions where user_id = v_user;');
select pg_temp.patch('public.coach_turn_end(uuid, uuid, jsonb, bigint, text, integer, integer, integer, integer)', 'delete from public.coach_sessions where user_id = v_turn.user_id;',
  'delete from public.coach_reports where user_id = v_turn.user_id;' || chr(10) || '    delete from public.coach_sessions where user_id = v_turn.user_id;');

-- Thirty days, as for chats.
select pg_temp.patch('private.coach_nightly()', 'delete from private.coach_calls where started_at < now() - interval ''13 months'';',
  'delete from private.coach_calls where started_at < now() - interval ''13 months'';' || chr(10) || '  delete from public.coach_reports where created_at < now() - interval ''30 days'';');

select pg_temp.patch('public.export_my_data()', '      (''coach_turns'',           ''user_id = $1''),',
  '      (''coach_turns'',           ''user_id = $1''),' || chr(10) || '      (''coach_reports'',         ''user_id = $1''),           -- COACH-REPORT');

-- The number beside Problems on the owner's Admin page counts these too. An admin's stays as it was.
select pg_temp.patch('private.admin_waiting(uuid, uuid)', 'where r.space_id = p_space and r.handled_at is null),',
  'where r.space_id = p_space and r.handled_at is null)' || chr(10) ||
  '              + case when (select owner from who) and public.feature_enabled(''coach_report'', p_space)' || chr(10) ||
  '                     then (select count(*) from public.coach_reports c where c.space_id = p_space and c.handled_at is null) else 0 end,');
drop function pg_temp.patch(regprocedure, text, text);
