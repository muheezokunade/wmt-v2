-- D-11: the first 10 days (07 App Spec C20; canvas "First 10 days" 1 to 6).
--
-- Six chatty steps after joining: name and Brother/Sister with 18+ (DEC-26, DEC-33), what you
-- want to make progress on, what gets in the way, a starter plan of 3 to 5 actions (they start
-- tomorrow, DEC-29), the covenant, and a separate screen asking consent for the Buddy Family to
-- see your goals and days (DEC-15), then the family reveal. "Save and finish later" keeps the
-- answers; the app shows a checklist on Today until it's done.
--
-- What is stored: one onboarding row per member and Space (answers, step, completed_at); every
-- covenant acceptance with its date and version; the family consent as profiles.family_visibility_at
-- (D-07 reads it) plus an audit line. Finishing needs a first name, Brother/Sister, 18+, the
-- current covenant and the family consent.

create table public.onboarding (
  space_id      uuid not null references public.spaces (id) on delete cascade,
  user_id       uuid not null references public.profiles (id) on delete cascade,
  step          smallint not null default 1 check (step between 1 and 6),
  focus         text[] not null default '{}' check (cardinality(focus) <= 12),
  blockers      text[] not null default '{}' check (cardinality(blockers) <= 8),
  completed_at  timestamptz,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  primary key (space_id, user_id)
);
create trigger onboarding_updated_at before update on public.onboarding
  for each row execute function private.set_updated_at();

create table public.covenant_acceptances (
  id           uuid primary key default gen_random_uuid(),
  space_id     uuid not null references public.spaces (id) on delete cascade,
  user_id      uuid not null references public.profiles (id) on delete cascade,
  version      text not null check (char_length(version) between 1 and 40),
  accepted_at  timestamptz not null default now(),
  constraint covenant_acceptances_once unique (space_id, user_id, version)
);

-- The covenant members accept now. Changing the wording means a new version, and members
-- accept it again (D-11 asks only on joining; later versions come with the rules screen).
create function private.covenant_version()
returns text
language sql
immutable
set search_path = ''
as $$ select '2026-12' $$;

-- Saves where the member is and their answers ("Save and finish later").
create function public.save_onboarding(p_space uuid, p_step integer, p_focus text[] default null, p_blockers text[] default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := private.current_user_id();
begin
  if v_user is null or not private.is_member(p_space) then raise exception 'not_allowed' using errcode = '42501'; end if;
  insert into public.onboarding as o (space_id, user_id, step, focus, blockers)
  values (p_space, v_user, greatest(1, least(p_step, 6)), coalesce(p_focus, '{}'), coalesce(p_blockers, '{}'))
  on conflict (space_id, user_id) do update
    set step = greatest(o.step, excluded.step),
        focus = coalesce(p_focus, o.focus),
        blockers = coalesce(p_blockers, o.blockers);
end;
$$;

create function public.accept_covenant(p_space uuid)
returns timestamptz
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := private.current_user_id();
  v_at timestamptz;
begin
  if v_user is null or not private.is_member(p_space) then raise exception 'not_allowed' using errcode = '42501'; end if;
  insert into public.covenant_acceptances (space_id, user_id, version)
  values (p_space, v_user, private.covenant_version())
  on conflict (space_id, user_id, version) do update set version = excluded.version
  returning accepted_at into v_at;
  return v_at;
end;
$$;

-- DEC-15: the member agrees that their Buddy Family sees their goals, daily actions and day
-- results. Kept as profiles.family_visibility_at (D-07) and an audit line.
create function public.give_family_consent()
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := private.current_user_id();
begin
  if v_user is null then raise exception 'not_signed_in' using errcode = '42501'; end if;
  update public.profiles set family_visibility_at = coalesce(family_visibility_at, now()) where id = v_user;
  insert into public.audit_log (space_id, actor_id, action, target_table, target_id, details)
  values (null, v_user, 'consent.family_visibility', 'profiles', v_user, jsonb_build_object('given_at', now()));
end;
$$;

-- Finishing: everything the rules need is in place.
create function public.complete_onboarding(p_space uuid)
returns timestamptz
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := private.current_user_id();
  p public.profiles;
  v_at timestamptz;
begin
  if v_user is null or not private.is_member(p_space) then raise exception 'not_allowed' using errcode = '42501'; end if;
  select * into p from public.profiles where id = v_user;
  if coalesce(btrim(p.first_name), '') = '' then raise exception 'name_needed' using errcode = 'P0001'; end if;
  if p.gender is null then raise exception 'gender_needed' using errcode = 'P0001'; end if;
  if p.adult_confirmed_at is null then raise exception 'adult_needed' using errcode = 'P0001'; end if;
  if not exists (select 1 from public.covenant_acceptances
                  where space_id = p_space and user_id = v_user and version = private.covenant_version()) then
    raise exception 'covenant_needed' using errcode = 'P0001';
  end if;
  if p.family_visibility_at is null then raise exception 'consent_needed' using errcode = 'P0001'; end if;
  insert into public.onboarding as o (space_id, user_id, step, completed_at)
  values (p_space, v_user, 6, now())
  on conflict (space_id, user_id) do update set step = 6, completed_at = coalesce(o.completed_at, now())
  returning completed_at into v_at;
  return v_at;
end;
$$;

-- RLS: a member sees their own; owners and admins see their Space's (A-02).
alter table public.onboarding enable row level security;
alter table public.covenant_acceptances enable row level security;
revoke all on public.onboarding, public.covenant_acceptances from public, anon, authenticated;
grant select on public.onboarding, public.covenant_acceptances to authenticated;
create policy onboarding_select on public.onboarding for select to authenticated
  using (user_id = (select private.current_user_id()) or private.has_role(space_id, '{owner,admin}'));
create policy covenant_acceptances_select on public.covenant_acceptances for select to authenticated
  using (user_id = (select private.current_user_id()) or private.has_role(space_id, '{owner,admin}'));

revoke execute on function public.save_onboarding(uuid, integer, text[], text[]), public.accept_covenant(uuid),
  public.give_family_consent(), public.complete_onboarding(uuid) from public, anon;
grant execute on function public.save_onboarding(uuid, integer, text[], text[]), public.accept_covenant(uuid),
  public.give_family_consent(), public.complete_onboarding(uuid) to authenticated;
