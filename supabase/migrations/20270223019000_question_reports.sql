-- QUESTION-REPORT (Reviewer, #830 23:05 and 29 Dec 09:32): "Something wrong with this question?" under every answered Know a
-- surah question, and a way for an admin to withdraw one question at once, without a release. Built switched off with Know a
-- surah (VITE_KNOW_SURAH).
--   * private.question_reports: one row a report. No grants and no policy: only the functions below read or write it. A
--     member has at most one open report a question (one nobody has looked at yet); a second says so and stores nothing.
--   * The database doesn't have the questions file. "A question the app knows" is checked here only by its shape: the surah
--     (1 to 114) and the key (the first 16 hex of the sha256 of its words, the same key as private.surah_returns). The admin
--     page shows only keys the app's file has, and passes over the rest.
--   * question_reports_for_admin: each open reported question once, with the count, the choices and the notes. Never who sent
--     them: a report is about the question, not the person (Reviewer 09:32). No member id leaves this function.
--   * question_looked_at ("Looked at, nothing wrong"): the open reports are marked looked at, so the question leaves the
--     list. A new report brings it back. The admin page also clears reports about keys the app's file no longer has (a
--     reworded or removed question), with the same function, so the waiting count never sticks (Reviewer c840, 1).
--   * At most 20 reports a member a day (their own day), 'limit' after that (Reviewer c840, 2).
--   * public.withdrawn_questions: readable by every member of the Space; changed only by withdraw_question and
--     restore_question (admins). The app leaves a withdrawn question out of every quiz, Practise, Today's five and Family
--     Qur'an night from the next time it reads the list. Withdrawing also marks its open reports looked at.
--   * admin_waiting counts the reported questions nobody has looked at ('questions'), so they aren't missed.
--   * export_my_data includes the member's own reports (Download my data). Deleting the account deletes them (on delete
--     cascade from profiles, as private.surah_returns).
-- No question is withdrawn by itself: only an admin does it.
-- Undo: scripts/oneoff/2027-01-question-reports-undo.sql.

