-- D-13: the Buddy Family extras split out of D-07 (07 App Spec C8; canvas Family space):
--   - the check-in thread: family members post and read text (voice notes follow, see the PR);
--     a check-in prompt is posted to every family twice a week (Monday and Thursday, 8am Lagos);
--   - nudges: up to 3 a day to the same family member, at least 2 hours apart; each one reaches
--     them once, as a notification; nudging a quiet member earns 10 XP once a day (C10);
--   - the quiet-member alert: a member with no tick for 2 days, not on leave, a pause or a free
--     day, and who consented to the family seeing their days (DEC-15);
--   - family_space(): the Family space's one read (today's percentages, the week against the 80%
--     family target, who is quiet).

create table public.family_posts (
  id          uuid primary key default gen_random_uuid(),
  space_id    uuid not null,
  family_id   uuid not null,
  author_id   uuid references public.profiles (id) on delete set null,   -- null: a check-in prompt
  kind        text not null default 'text' check (kind in ('text', 'prompt')),
  body        text not null check (char_length(btrim(body)) between 1 and 1000),
  created_at  timestamptz not null default now(),
  foreign key (family_id, space_id) references public.buddy_families (id, space_id) on delete cascade,
  constraint family_posts_author check ((kind = 'prompt') = (author_id is null))
);
create index family_posts_family_idx on public.family_posts (family_id, created_at desc);

create table public.family_nudges (
  id          uuid primary key default gen_random_uuid(),
  space_id    uuid not null references public.spaces (id) on delete cascade,
  family_id   uuid not null,
  from_id     uuid not null references public.profiles (id) on delete cascade,
  to_id       uuid not null references public.profiles (id) on delete cascade,
  quiet       boolean not null default false,
  created_at  timestamptz not null default now(),
  foreign key (family_id, space_id) references public.buddy_families (id, space_id) on delete cascade
);
create index family_nudges_pair_idx on public.family_nudges (from_id, to_id, created_at desc);

-- Days since p_user last ticked anything in the Space (from when they joined if never), and
-- whether today or yesterday didn't count for them (leave, a pause or a free day).
create function private.quiet_days(p_space uuid, p_user uuid)
returns integer
language sql
stable
security definer
set search_path = ''
as $$
  select case
    when exists (select 1 from public.leave_days l where l.space_id = p_space and l.user_id = p_user and l.status = 'booked'
                   and l.day between private.member_date(p_space, p_user) - 1 and private.member_date(p_space, p_user))
      or exists (select 1 from public.pauses pz where pz.space_id = p_space and pz.user_id = p_user and pz.cancelled_at is null
                   and private.member_date(p_space, p_user) - 1 <= pz.end_day and pz.start_day <= private.member_date(p_space, p_user))
      or exists (select 1 from public.free_days f where f.space_id = p_space
                   and f.day between private.member_date(p_space, p_user) - 1 and private.member_date(p_space, p_user))
    then 0
    else floor(extract(epoch from private.rules_now() - coalesce(
           (select max(td.ticked_at) from public.task_days td where td.space_id = p_space and td.owner_id = p_user),
           (select m.created_at from public.memberships m where m.space_id = p_space and m.user_id = p_user))) / 86400)::int
  end
$$;

