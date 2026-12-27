-- FOCUS part 2 (Claude 4, from the plan be67dc81 and the accepted pictures e119f118): Qur'an challenges.
-- A challenge is a reading (kind 'challenge') read alone, with her buddy, or with her family, over a number of days.
--   * public.quran_challenges: what can be chosen. Rows an admin adds, not code (Reviewer, 25 Dec 15:17).
--   * public.quran_reading_people: who reads a shared reading, and when each said yes.
-- The days are cut by the Mushaf's own pages, each ending at the end of an ayah (Reviewer, 26 Dec 04:56).
-- Rules kept here (c434): a challenge never moves the khatm place (its pages go to other_pages, and only a plan may
-- move it); her excused days wait for her and nobody else is told; others see "finished today", never "not yet";
-- no streak, no reward words, nothing stored but ayah numbers.

-- 1. What can be chosen -------------------------------------------------------------------------------------------
create table public.quran_challenges (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique check (slug ~ '^[a-z0-9-]{2,40}$'),
  name text not null check (char_length(btrim(name)) between 2 and 40),
  -- The one line under the name. Null: the app says it from the pages ("About 7 pages a day").
  line text check (line is null or char_length(btrim(line)) between 2 and 80),
  -- split: the span is cut into the days. every_day: the whole span each day. from_place: `pages` pages a day from
  -- the page she is at in the reader.
  shape text not null check (shape in ('split', 'every_day', 'from_place')),
  from_ayah smallint check (from_ayah between 1 and 6236),
  to_ayah smallint check (to_ayah between 1 and 6236),
  pages smallint check (pages between 1 and 20),
  days smallint not null check (days between 2 and 60),
  position smallint not null default 0,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  check ((shape = 'from_place') = (from_ayah is null and to_ayah is null and pages is not null)),
  check (from_ayah is null or from_ayah <= to_ayah)
);
comment on table public.quran_challenges is 'FOCUS part 2: the Qur''an challenges a member can choose. An admin adds a row; no code changes.';
alter table public.quran_challenges enable row level security;
revoke all on public.quran_challenges from public, anon, authenticated;
create policy quran_challenges_read on public.quran_challenges for select to authenticated using (active);
grant select on public.quran_challenges to authenticated;

-- The four in the pictures, by ayah number (from private.quran_ayahs, never typed as text).
insert into public.quran_challenges (slug, name, line, shape, from_ayah, to_ayah, pages, days, position)
select 'al-baqarah', 'Al-Baqarah', null::text, 'split',
       (select n from private.quran_ayahs where surah = 2 and ayah = 1), (select n from private.quran_ayahs where surah = 2 and ayah = 286), null::smallint, 7, 1
union all
select 'al-mulk-nightly', 'Al-Mulk every night', 'Before you sleep, 30 ayat', 'every_day',
       (select n from private.quran_ayahs where surah = 67 and ayah = 1), (select n from private.quran_ayahs where surah = 67 and ayah = 30), null, 7, 2
union all
select 'juz-amma', 'Juz Amma', null, 'split',
       (select n from private.quran_ayahs where surah = 78 and ayah = 1), (select n from private.quran_ayahs where surah = 114 and ayah = 6), null, 30, 3
union all
select 'a-page-a-day', 'A page a day', 'One page, from where you are in the Mushaf', 'from_place', null::smallint, null::smallint, 1, 30, 4;

-- 2. The reading knows its challenge and who it's with ----------------------------------------------------------
-- A shared reading carries on for the others when whoever started it leaves the group or deletes their account
-- (Reviewer, 16:59 2): a challenge has no owner_id (the owner's membership would take it, and everyone's marks, with
-- it). Who started it is kept in started_by, which only becomes null. Each person's own rows go with their membership.
alter table public.quran_readings drop constraint quran_readings_own_or_family;
alter table public.quran_readings
  add constraint quran_readings_own_or_family check (case when kind = 'challenge' then owner_id is null and family_id is null
                                                         else (owner_id is not null) <> (family_id is not null) end),
  add constraint quran_readings_space_fkey foreign key (space_id) references public.spaces (id) on delete cascade,
  add column started_by uuid references public.profiles (id) on delete set null,
  add column challenge_id uuid references public.quran_challenges (id),
  add column day_count smallint check (day_count between 2 and 60),
  add column with_who text check (with_who in ('alone', 'buddy', 'family')),
  add column with_family uuid references public.buddy_families (id) on delete set null,
  add constraint quran_readings_challenge_shape check (kind <> 'challenge' or (challenge_id is not null and day_count is not null and with_who is not null));