create table private.question_reports (
  id bigint generated always as identity primary key,
  space_id uuid not null references public.spaces (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  surah smallint not null check (surah between 1 and 114),
  question text not null check (question ~ '^[0-9a-f]{16}$'),
  choice text not null check (choice in ('answer', 'unclear', 'other')),
  note text check (note is null or char_length(note) between 1 and 500),
  created_at timestamptz not null default now(),
  looked_at timestamptz,
  looked_by uuid references public.profiles (id) on delete set null
);
revoke all on table private.question_reports from public, anon, authenticated;
-- One open report a member a question.
create unique index question_reports_one_open on private.question_reports (space_id, user_id, question) where looked_at is null;
create index question_reports_open on private.question_reports (space_id, question) where looked_at is null;

create table public.withdrawn_questions (
  space_id uuid not null references public.spaces (id) on delete cascade,
  surah smallint not null check (surah between 1 and 114),
  question text not null check (question ~ '^[0-9a-f]{16}$'),
  withdrawn_at timestamptz not null default now(),
  primary key (space_id, question)
);
alter table public.withdrawn_questions enable row level security;
revoke all on table public.withdrawn_questions from public, anon, authenticated;
grant select on table public.withdrawn_questions to authenticated;
create policy withdrawn_questions_members_read on public.withdrawn_questions for select to authenticated
  using (private.is_member(space_id));

create function public.report_question(p_space uuid, p_surah integer, p_question text, p_choice text, p_note text default null)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := private.current_user_id();
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
  v_today date;
  v_rows int;
begin
  if v_user is null then raise exception 'not_signed_in' using errcode = '42501'; end if;
  if not private.is_member(p_space) then raise exception 'not_allowed' using errcode = '42501'; end if;
  if p_surah is null or p_surah not between 1 and 114 then raise exception 'bad_surah' using errcode = '22023'; end if;
  if coalesce(p_question, '') !~ '^[0-9a-f]{16}$' then raise exception 'bad_question' using errcode = '22023'; end if;
  if p_choice is null or p_choice not in ('answer', 'unclear', 'other') then raise exception 'bad_choice' using errcode = '22023'; end if;
  if char_length(v_note) > 500 then raise exception 'note_too_long' using errcode = '22023'; end if;
  -- c840, 2: the key is checked only by its shape, so a day's reports are limited. Their own day, as the returns are.
  v_today := private.member_today(v_user);
  if (select count(*) from private.question_reports r join public.profiles p on p.id = r.user_id
       where r.user_id = v_user and (r.created_at at time zone coalesce(p.time_zone, 'Africa/Lagos'))::date = v_today) >= 20 then
    return 'limit';
  end if;
  insert into private.question_reports (space_id, user_id, surah, question, choice, note)
  values (p_space, v_user, p_surah, p_question, p_choice, v_note)
  on conflict (space_id, user_id, question) where looked_at is null do nothing;
  get diagnostics v_rows = row_count;
  -- 'already': "You've told us about this one. Thank you." 'limit' (above): "That's 20 reports today. Thank you. You can send more tomorrow."
  return case when v_rows = 1 then 'sent' else 'already' end;
end;
$$;

create function public.question_reports_for_admin(p_space uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform private.require_admin(p_space);
  return (
    select coalesce(jsonb_agg(q order by q ->> 'last_at' desc), '[]'::jsonb)
      from (select jsonb_build_object(
                     'surah', min(r.surah), 'question', r.question, 'reports', count(*),
                     'answer', count(*) filter (where r.choice = 'answer'),
                     'unclear', count(*) filter (where r.choice = 'unclear'),
                     'other', count(*) filter (where r.choice = 'other'),
                     'notes', coalesce(jsonb_agg(r.note order by r.created_at) filter (where r.note is not null), '[]'::jsonb),
                     'first_at', min(r.created_at), 'last_at', max(r.created_at)) as q
              from private.question_reports r
             where r.space_id = p_space and r.looked_at is null
               and not exists (select 1 from public.withdrawn_questions w where w.space_id = p_space and w.question = r.question)
             group by r.question) x);
end;
$$;

create function public.question_looked_at(p_space uuid, p_question text)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_rows int;
begin
  perform private.require_admin(p_space);
  update private.question_reports set looked_at = now(), looked_by = private.current_user_id()
   where space_id = p_space and question = p_question and looked_at is null;
  get diagnostics v_rows = row_count;
  return v_rows;
end;
$$;

create function public.withdraw_question(p_space uuid, p_surah integer, p_question text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform private.require_admin(p_space);
  if p_surah is null or p_surah not between 1 and 114 then raise exception 'bad_surah' using errcode = '22023'; end if;
  if coalesce(p_question, '') !~ '^[0-9a-f]{16}$' then raise exception 'bad_question' using errcode = '22023'; end if;
  insert into public.withdrawn_questions (space_id, surah, question) values (p_space, p_surah, p_question)
  on conflict (space_id, question) do nothing;
  update private.question_reports set looked_at = now(), looked_by = private.current_user_id()
   where space_id = p_space and question = p_question and looked_at is null;
end;
$$;

create function public.restore_question(p_space uuid, p_question text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform private.require_admin(p_space);
  delete from public.withdrawn_questions where space_id = p_space and question = p_question;
end;
$$;

revoke all on function public.report_question(uuid, integer, text, text, text), public.question_reports_for_admin(uuid),
  public.question_looked_at(uuid, text), public.withdraw_question(uuid, integer, text), public.restore_question(uuid, text)
  from public, anon;
grant execute on function public.report_question(uuid, integer, text, text, text), public.question_reports_for_admin(uuid),
  public.question_looked_at(uuid, text), public.withdraw_question(uuid, integer, text), public.restore_question(uuid, text)
  to authenticated;

-- The admin home's waiting count: reported questions nobody has looked at. Patched in place, as KNOW-AGAIN patches
-- export_my_data, so the waiting updates that change admin_waiting keep their parts.
do $$
declare
  f regprocedure := 'private.admin_waiting(uuid, uuid)'::regprocedure;
  v_old text := pg_get_functiondef(f);
  v_mark text := $m$    'problems', ($m$;
  v_new text;
begin
  v_new := replace(v_old, v_mark, $n$    -- QUESTION-REPORT: Know a surah questions with a report nobody has looked at (not yet withdrawn).
    'questions', (select count(distinct r.question) from private.question_reports r
                   where r.space_id = p_space and r.looked_at is null
                     and not exists (select 1 from public.withdrawn_questions w where w.space_id = p_space and w.question = r.question)),
$n$ || v_mark);
  if v_new = v_old or (length(v_old) - length(replace(v_old, v_mark, ''))) / length(v_mark) <> 1 then
    raise exception 'QUESTION-REPORT: private.admin_waiting has changed; update this migration';
  end if;
  execute v_new;
end $$;

-- Download my data: the member's own reports. At the end, so the sections other updates add before 'missed_day_undos' (and
-- their undo files, which cut up to it) are untouched.
do $$
declare
  f regprocedure := 'public.export_my_data()'::regprocedure;
  v_old text := pg_get_functiondef(f);
  v_mark text := E'  return v_out;\nend;';
  v_new text;
begin
  v_new := replace(v_old, v_mark, $n$  -- QUESTION-REPORT: what the member told us about Know a surah questions.
  v_out := v_out || jsonb_build_object('question_reports', (
    select coalesce(jsonb_agg(jsonb_build_object('surah', r.surah, 'question', r.question, 'choice', r.choice, 'note', r.note,
                                                 'reported_at', r.created_at, 'looked_at', r.looked_at) order by r.created_at), '[]'::jsonb)
      from private.question_reports r where r.user_id = v_user));
$n$ || v_mark);
  if v_new = v_old or (length(v_old) - length(replace(v_old, v_mark, ''))) / length(v_mark) <> 1 then
    raise exception 'QUESTION-REPORT: public.export_my_data has changed; update this migration';
  end if;
  execute v_new;
end $$;
