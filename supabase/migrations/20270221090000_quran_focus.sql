create table public.quran_focus_sessions (
  id uuid not null,
  space_id uuid not null,
  user_id uuid not null,
  started_at timestamptz not null,
  ended_at timestamptz not null check (ended_at >= started_at),
  mode text not null check (mode in ('verses', 'pages', 'minutes')),
  goal integer not null check (goal between 1 and 6236),
  verses integer not null check (verses between 0 and 6236),
  pages integer not null check (pages between 0 and 604),
  seconds integer not null check (seconds >= 0),
  reached boolean not null,
  khatm_page integer not null check (khatm_page between 1 and 604),
  primary key (space_id, user_id, id),
  foreign key (space_id, user_id) references public.memberships (space_id, user_id) on delete cascade
);

create table public.quran_focus_notes (
  id uuid primary key default gen_random_uuid(),
  space_id uuid not null,
  user_id uuid not null,
  ayah text not null check (ayah ~ '^[1-9][0-9]{0,2}:[1-9][0-9]{0,2}$'),
  body text not null check (char_length(btrim(body)) between 1 and 2000),
  updated_at timestamptz not null default now(),
  unique (space_id, user_id, ayah),
  foreign key (space_id, user_id) references public.memberships (space_id, user_id) on delete cascade
);

alter table public.quran_focus_sessions enable row level security;
alter table public.quran_focus_notes enable row level security;
revoke all on public.quran_focus_sessions, public.quran_focus_notes from public, anon, authenticated;
grant select on public.quran_focus_sessions, public.quran_focus_notes to authenticated;
create policy focus_sessions_own on public.quran_focus_sessions for select to authenticated
  using (user_id = private.current_user_id() and private.is_member(space_id));
create policy focus_notes_own on public.quran_focus_notes for select to authenticated
  using (user_id = private.current_user_id() and private.is_member(space_id));

create function public.save_quran_focus_note(p_space uuid, p_ayah text, p_body text)
returns void language plpgsql security definer set search_path = '' as $$
declare u uuid := private.current_user_id();
begin
  if not private.can_use_quran(p_space) then raise exception 'quran_not_available' using errcode = '42501'; end if;
  insert into public.quran_focus_notes (space_id, user_id, ayah, body, updated_at)
  values (p_space, u, p_ayah, btrim(p_body), private.rules_now())
  on conflict (space_id, user_id, ayah) do update set body = excluded.body, updated_at = excluded.updated_at;
end $$;

create function public.finish_quran_focus(p_space uuid, p_session uuid, p_started timestamptz,
  p_mode text, p_goal integer, p_verses integer, p_pages integer, p_full_pages integer, p_start_page integer)
returns public.quran_focus_sessions language plpgsql security definer set search_path = '' as $$
declare
  u uuid := private.current_user_id();
  v_now timestamptz := private.rules_now();
  v_progress jsonb;
  v_reached boolean;
  v_seconds integer;
  v_result public.quran_focus_sessions;
begin
  if not private.can_use_quran(p_space) then raise exception 'quran_not_available' using errcode = '42501'; end if;
  perform 1 from public.memberships where space_id = p_space and user_id = u for no key update;
  select * into v_result from public.quran_focus_sessions
    where space_id = p_space and user_id = u and id = p_session;
  if found then return v_result; end if;

  if p_session is null or p_started is null or not isfinite(p_started) or p_started > v_now + interval '1 minute'
     or p_mode is null or p_mode not in ('verses', 'pages', 'minutes')
     or p_goal is null or p_goal not between 1 and (case p_mode when 'minutes' then 180 when 'pages' then 604 else 6236 end)
     or p_verses is null or p_verses not between 0 and 6236
     or p_pages is null or p_pages not between 0 and 604
     or ((p_verses = 0) <> (p_pages = 0))
     or p_full_pages is null or p_full_pages not between 0 and p_pages
     or p_start_page is null or p_start_page not between 1 and 604
  then raise exception 'invalid_focus_session' using errcode = '22023'; end if;

  v_seconds := least(2147483647, greatest(0, floor(extract(epoch from v_now - p_started))))::integer;
  v_reached := p_verses > 0 and case p_mode
    when 'verses' then p_verses >= p_goal
    when 'pages' then p_full_pages >= p_goal
    else v_seconds >= p_goal * 60 end;

  v_progress := public.my_quran_progress(p_space);
  if p_pages > 0 then
    perform public.complete_quran_reading(p_space, p_session, (v_progress->>'today')::date,
      p_start_page, (v_progress->>'today_pages')::integer, p_pages);
    v_progress := public.my_quran_progress(p_space);
  end if;

  insert into public.quran_focus_sessions (id, space_id, user_id, started_at, ended_at, mode, goal,
    verses, pages, seconds, reached, khatm_page)
  values (p_session, p_space, u, least(p_started, v_now), v_now, p_mode, p_goal,
    p_verses, p_pages, v_seconds, v_reached, (v_progress->>'page')::integer)
  returning * into v_result;

  -- Dec-51: Focus sessions do not award XP.
  return v_result;