-- 3. Who reads a shared reading ---------------------------------------------------------------------------------
create table public.quran_reading_people (
  reading_id uuid not null references public.quran_readings (id) on delete cascade,
  space_id uuid not null,
  user_id uuid not null,
  invited_by uuid references public.profiles (id) on delete set null,
  invited_at timestamptz not null default now(),
  joined_on date,                     -- the day she said yes; null while it's only an invitation
  left_on date,                       -- the day she said no, or left
  primary key (reading_id, user_id),
  foreign key (space_id, user_id) references public.memberships (space_id, user_id) on delete cascade
);
create index quran_reading_people_user on public.quran_reading_people (space_id, user_id) where left_on is null;
comment on table public.quran_reading_people is 'FOCUS part 2: who reads a shared reading. Her own rows only; others through functions that say only who has finished.';
alter table public.quran_reading_people enable row level security;
revoke all on public.quran_reading_people from public, anon, authenticated;
create policy quran_reading_people_own on public.quran_reading_people for select to authenticated using (user_id = private.current_user_id());
grant select on public.quran_reading_people to authenticated;

-- 4. Even days by the Mushaf's pages ------------------------------------------------------------------------------
-- Day k ends at the last ayah on the page where k/days of the pages run out, so every day is within a page of the
-- others, and each day ends at the end of an ayah. A span shorter in pages than its days is cut by ayat instead.
create function private.challenge_parts(p_from integer, p_to integer, p_days integer)
returns table (part integer, from_ayah integer, to_ayah integer, pages integer)
language plpgsql stable security definer set search_path = '' as $$
declare
  v_first integer;
  v_total integer;
  v_from integer := p_from;
  v_to integer;
  v_last integer;
  k integer;
begin
  select a.page into v_first from private.quran_ayahs a where a.n = p_from;
  select a.page - v_first + 1 into v_total from private.quran_ayahs a where a.n = p_to;
  for k in 1 .. p_days loop
    if v_from > p_to then exit; end if;
    if k = p_days then
      v_to := p_to;
    elsif v_total >= p_days then
      v_last := v_first + floor(v_total::numeric * k / p_days + 0.5)::integer - 1;
      select greatest(v_from, coalesce(max(a.n), v_from)) into v_to from private.quran_ayahs a
       where a.n between v_from and p_to and a.page <= v_last;
    else
      v_to := greatest(v_from, p_from + floor((p_to - p_from + 1)::numeric * k / p_days + 0.5)::integer - 1);
    end if;
    v_to := least(v_to, p_to);
    part := k; from_ayah := v_from; to_ayah := v_to;
    select count(distinct a.page) into pages from private.quran_ayahs a where a.n between v_from and v_to;
    return next;
    v_from := v_to + 1;
  end loop;
end $$;

-- 5. Her days in a challenge ------------------------------------------------------------------------------------
-- Her first day is the later of the reading's start and the day she said yes. A day she is excused has no number:
-- it waits for her, so her days stay 1 to n and she finishes later. Nobody else sees it.
create function private.challenge_day_no(p_start date, p_user uuid, p_day date)
returns integer language sql stable security definer set search_path = '' as $$
  select case when p_day < p_start or private.is_excused(p_user, p_day) then null
              else (select count(*)::integer from generate_series(p_start, p_day, interval '1 day') g
                     where not private.is_excused(p_user, g::date)) end
$$;

-- Her place in a challenge: how far she has read (split, from_place) or whether she read today (every_day).
create function private.challenge_upto(r public.quran_readings, p_user uuid)
returns integer language sql stable security definer set search_path = '' as $$
  select coalesce(max(m.upto_ayah), r.from_ayah - 1) from public.quran_reading_marks m where m.reading_id = r.id and m.user_id = p_user
$$;

