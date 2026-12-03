-- D-04: Close your day, the evening muhasabah (07 App Spec C4; canvas "Today › Close your day").
--
-- About a minute at the end of the day: how was today (Hard, Low, Okay, Good, Great), one thing
-- you're grateful for, your reflection (written, or a voice note of up to 60 seconds) with a
-- rotating muhasabah prompt, a look at tomorrow's first actions, and an optional share with your
-- Buddy Family. One entry per member per day; saving again updates it. The app saves offline and
-- syncs (a client id makes retries safe), for up to 14 days after the day, like late ticks (DEC-22).
--
-- Private by default and never visible to admins (C4): only the member, and their Buddy Family
-- when they share that entry. A gratitude streak counts days in a row with a gratitude line.

-- Voice reflections are their own kind of file (kept 90 days unless starred, like other notes).
alter table public.files drop constraint files_kind_check;
alter table public.files add constraint files_kind_check
  check (kind in ('reflection_note', 'buddy_note', 'post_voice_note', 'donation_proof', 'journal_note'));

create table public.journal_entries (
  id                 uuid primary key default gen_random_uuid(),
  space_id           uuid not null references public.spaces (id) on delete cascade,
  user_id            uuid not null references public.profiles (id) on delete cascade,
  day                date not null,
  mood               smallint check (mood between 1 and 5),          -- 1 Hard, 2 Low, 3 Okay, 4 Good, 5 Great
  gratitude          text check (char_length(gratitude) <= 200),
  reflection         text check (char_length(reflection) <= 2000),
  voice_file_id      uuid references public.files (id) on delete set null,
  prompt             text check (char_length(prompt) <= 200),
  share_with_family  boolean not null default false,
  client_id          uuid not null unique,                            -- the app's id: a retried save never duplicates
  closed_at          timestamptz not null default now(),
  updated_at         timestamptz not null default now(),
  constraint journal_entries_one_a_day unique (space_id, user_id, day)
);
create trigger journal_entries_updated_at before update on public.journal_entries
  for each row execute function private.set_updated_at();

-- Days in a row, up to the latest entry, with a gratitude line (C4).
create function private.gratitude_streak(p_space uuid, p_user uuid)
returns integer
language sql
stable
security definer
set search_path = ''
as $$
  with days as (
    select day, day - (row_number() over (order by day))::int as run
      from public.journal_entries
     where space_id = p_space and user_id = p_user and coalesce(btrim(gratitude), '') <> ''
  ),
  latest as (select run from days order by day desc limit 1)
  select coalesce((select count(*)::int from days where run = (select run from latest)), 0)
$$;

-- Saves (or updates) the member's entry for a day. p: { space_id, day, client_id, mood?,
-- gratitude?, reflection?, voice_file_id?, prompt?, share_with_family? }. Returns the gratitude
-- streak after saving.
create function public.save_journal_entry(p jsonb)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := private.current_user_id();
  v_space uuid := nullif(p ->> 'space_id', '')::uuid;
  v_day date := (p ->> 'day')::date;
  v_today date;
  v_file uuid := nullif(p ->> 'voice_file_id', '')::uuid;
begin
  if v_user is null or v_space is null or not private.is_member(v_space) then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  v_today := (private.rules_now() at time zone private.member_time_zone(v_space, v_user))::date;
  if v_day is null or v_day > v_today or v_day < v_today - 14 then
    raise exception 'day_out_of_range' using errcode = 'P0001';
  end if;
  if v_file is not null and not exists (select 1 from public.files where id = v_file and owner_id = v_user
                                         and space_id = v_space and kind = 'journal_note') then
    raise exception 'wrong_file' using errcode = 'P0001';
  end if;

  insert into public.journal_entries as j (space_id, user_id, day, mood, gratitude, reflection, voice_file_id, prompt,
                                           share_with_family, client_id)
  values (v_space, v_user, v_day, nullif(p ->> 'mood', '')::smallint, nullif(btrim(p ->> 'gratitude'), ''),
          nullif(btrim(p ->> 'reflection'), ''), v_file, nullif(p ->> 'prompt', ''),
          coalesce((p ->> 'share_with_family')::boolean, false), (p ->> 'client_id')::uuid)
  on conflict (space_id, user_id, day) do update
    set mood = excluded.mood, gratitude = excluded.gratitude, reflection = excluded.reflection,
        voice_file_id = coalesce(excluded.voice_file_id, j.voice_file_id), prompt = excluded.prompt,
        share_with_family = excluded.share_with_family;
  return private.gratitude_streak(v_space, v_user);
end;
$$;

-- Tomorrow's first actions, for "Tomorrow starts with" (C4): the member's next day, by time.
create function public.tomorrow_actions(p_space uuid)
returns table (title text, anchor public.time_anchor, at_time time, must boolean)
language sql
stable
security definer
set search_path = ''
as $$
  select t.title, t.anchor, t.at_time, t.must
    from private.tasks_on(p_space, private.current_user_id(),
           (private.rules_now() at time zone private.member_time_zone(p_space, private.current_user_id()))::date + 1) t
   where private.is_member(p_space)
   order by coalesce(t.at_time, case t.anchor when 'after_fajr' then time '05:40' when 'morning' then time '07:00'
                                   when 'after_zuhr' then time '13:15' when 'after_asr' then time '16:30'
                                   when 'after_maghrib' then time '18:45' when 'after_isha' then time '20:15'
                                   when 'evening' then time '21:00' else time '14:00' end), t.title
$$;

-- RLS (C4): the member, and their Buddy Family for entries they shared. Never admins.
alter table public.journal_entries enable row level security;
revoke all on public.journal_entries from public, anon, authenticated;
grant select on public.journal_entries to authenticated;
create policy journal_entries_select on public.journal_entries for select to authenticated
  using (user_id = (select private.current_user_id()) or (share_with_family and private.shares_family(user_id)));

revoke execute on function public.save_journal_entry(jsonb), public.tomorrow_actions(uuid) from public, anon;
grant execute on function public.save_journal_entry(jsonb), public.tomorrow_actions(uuid) to authenticated;
revoke execute on function private.gratitude_streak(uuid, uuid) from public, anon, authenticated;

-- Who can see a file, now with journal voice notes (review of #35; 07 C4). Journal notes are never
-- visible to owners or admins; the Buddy Family can play one only when the member shared that
-- entry. Every other kind is as before: the person who made it, and the Space's owner and admins
-- (who confirm missed-day notes and proofs, A-01).
drop policy files_select on public.files;
create policy files_select on public.files for select to authenticated using (
  owner_id = (select private.current_user_id())
  or (kind <> 'journal_note' and private.has_role(space_id, '{owner,admin}'))
  or (kind = 'journal_note' and exists (
        select 1 from public.journal_entries j
         where j.voice_file_id = files.id and j.share_with_family and private.shares_family(j.user_id)))
);