end $$;

revoke execute on function public.save_quran_focus_note(uuid, text, text),
  public.finish_quran_focus(uuid, uuid, timestamptz, text, integer, integer, integer, integer, integer) from public, anon;
grant execute on function public.save_quran_focus_note(uuid, text, text),
  public.finish_quran_focus(uuid, uuid, timestamptz, text, integer, integer, integer, integer, integer) to authenticated;

-- Include Focus sessions and private Qur’an journal notes in the member’s own export.
create or replace function public.export_my_data()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_user uuid := private.current_user_id();
  v_out jsonb := jsonb_build_object('exported_at', now(), 'account_id', v_user);
  v_rows jsonb;
  v_item record;
begin
  if v_user is null then raise exception 'not_signed_in' using errcode = '42501'; end if;
  -- (table, the condition that makes a row the member's own)
  for v_item in
    select * from (values
      ('profiles',              'id = $1'),
      ('memberships',           'user_id = $1'),
      ('onboarding',            'user_id = $1'),
      ('covenant_acceptances',  'user_id = $1'),
      ('goals',                 'owner_id = $1'),
      ('goal_revisions',        'goal_id in (select g.id from public.goals g where g.owner_id = $1)'),
      ('tasks',                 'owner_id = $1'),
      ('task_days',             'owner_id = $1'),          -- every tick
      ('day_results',           'user_id = $1'),
      ('miss_items',            'owner_id = $1'),          -- what the member owed
      ('member_stats',          'user_id = $1'),
      ('coin_ledger',           'user_id = $1'),
      ('xp_ledger',             'user_id = $1'),
      ('member_belts',          'user_id = $1'),
      ('certificates',          'user_id = $1'),
      ('leave_days',            'user_id = $1'),
      ('pauses',                'user_id = $1'),
      ('pardon_requests',       'member_id = $1'),         -- pardons for the member's own days
      ('pardon_votes',          'reviewer_id = $1'),       -- votes the member cast
      ('comeback_plans',        'user_id = $1'),
      ('support_plans',         'user_id = $1'),
      ('month_reviews',         'user_id = $1'),
      ('notifications',         'user_id = $1'),
      ('buddy_family_members',  'user_id = $1'),
      ('buddy_pairs',           'member_a = $1 or member_b = $1'),
      ('family_posts',          'author_id = $1'),
      ('family_nudges',         'from_id = $1'),
      ('community_posts',       'author_id = $1'),
      ('community_replies',     'author_id = $1'),
      ('community_reactions',   'user_id = $1'),
      ('community_preferences', 'user_id = $1'),
      ('files',                 'owner_id = $1'),
      ('billing_customers',     'user_id = $1'),
      ('subscriptions',         'user_id = $1'),
      ('invoices',              'user_id = $1'),
      ('payments',              'user_id = $1'),
      ('refunds',               'payment_id in (select p.id from public.payments p where p.user_id = $1)'),
      ('membership_exits',      'user_id = $1'),
      ('money_entries',         'user_id = $1'),
      ('money_months',          'user_id = $1'),
      ('money_budget_items',    'user_id = $1'),
      ('money_goals',           'user_id = $1'),
      ('money_legacy_rows',     'user_id = $1'),
      ('journal_entries',       'user_id = $1'),
      ('learn_courses',         'user_id = $1'),
      ('learn_schedules',       'user_id = $1'),
      ('learn_lessons',         'user_id = $1'),
      ('learn_study_days',      'user_id = $1'),
      ('learn_breaks',          'user_id = $1'),
      ('learn_milestones',      'user_id = $1'),
      ('quran_profiles',        'user_id = $1'),
      ('quran_reading_days',    'user_id = $1'),
      ('quran_hifdh_logs',      'user_id = $1'),
      ('quran_revision_ayahs',  'user_id = $1'),
      ('quran_focus_sessions',  'user_id = $1'),
      ('quran_focus_notes',     'user_id = $1'),
      ('quran_circle_members',  'user_id = $1'),
      ('quran_attendance',      'user_id = $1'),
      ('quran_recitations',     'member_id = $1'),
      ('quran_peer_notes',      'sender_id = $1')
    ) as t(tbl, own)
  loop
    continue when to_regclass('public.' || v_item.tbl) is null;   -- not built yet
    execute format('select coalesce(jsonb_agg(to_jsonb(x)), ''[]''::jsonb) from public.%I x where %s', v_item.tbl, v_item.own)
      into v_rows using v_user;
    v_out := v_out || jsonb_build_object(v_item.tbl, v_rows);
  end loop;
  return v_out;
end;
$$;

revoke execute on function public.export_my_data() from public, anon;
grant execute on function public.export_my_data() to authenticated;