-- The Family space's one read.
create function public.family_space(p_space uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_user uuid := private.current_user_id();
  v_family uuid;
  v_day date;
begin
  if v_user is null then raise exception 'not_signed_in' using errcode = '42501'; end if;
  v_family := private.current_family(v_user, p_space);
  if v_family is null then return null; end if;
  v_day := private.member_date(p_space, v_user);
  return (
    select jsonb_build_object(
      'id', f.id, 'name', f.name, 'target', 80,
      -- This week (Monday to yesterday), the family's average of the days it may see.
      'week_pct', (select floor(avg(r.pct))::int from public.day_results r
                    join public.buddy_family_members fm on fm.user_id = r.user_id and fm.family_id = f.id
                   where r.space_id = p_space and r.day >= v_day - (extract(isodow from v_day)::int - 1) and r.day < v_day
                     and r.status in ('perfect', 'met', 'missed')
                     and (fm.left_on is null or fm.left_on > v_day)
                     and (r.user_id = v_user or private.family_can_see(r.user_id))),
      'members', coalesce((
        select jsonb_agg(jsonb_build_object(
                 'user_id', fm.user_id, 'first_name', p.first_name, 'me', fm.user_id = v_user,
                 'buddy', coalesce(private.current_buddy(p_space, v_user) = fm.user_id, false),
                 'pct', case when fm.user_id = v_user or private.family_can_see(fm.user_id) then (
                          select case when count(*) = 0 then null
                                      else floor(count(*) filter (where d.done) * 100.0 / count(*))::int end
                            from private.tasks_on(p_space, fm.user_id, private.member_date(p_space, fm.user_id)) t
                            left join public.task_days d on d.task_id = t.id and d.day = private.member_date(p_space, fm.user_id)) end,
                 'quiet_days', case when fm.user_id <> v_user and private.family_can_see(fm.user_id)
                                    then private.quiet_days(p_space, fm.user_id) end)
                 order by fm.user_id <> v_user, p.first_name)
          from public.buddy_family_members fm
          join public.profiles p on p.id = fm.user_id
         where fm.family_id = f.id and fm.joined_on <= v_day and (fm.left_on is null or fm.left_on > v_day)), '[]'::jsonb)
    )
    from public.buddy_families f where f.id = v_family
  );
end;
$$;

-- Posts to the member's current family thread.
create function public.post_family_message(p_space uuid, p_body text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := private.current_user_id();
  v_family uuid;
  v_id uuid;
begin
  if v_user is null then raise exception 'not_signed_in' using errcode = '42501'; end if;
  v_family := private.current_family(v_user, p_space);
  if v_family is null then raise exception 'no_family' using errcode = 'P0001'; end if;
  if char_length(btrim(coalesce(p_body, ''))) = 0 then raise exception 'empty' using errcode = 'P0001'; end if;
  insert into public.family_posts (space_id, family_id, author_id, kind, body)
  values (p_space, v_family, v_user, 'text', left(btrim(p_body), 1000))
  returning id into v_id;
  return v_id;
end;
$$;

-- A nudge to someone in the member's family: 'sent', 'too_soon' (under 2 hours since the last
-- one to them) or 'limit' (3 to them today). Each one reaches them once, as a notification.
create function public.nudge_family_member(p_space uuid, p_member uuid)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := private.current_user_id();
  v_now timestamptz := private.rules_now();
  v_family uuid;
  v_today date;
  v_quiet boolean;
  v_id uuid;
  v_name text;
begin
  if v_user is null then raise exception 'not_signed_in' using errcode = '42501'; end if;
  if p_member = v_user or not private.shares_family(p_member) then raise exception 'not_in_your_family' using errcode = 'P0001'; end if;
  v_family := private.current_family(v_user, p_space);
  v_today := private.member_date(p_space, v_user);
  if exists (select 1 from public.family_nudges where from_id = v_user and to_id = p_member and created_at > v_now - interval '2 hours') then
    return 'too_soon';
  end if;
  if (select count(*) from public.family_nudges where from_id = v_user and to_id = p_member
        and (created_at at time zone private.member_time_zone(p_space, v_user))::date = v_today) >= 3 then
    return 'limit';
  end if;
  v_quiet := private.family_can_see(p_member) and private.quiet_days(p_space, p_member) >= 2;
  insert into public.family_nudges (space_id, family_id, from_id, to_id, quiet, created_at)
  values (p_space, v_family, v_user, p_member, v_quiet, v_now)
  returning id into v_id;
  select first_name into v_name from public.profiles where id = v_user;
  perform private.queue_notification(p_space, p_member, 'system',
    left(format('%s is checking on you', coalesce(v_name, 'Your family')), 80),
    'A nudge from your family. Open your day and tick one thing.', '/today', 'nudge:' || v_id);
  if v_quiet then
    -- Checking on a quiet family member: 10 XP, once a day per member (C10).
    insert into public.xp_ledger (space_id, user_id, amount, reason, key)
    values (p_space, v_user, 10, 'quiet_check', format('quiet-check:%s:%s', p_member, v_today))
    on conflict do nothing;
  end if;
  return 'sent';
end;
$$;

-- Twice a week, a check-in prompt in every family thread (Monday and Thursday, 8am Lagos).
create function private.post_family_prompts()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_today date := (private.rules_now() at time zone 'Africa/Lagos')::date;
  v_body text;
  v_count integer;
begin
  v_body := case extract(isodow from v_today)
    when 1 then 'Monday check-in: what''s the one thing you''re focusing on this week?'
    when 4 then 'Thursday check-in: how is your week going? Share a win, or say where you need a hand.'
  end;
  if v_body is null then return 0; end if;
  insert into public.family_posts (space_id, family_id, author_id, kind, body, created_at)
  select f.space_id, f.id, null, 'prompt', v_body, private.rules_now()
    from public.buddy_families f
    join public.spaces sp on sp.id = f.space_id and sp.status = 'active'
   where f.archived_at is null
     and not exists (select 1 from public.family_posts fp where fp.family_id = f.id and fp.kind = 'prompt'
                       and (fp.created_at at time zone 'Africa/Lagos')::date = v_today);
  get diagnostics v_count = row_count;
  return v_count;
end;
$$;
select cron.schedule('wmt-family-prompts', '0 7 * * 1,4', 'select private.post_family_prompts()');

-- RLS: the family reads its own thread (until the day after someone leaves, C8), and the Space's
-- owner and admins can read it for moderation, as with families (D-07); nobody writes directly.
-- Each member sees the nudges they sent or got; owners and admins see the Space's.
alter table public.family_posts enable row level security;
alter table public.family_nudges enable row level security;
revoke all on public.family_posts, public.family_nudges from public, anon, authenticated;
grant select on public.family_posts, public.family_nudges to authenticated;
create policy family_posts_select on public.family_posts for select to authenticated
  using (private.is_family_member(family_id) or private.has_role(space_id, '{owner,admin}'));
create policy family_nudges_select on public.family_nudges for select to authenticated
  using (from_id = (select private.current_user_id()) or to_id = (select private.current_user_id())
         or private.has_role(space_id, '{owner,admin}'));

revoke execute on function private.quiet_days(uuid, uuid), private.post_family_prompts() from public, anon, authenticated;
revoke execute on function public.family_space(uuid), public.post_family_message(uuid, text), public.nudge_family_member(uuid, uuid)
  from public, anon;
grant execute on function public.family_space(uuid), public.post_family_message(uuid, text), public.nudge_family_member(uuid, uuid)
  to authenticated;
