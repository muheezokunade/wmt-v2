-- Dec-58: "Report a problem" (You → Settings), for the beta's "no blocking bug" (MG-03). A member
-- writes a short message; the app adds the screen they came from, its version and the time. Only the
-- member's own account is linked: no device, browser or location details. The Space's owner and admins
-- read them in Admin → Problems and mark them handled (audited).
create table public.problem_reports (
  id           uuid primary key default gen_random_uuid(),
  space_id     uuid not null references public.spaces (id) on delete cascade,
  user_id      uuid not null references public.profiles (id) on delete cascade,
  message      text not null check (char_length(btrim(message)) between 3 and 1000),
  screen       text check (char_length(screen) <= 200),
  app_version  text check (char_length(app_version) <= 64),
  created_at   timestamptz not null default now(),
  handled_at   timestamptz,
  handled_by   uuid references public.profiles (id) on delete set null
);
create index problem_reports_space_idx on public.problem_reports (space_id, created_at desc);

alter table public.problem_reports enable row level security;
revoke all on public.problem_reports from public, anon, authenticated;
grant select on public.problem_reports to authenticated;
-- The member sees their own; the owner and admins see the Space's.
create policy problem_reports_select on public.problem_reports for select to authenticated
  using (user_id = (select private.current_user_id()) or private.has_role(space_id, '{owner,admin}'));

create function public.report_problem(p_space uuid, p_message text, p_screen text default null, p_version text default null)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := private.current_user_id();
  v_id uuid;
begin
  if v_user is null or not private.is_member(p_space) then
    raise exception 'not a member of this space' using errcode = '42501';
  end if;
  if char_length(btrim(coalesce(p_message, ''))) < 3 then
    raise exception 'write a few words about the problem' using errcode = '22023';
  end if;
  -- A slip of the thumb can send twice; 10 a day is plenty for real problems.
  if (select count(*) from public.problem_reports
       where user_id = v_user and space_id = p_space and created_at > private.rules_now() - interval '1 day') >= 10 then
    raise exception 'too many reports today' using errcode = 'P0001';
  end if;
  insert into public.problem_reports (space_id, user_id, message, screen, app_version, created_at)
  values (p_space, v_user, left(btrim(p_message), 1000), nullif(left(btrim(coalesce(p_screen, '')), 200), ''),
          nullif(left(btrim(coalesce(p_version, '')), 64), ''), private.rules_now())
  returning id into v_id;
  return v_id;
end;
$$;

create function public.handle_problem_report(p_id uuid, p_handled boolean default true)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := private.current_user_id();
  r public.problem_reports;
begin
  select * into r from public.problem_reports where id = p_id for update;
  if r.id is null or not private.has_role(r.space_id, '{owner,admin}') then
    raise exception 'only the Space owner and admins can do this' using errcode = '42501';
  end if;
  update public.problem_reports
     set handled_at = case when p_handled then coalesce(handled_at, private.rules_now()) end,
         handled_by = case when p_handled then coalesce(handled_by, v_user) end
   where id = p_id;
  insert into public.audit_log (space_id, actor_id, action, target_table, target_id, details)
  values (r.space_id, v_user, case when p_handled then 'problem_report.handled' else 'problem_report.reopened' end,
          'problem_reports', r.id, '{}'::jsonb);
end;
$$;

revoke execute on function public.report_problem(uuid, text, text, text), public.handle_problem_report(uuid, boolean)
  from public, anon;
grant execute on function public.report_problem(uuid, text, text, text), public.handle_problem_report(uuid, boolean)
  to authenticated;
