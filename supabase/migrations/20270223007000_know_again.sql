-- KNOW-AGAIN (Reviewer, #830 27 Dec 13:01 and 14:03): Know a surah's questions come back after 1, 3, 7 and 30 days. Private to
-- the member: no admin, buddy or family member reads it, nothing is sent and nothing counts for the day, coins, belts or the
-- report. Built switched off with Know a surah (VITE_KNOW_SURAH).
--   * private.surah_returns: one row a question the member has answered (the question is the first 16 hex of the sha256 of its
--     words, worked out on the phone; reworded words start fresh). No grants and no policy: only the two functions read it.
--   * record_surah_answers: a question seen for the first time comes back after 1 day, right or wrong. Only a question that's
--     due moves on when it's right (1 → 3 → 7 → 30 days, then done); the same quiz again before then, right, changes nothing,
--     so a second send from a bad network is harmless. A wrong answer starts again at 1 day, at any time. At most 30 answers a
--     call, each question once.
--   * my_surah_returns: every due key, oldest first (up to 50), and how many more may come back today: five a day, counted by
--     the day a question last came back (returned_on). The app shows the oldest it still has in its file, so a reworded or
--     removed question never takes a place.
--   * export_my_data includes the member's own rows (Download my data).
-- Undo: scripts/oneoff/2027-01-know-again-undo.sql.

create table private.surah_returns (
  space_id uuid not null references public.spaces (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  surah smallint not null check (surah between 1 and 114),
  question text not null check (question ~ '^[0-9a-f]{16}$'),
  -- 0 to 3: the next wait is 1, 3, 7 or 30 days. 4: done.
  step smallint not null default 0 check (step between 0 and 4),
  due_on date,
  returned_on date,
  answered_at timestamptz not null,
  primary key (space_id, user_id, surah, question),
  check ((step = 4) = (due_on is null))
);
revoke all on table private.surah_returns from public, anon, authenticated;
create index surah_returns_due on private.surah_returns (space_id, user_id, due_on) where due_on is not null;

create function public.record_surah_answers(p_space uuid, p_surah integer, p_answers jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := private.current_user_id();
  v_today date;
  v_now timestamptz := private.rules_now();
  v_waits int[] := array[1, 3, 7, 30];
  a record;
begin
  if v_user is null then raise exception 'not_signed_in' using errcode = '42501'; end if;
  if not private.is_member(p_space) then raise exception 'not_allowed' using errcode = '42501'; end if;
  if p_surah is null or p_surah not between 1 and 114 then raise exception 'bad_surah' using errcode = '22023'; end if;
  if jsonb_typeof(p_answers) is distinct from 'array' or jsonb_array_length(p_answers) not between 1 and 30 then
    raise exception 'bad_answers' using errcode = '22023';
  end if;
  if exists (select 1 from jsonb_array_elements(p_answers) e
              where jsonb_typeof(e) <> 'object' or jsonb_typeof(e -> 'right') is distinct from 'boolean'
                 or coalesce(e ->> 'question', '') !~ '^[0-9a-f]{16}$')
     or (select count(distinct e ->> 'question') from jsonb_array_elements(p_answers) e) <> jsonb_array_length(p_answers) then
    raise exception 'bad_answers' using errcode = '22023';
  end if;
  v_today := private.member_today(v_user);
  for a in select e ->> 'question' as question, (e ->> 'right')::boolean as ok from jsonb_array_elements(p_answers) e loop
    insert into private.surah_returns as r (space_id, user_id, surah, question, step, due_on, returned_on, answered_at)
    values (p_space, v_user, p_surah, a.question, 0, v_today + 1, null, v_now)
    on conflict (space_id, user_id, surah, question) do update set
      -- Wrong: back to 1 day, at any time. Right and due: on to the next wait (or done). Right and not due: nothing changes.
      step = case when not a.ok then 0
                  when r.due_on is not null and r.due_on <= v_today then r.step + 1
                  else r.step end,
      due_on = case when not a.ok then v_today + 1
                    when r.due_on is not null and r.due_on <= v_today
                      then case when r.step + 1 >= 4 then null else v_today + v_waits[r.step + 2] end
                    else r.due_on end,
      returned_on = case when r.due_on is not null and r.due_on <= v_today then v_today else r.returned_on end,
      answered_at = case when not a.ok or (r.due_on is not null and r.due_on <= v_today) then v_now else r.answered_at end;
  end loop;
  return public.my_surah_returns(p_space);
end;
$$;

create function public.my_surah_returns(p_space uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_user uuid := private.current_user_id();
  v_today date;
begin
  if v_user is null then raise exception 'not_signed_in' using errcode = '42501'; end if;
  if not private.is_member(p_space) then raise exception 'not_allowed' using errcode = '42501'; end if;
  v_today := private.member_today(v_user);
  return jsonb_build_object(
    'allowed', greatest(0, 5 - (select count(*) from private.surah_returns r
                                 where r.space_id = p_space and r.user_id = v_user and r.returned_on = v_today)),
    'due', coalesce((select jsonb_agg(jsonb_build_object('surah', x.surah, 'question', x.question) order by x.due_on, x.surah, x.question)
                       from (select r.surah, r.question, r.due_on from private.surah_returns r
                              where r.space_id = p_space and r.user_id = v_user and r.due_on <= v_today
                              order by r.due_on, r.surah, r.question limit 50) x), '[]'::jsonb));
end;
$$;

revoke all on function public.record_surah_answers(uuid, integer, jsonb), public.my_surah_returns(uuid) from public, anon;
grant execute on function public.record_surah_answers(uuid, integer, jsonb), public.my_surah_returns(uuid) to authenticated;

-- Download my data: the member's own rows.
do $$
declare
  f regprocedure := 'public.export_my_data()'::regprocedure;
  v_old text := pg_get_functiondef(f);
  v_mark text := $m$  v_out := v_out || jsonb_build_object('missed_day_undos', ($m$;
  v_new text;
begin
  v_new := replace(v_old, v_mark, $n$  -- KNOW-AGAIN: the questions that come back (Know a surah).
  v_out := v_out || jsonb_build_object('surah_returns', (
    select coalesce(jsonb_agg(jsonb_build_object('surah', r.surah, 'question', r.question, 'step', r.step, 'due_on', r.due_on,
                                                 'returned_on', r.returned_on, 'answered_at', r.answered_at) order by r.surah, r.question), '[]'::jsonb)
      from private.surah_returns r where r.user_id = v_user));
$n$ || v_mark);
  if v_new = v_old or (length(v_old) - length(replace(v_old, v_mark, ''))) / length(v_mark) <> 1 then
    raise exception 'KNOW-AGAIN: public.export_my_data has changed; update this migration';
  end if;
  execute v_new;
end $$;