-- Whether she has finished: the whole span read, or (every_day) read on all its days.
create function private.challenge_finished_on(r public.quran_readings, p_user uuid)
returns date language sql stable security definer set search_path = '' as $$
  select case when c.shape = 'every_day' then
      (select d.day from (select m.day, row_number() over (order by m.day) k from public.quran_reading_marks m
                           where m.reading_id = r.id and m.user_id = p_user and m.read_at is not null) d where d.k = r.day_count)
    else (select min(m.day) from public.quran_reading_marks m where m.reading_id = r.id and m.user_id = p_user and m.upto_ayah >= r.to_ayah) end
    from public.quran_challenges c where c.id = r.challenge_id
$$;

-- Whether she finished today's part today. Others are told only this, and only when it's true.
create function private.challenge_done_today(p_reading uuid, p_user uuid, p_day date)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.quran_reading_marks m
                  where m.reading_id = p_reading and m.user_id = p_user and m.day = p_day and m.read_at is not null)
$$;

-- Whether two people in a shared challenge are still buddies, or still both in its family. When a pair or a family ends,
-- neither sees the other's "finished today" or sends a salaam, and an open invitation closes (Reviewer, 16:59 5).
create function private.challenge_together(r public.quran_readings, p_a uuid, p_b uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select case r.with_who
    when 'buddy' then private.current_buddy(r.space_id, p_a) = p_b
    when 'family' then r.with_family is not null and private.current_family(p_a, r.space_id) = r.with_family
                       and private.current_family(p_b, r.space_id) = r.with_family
    else false end
$$;

-- One challenge as she sees it. The parts are worked out once, and her days counted in one pass (Reviewer, 16:59 8).
create function private.challenge_view(r public.quran_readings, p_user uuid, p_day date)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  c public.quran_challenges;
  me public.quran_reading_people;
  v_start date;
  v_no integer;
  v_upto integer;
  v_finished date;
  v_today jsonb;
  v_days jsonb := '[]'::jsonb;
  v_waited integer := 0;
  v_end date;
  d date;
  k integer := 0;
  v_ex boolean;
  v_state text;
  v_people jsonb;
  v_salaam boolean;
  pf integer[]; pt integer[]; pp integer[];
  v_part integer;
  v_read date[];
begin
  select * into c from public.quran_challenges where id = r.challenge_id;
  select * into me from public.quran_reading_people where reading_id = r.id and user_id = p_user;
  v_start := greatest(r.starts_on, coalesce(me.joined_on, r.starts_on));
  v_upto := private.challenge_upto(r, p_user);
  v_finished := private.challenge_finished_on(r, p_user);
  select array_agg(p.from_ayah order by p.part), array_agg(p.to_ayah order by p.part), array_agg(p.pages order by p.part)
    into pf, pt, pp from private.challenge_parts(r.from_ayah, r.to_ayah, r.day_count) p;
  select coalesce(array_agg(m.day), '{}') into v_read from public.quran_reading_marks m
   where m.reading_id = r.id and m.user_id = p_user and m.read_at is not null;

  -- Her days to today: a number for each day she isn't excused; an excused day waits, so she finishes a day later.
  d := v_start;
  while d <= p_day loop
    if private.is_excused(p_user, d) then v_waited := v_waited + 1; else k := k + 1; end if;
    d := d + 1;
  end loop;
  v_no := case when p_day < v_start or private.is_excused(p_user, p_day) then null else k end;
  v_end := v_start + r.day_count - 1 + v_waited;

  -- Today's part: for a split, the first part she hasn't finished (so a missed day is caught up in order); for
  -- every_day, the whole span again, from where she is today.
  if c.shape = 'every_day' then
    v_today := jsonb_build_object('part', coalesce(v_no, 0), 'from', r.from_ayah, 'to', r.to_ayah,
      'pages', (select count(distinct a.page) from private.quran_ayahs a where a.n between r.from_ayah and r.to_ayah),
      'upto', coalesce((select m.upto_ayah from public.quran_reading_marks m where m.reading_id = r.id and m.user_id = p_user and m.day = p_day), r.from_ayah - 1));
  else
    v_part := (select min(i) from generate_subscripts(pt, 1) i where pt[i] > v_upto);
    if v_part is not null then
      v_today := jsonb_build_object('part', v_part, 'from', pf[v_part], 'to', pt[v_part], 'pages', pp[v_part], 'upto', v_upto);
    end if;
  end if;

  -- Her days, from her first to the day after today (or to her last), each with its number, or none if it waited.
  d := v_start; k := 0;
  while d <= least(greatest(p_day + 1, v_start), v_end) loop
    v_ex := d <= p_day and private.is_excused(p_user, d);
    if not v_ex then k := k + 1; end if;
    v_state := case
      when d > p_day then 'later'
      when v_ex then 'waited'
      when c.shape = 'every_day' and d = any (v_read) then 'done'
      when c.shape <> 'every_day' and k <= coalesce(array_length(pt, 1), 0) and v_upto >= pt[k] then 'done'
      when d = p_day then 'today'
      else 'open' end;
    v_days := v_days || jsonb_build_object('day', d, 'n', case when v_ex then null else k end, 'state', v_state,
      'from', case when c.shape = 'every_day' or v_ex then null else pf[k] end,
      'to', case when c.shape = 'every_day' or v_ex then null else pt[k] end);
    d := d + 1;
  end loop;

  -- Who it's with (Reviewer, 16:59 3 to 5).
  --   A buddy: always the name. "Invited" until they say yes, and the same after a no, so a no never shows. After they
  --     leave, or once the pair has ended, only the name, like a quiet day. "Finished today" only when it's true.
  --   A family: only those reading with her who finished today (or finished it), never who hasn't, said no or left.
  select coalesce(jsonb_agg(jsonb_strip_nulls(jsonb_build_object(
             'id', o.user_id, 'name', coalesce(nullif(btrim(pr.first_name), ''), 'Your buddy'),
             'invited', case when o.joined_on is null then true end,
             'finished_today', case when o.joined_on is not null and o.left_on is null and private.challenge_together(r, p_user, o.user_id)
                                     and private.challenge_done_today(r.id, o.user_id, p_day) then true end,
             'finished_on', case when o.joined_on is not null and o.left_on is null and private.challenge_together(r, p_user, o.user_id)
                                  then private.challenge_finished_on(r, o.user_id) end)) order by pr.first_name), '[]'::jsonb)
    into v_people
    from public.quran_reading_people o join public.profiles pr on pr.id = o.user_id
   where o.reading_id = r.id and o.user_id <> p_user
     and (r.with_who = 'buddy'
          or (o.joined_on is not null and o.left_on is null and private.challenge_together(r, p_user, o.user_id)
              and (private.challenge_done_today(r.id, o.user_id, p_day) or private.challenge_finished_on(r, o.user_id) is not null)));
  v_salaam := me.joined_on is not null and me.left_on is null and exists (
    select 1 from public.quran_reading_people o where o.reading_id = r.id and o.user_id <> p_user
       and o.joined_on is not null and o.left_on is null and private.challenge_together(r, p_user, o.user_id));

  return jsonb_build_object(
    'id', r.id, 'slug', c.slug, 'name', c.name, 'shape', c.shape, 'with', r.with_who,
    'family', (select f.name from public.buddy_families f where f.id = r.with_family),
    'from', r.from_ayah, 'to', r.to_ayah, 'days', r.day_count, 'starts_on', v_start, 'ends_on', v_end,
    'day_no', v_no, 'upto', v_upto, 'finished_on', v_finished,
    'today', v_today, 'timeline', v_days, 'people', v_people, 'can_salaam', v_salaam);
end $$;

-- 6. What the app reads ---------------------------------------------------------------------------------------------
-- An invitation is open while she is still the starter's buddy, or still in the family it was for.
create function private.challenge_invite_open(r public.quran_readings, p_user uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select case r.with_who
    when 'buddy' then r.started_by is not null and private.current_buddy(r.space_id, p_user) = r.started_by
    when 'family' then r.with_family is not null and private.current_family(p_user, r.space_id) = r.with_family
    else false end
$$;

create function public.my_quran_challenges(p_space uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  u uuid := private.current_user_id();
  v_day date;
begin
  if not private.can_use_quran(p_space) then raise exception 'quran_not_available' using errcode = '42501'; end if;
  v_day := private.member_date(p_space, u);
  return jsonb_build_object(
    'day', v_day,
    'choices', coalesce((select jsonb_agg(jsonb_build_object('id', c.id, 'slug', c.slug, 'name', c.name, 'line', c.line,
                 'shape', c.shape, 'days', c.days,
                 'pages', case when c.shape = 'from_place' then c.pages * c.days
                               else (select count(distinct a.page) from private.quran_ayahs a where a.n between c.from_ayah and c.to_ayah) end,
                 'ayat', case when c.shape = 'from_place' then null else c.to_ayah - c.from_ayah + 1 end) order by c.position, c.name)
               from public.quran_challenges c where c.active), '[]'::jsonb),
    -- Her own, newest first: the one she is reading, and those she finished in the last week.
    'mine', coalesce((select jsonb_agg(private.challenge_view(r, u, v_day) order by r.created_at desc)
             from public.quran_readings r join public.quran_reading_people p on p.reading_id = r.id and p.user_id = u
            where r.space_id = p_space and r.kind = 'challenge' and r.ended_at is null
              and p.joined_on is not null and p.left_on is null
              and (private.challenge_finished_on(r, u) is null or private.challenge_finished_on(r, u) > v_day - 7)), '[]'::jsonb),
    'invitations', coalesce((select jsonb_agg(jsonb_build_object('id', r.id, 'name', c.name, 'with', r.with_who, 'days', r.day_count,
                     'starts_on', greatest(r.starts_on, v_day),
                     'from_name', coalesce(nullif(btrim(pr.first_name), ''), 'Your buddy'),
                     'family', (select f.name from public.buddy_families f where f.id = r.with_family)) order by p.invited_at)
             from public.quran_reading_people p join public.quran_readings r on r.id = p.reading_id
             join public.quran_challenges c on c.id = r.challenge_id
             left join public.profiles pr on pr.id = p.invited_by
            where p.space_id = p_space and p.user_id = u and p.joined_on is null and p.left_on is null and r.ended_at is null
              and private.challenge_invite_open(r, u)), '[]'::jsonb),
    'buddy', (select coalesce(nullif(btrim(pr.first_name), ''), 'Your buddy') from public.profiles pr where pr.id = private.current_buddy(p_space, u)),
    'family', (select f.name from public.buddy_families f where f.id = private.current_family(u, p_space)));
end $$;

-- Reading now: her challenge that isn't finished (one at a time, so "Choose another" follows a finish).
create function private.challenge_running(p_space uuid, p_user uuid)
returns uuid language sql stable security definer set search_path = '' as $$
  select r.id from public.quran_readings r join public.quran_reading_people p on p.reading_id = r.id and p.user_id = p_user
   where r.space_id = p_space and r.kind = 'challenge' and r.ended_at is null and p.joined_on is not null and p.left_on is null
     and private.challenge_finished_on(r, p_user) is null
   limit 1
$$;

-- Start one. Alone, it starts today. With her buddy or family, on the coming Monday, and for each of them when
-- they say yes.
create function public.start_quran_challenge(p_space uuid, p_challenge uuid, p_with text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  u uuid := private.current_user_id();
  c public.quran_challenges;
  v_day date;
  v_start date;
  v_from integer;
  v_to integer;
  v_page integer;
  v_buddy uuid;
  v_family uuid;
  v_id uuid;
  v_name text;
  v_other uuid;
begin
  if not private.can_use_quran(p_space) then raise exception 'quran_not_available' using errcode = '42501'; end if;
  perform 1 from public.memberships where space_id = p_space and user_id = u for no key update;
  select * into c from public.quran_challenges where id = p_challenge and active;
  if not found then raise exception 'no_such_challenge' using errcode = '22023'; end if;
  if p_with not in ('alone', 'buddy', 'family') then raise exception 'invalid_with' using errcode = '22023'; end if;
  if private.challenge_running(p_space, u) is not null then raise exception 'challenge_running' using errcode = 'P0001'; end if;
  v_day := private.member_date(p_space, u);
  if p_with = 'buddy' then
    v_buddy := private.current_buddy(p_space, u);
    if v_buddy is null then raise exception 'no_buddy' using errcode = 'P0001'; end if;
  elsif p_with = 'family' then
    v_family := private.current_family(u, p_space);
    if v_family is null then raise exception 'no_family' using errcode = 'P0001'; end if;
  end if;
  v_start := case when p_with = 'alone' then v_day else v_day + (8 - extract(isodow from v_day)::integer) end;

  if c.shape = 'from_place' then
    -- From the page she is at in the reader (the first page if she hasn't opened it), never past the last page.
    select least(coalesce(q.reader_page, 1), 605 - c.pages * c.days) into v_page
      from (select 1) one left join public.quran_profiles q on q.space_id = p_space and q.user_id = u;
    v_page := greatest(v_page, 1);
    select min(a.n) into v_from from private.quran_ayahs a where a.page = v_page;
    select max(a.n) into v_to from private.quran_ayahs a where a.page = least(604, v_page + c.pages * c.days - 1);
  else
    v_from := c.from_ayah; v_to := c.to_ayah;
  end if;

  insert into public.quran_readings (space_id, started_by, kind, from_ayah, to_ayah, starts_on, challenge_id, day_count, with_who, with_family)
  values (p_space, u, 'challenge', v_from, v_to, v_start, c.id, c.days, p_with, v_family)
  returning id into v_id;
  insert into public.quran_reading_people (reading_id, space_id, user_id, invited_by, joined_on)
  values (v_id, p_space, u, u, v_day);

  select first_name into v_name from public.profiles where id = u;
  for v_other in
    select v_buddy where v_buddy is not null
    union
    select m.user_id from public.buddy_family_members m
     where v_family is not null and m.family_id = v_family and m.space_id = p_space and m.user_id <> u
       and m.joined_on <= v_day and (m.left_on is null or m.left_on > v_day)
       and exists (select 1 from public.memberships ms where ms.space_id = p_space and ms.user_id = m.user_id)
  loop
    insert into public.quran_reading_people (reading_id, space_id, user_id, invited_by) values (v_id, p_space, v_other, u);
    perform private.queue_notification(p_space, v_other, 'system',
      left(format('%s invited you to a Qur''an challenge', coalesce(nullif(btrim(v_name), ''), 'Your buddy')), 80),
      left(format('%s, from %s. Open it to say yes.', c.name, to_char(v_start, 'FMDay FMDD FMMonth')), 160),
      '/grow/quran/challenges/' || v_id, 'quran-challenge:' || v_id, false, 'buddy');
  end loop;
  return public.my_quran_challenges(p_space);
end $$;

-- Say yes or no to an invitation. No one is told about a no.
create function public.answer_quran_challenge(p_space uuid, p_reading uuid, p_yes boolean)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  u uuid := private.current_user_id();
  v_day date;
begin
  if not private.can_use_quran(p_space) then raise exception 'quran_not_available' using errcode = '42501'; end if;
  perform 1 from public.memberships where space_id = p_space and user_id = u for no key update;
  perform 1 from public.quran_reading_people p join public.quran_readings r on r.id = p.reading_id
   where p.reading_id = p_reading and p.user_id = u and p.space_id = p_space and p.joined_on is null and p.left_on is null and r.ended_at is null
     and private.challenge_invite_open(r, u);
  if not found then raise exception 'not_invited' using errcode = '42501'; end if;
  v_day := private.member_date(p_space, u);
  if p_yes and private.challenge_running(p_space, u) is not null then raise exception 'challenge_running' using errcode = 'P0001'; end if;
  update public.quran_reading_people set joined_on = case when p_yes then v_day end, left_on = case when p_yes then null else v_day end
   where reading_id = p_reading and user_id = u;
  return public.my_quran_challenges(p_space);
end $$;

-- Leave one she's in. Her reading stays hers; the others see nothing about it.
create function public.leave_quran_challenge(p_space uuid, p_reading uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  u uuid := private.current_user_id();
begin
  if not private.can_use_quran(p_space) then raise exception 'quran_not_available' using errcode = '42501'; end if;
  update public.quran_reading_people set left_on = private.member_date(p_space, u)
   where reading_id = p_reading and user_id = u and space_id = p_space and joined_on is not null and left_on is null;
  if not found then raise exception 'not_your_reading' using errcode = '42501'; end if;
  return public.my_quran_challenges(p_space);
end $$;

-- Mark how far she has read. Takes her membership row first, as mark_focus_reading does, so two phones count once.
create function public.mark_quran_challenge(p_space uuid, p_reading uuid, p_upto integer)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  u uuid := private.current_user_id();
  r public.quran_readings;
  c public.quran_challenges;
  me public.quran_reading_people;
  v_day date;
  v_now timestamptz := private.rules_now();
  v_start date;
  v_no integer;
  v_before integer;
  v_part_end integer;
  v_pages integer;
begin
  if not private.can_use_quran(p_space) then raise exception 'quran_not_available' using errcode = '42501'; end if;
  perform 1 from public.memberships where space_id = p_space and user_id = u for no key update;
  select r0.* into r from public.quran_readings r0
   where r0.id = p_reading and r0.space_id = p_space and r0.kind = 'challenge' and r0.ended_at is null;
  select * into me from public.quran_reading_people where reading_id = p_reading and user_id = u and joined_on is not null and left_on is null;
  if r.id is null or me.user_id is null then raise exception 'not_your_reading' using errcode = '42501'; end if;
  select * into c from public.quran_challenges where id = r.challenge_id;
  v_day := private.member_date(p_space, u);
  v_start := greatest(r.starts_on, me.joined_on);
  if v_day < v_start then raise exception 'not_started' using errcode = '22023'; end if;
  if p_upto is null or p_upto < r.from_ayah or p_upto > r.to_ayah then raise exception 'invalid_ayah' using errcode = '22023'; end if;
  v_no := private.challenge_day_no(v_start, u, v_day);

  if c.shape = 'every_day' then
    select m.upto_ayah into v_before from public.quran_reading_marks m where m.reading_id = r.id and m.user_id = u and m.day = v_day;
    v_before := coalesce(v_before, r.from_ayah - 1);
    v_part_end := r.to_ayah;
  else
    v_before := private.challenge_upto(r, u);
    -- Today's part ends where her day's number ends it (or the first part she hasn't finished, if she is behind).
    select max(p.to_ayah) into v_part_end from private.challenge_parts(r.from_ayah, r.to_ayah, r.day_count) p
     where p.part = coalesce(v_no, 0) or (p.to_ayah > v_before and p.part = (select min(q.part) from private.challenge_parts(r.from_ayah, r.to_ayah, r.day_count) q where q.to_ayah > v_before));
  end if;
  if p_upto <= v_before then return public.my_quran_challenges(p_space); end if;

  insert into public.quran_reading_marks as m (reading_id, user_id, day, upto_ayah, read_at, via, updated_at)
  values (r.id, u, v_day, p_upto, case when p_upto >= coalesce(v_part_end, r.to_ayah) then v_now end, 'reader', v_now)
  on conflict (reading_id, user_id, day) do update
    set upto_ayah = greatest(m.upto_ayah, excluded.upto_ayah), read_at = coalesce(m.read_at, excluded.read_at), updated_at = excluded.updated_at;

  -- Her new pages count apart from the khatm's (c434: a challenge never moves the khatm place). A page counts once
  -- for each time through: once over a split, once a day for every_day.
  select count(distinct a.page) into v_pages from private.quran_ayahs a
   where a.n between v_before + 1 and p_upto
     and not exists (select 1 from private.quran_ayahs b where b.page = a.page and b.n between r.from_ayah and v_before);
  if v_pages > 0 then
    insert into public.quran_reading_days as d (space_id, user_id, day, pages, other_pages)
    values (p_space, u, v_day, 0, v_pages)
    on conflict (space_id, user_id, day) do update set other_pages = d.other_pages + excluded.other_pages;
  end if;
  return public.my_quran_challenges(p_space);
end $$;

-- "Say salaam": a short notification to the others in it, once a day for each, in her quiet hours' rules and her
-- "Your buddy and family" setting. No points, no count.
create function public.say_quran_salaam(p_space uuid, p_reading uuid)
returns text language plpgsql security definer set search_path = '' as $$
declare
  u uuid := private.current_user_id();
  r public.quran_readings;
  c public.quran_challenges;
  v_day date;
  v_name text;
  v_sent integer := 0;
  o record;
begin
  if not private.can_use_quran(p_space) then raise exception 'quran_not_available' using errcode = '42501'; end if;
  select r0.* into r from public.quran_readings r0
   where r0.id = p_reading and r0.space_id = p_space and r0.kind = 'challenge' and r0.with_who <> 'alone' and r0.ended_at is null
     and exists (select 1 from public.quran_reading_people p where p.reading_id = r0.id and p.user_id = u and p.joined_on is not null and p.left_on is null);
  if r.id is null then raise exception 'not_your_reading' using errcode = '42501'; end if;
  select * into c from public.quran_challenges where id = r.challenge_id;
  v_day := private.member_date(p_space, u);
  select first_name into v_name from public.profiles where id = u;
  -- Only to those reading it with her (they said yes and haven't left), while still her buddy or family (16:59 4, 5).
  for o in select p.user_id from public.quran_reading_people p
            where p.reading_id = r.id and p.user_id <> u and p.joined_on is not null and p.left_on is null
              and private.challenge_together(r, u, p.user_id) loop
    if not exists (select 1 from public.notifications n where n.space_id = p_space and n.user_id = o.user_id
                    and n.dedupe_key = format('quran-salaam:%s:%s:%s', r.id, u, v_day)) then
      perform private.queue_notification(p_space, o.user_id, 'system',
        left(format('%s says salaam', coalesce(nullif(btrim(v_name), ''), 'Your buddy')), 80),
        left(format('From your %s challenge.', c.name), 160),
        '/grow/quran/challenges/' || r.id, format('quran-salaam:%s:%s:%s', r.id, u, v_day), false, 'buddy');
      v_sent := v_sent + 1;
    end if;
  end loop;
  if not found then raise exception 'nobody_reading' using errcode = 'P0001'; end if;
  return case when v_sent > 0 then 'sent' else 'already' end;
end $$;

revoke execute on function private.challenge_parts(integer, integer, integer), private.challenge_day_no(date, uuid, date),
  private.challenge_upto(public.quran_readings, uuid), private.challenge_finished_on(public.quran_readings, uuid),
  private.challenge_done_today(uuid, uuid, date), private.challenge_view(public.quran_readings, uuid, date),
  private.challenge_running(uuid, uuid), private.challenge_together(public.quran_readings, uuid, uuid),
  private.challenge_invite_open(public.quran_readings, uuid) from public, anon, authenticated;
revoke execute on function public.my_quran_challenges(uuid), public.start_quran_challenge(uuid, uuid, text),
  public.answer_quran_challenge(uuid, uuid, boolean), public.leave_quran_challenge(uuid, uuid),
  public.mark_quran_challenge(uuid, uuid, integer), public.say_quran_salaam(uuid, uuid) from public, anon;
grant execute on function public.my_quran_challenges(uuid), public.start_quran_challenge(uuid, uuid, text),
  public.answer_quran_challenge(uuid, uuid, boolean), public.leave_quran_challenge(uuid, uuid),
  public.mark_quran_challenge(uuid, uuid, integer), public.say_quran_salaam(uuid, uuid) to authenticated;

-- 7. Her data download gets who she reads with ---------------------------------------------------------------------
drop function if exists pg_temp.patch(regprocedure, text, text);
create function pg_temp.patch(p_fn regprocedure, p_old text, p_new text) returns void language plpgsql as $p$
declare
  def text := pg_get_functiondef(p_fn);
begin
  if (length(def) - length(replace(def, p_old, ''))) / length(p_old) <> 1 then
    raise exception 'FOCUS-CHALLENGES: % has changed; update this migration', p_fn;
  end if;
  execute replace(def, p_old, p_new);
end $p$;
select pg_temp.patch('public.export_my_data()'::regprocedure,
$o$      ('quran_reading_marks',   'user_id = $1'),$o$,
$n$      ('quran_reading_marks',   'user_id = $1'),
      ('quran_reading_people',  'user_id = $1'),$n$);
drop function pg_temp.patch(regprocedure, text, text);
