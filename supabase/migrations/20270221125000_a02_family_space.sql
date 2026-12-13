-- A-02 (#332): a Buddy Family's view of a member stays inside the Space the family belongs to, and
-- family consent belongs to one membership.
--
-- Before: private.shares_family(p_user) matched any family the two people shared, in any Space, and
-- private.family_can_see(p_user) used the profile's one app-wide consent. So a member of Spaces A and B
-- who shared a family with someone in A showed that person their Space B goals, actions, days and
-- family-shared journal, and consent given in one Space counted in every Space.
--
-- After:
--   * memberships.family_visibility_at is the consent, per Space. It is backfilled from the profile
--     for the memberships that already existed when the member consented; a membership started later
--     needs its own consent.
--   * private.shares_family(p_user, p_space) and private.family_can_see(p_user, p_space) look only at
--     families in p_space and the member's consent on their p_space membership. The one-argument
--     versions are dropped, so nothing can call the check without a Space.
--   * Every policy and function that used them passes the row's or the call's Space.
--   * public.give_family_consent(p_space) consents for one Space. Without a Space it works only for a
--     member of exactly one Space and raises space_needed otherwise. complete_onboarding checks the
--     consent on that Space's membership. profiles.family_visibility_at is still set, as a record of the
--     first consent, but grants nothing.

-- 1. Consent per membership, backfilled.
alter table public.memberships add column family_visibility_at timestamptz;
comment on column public.memberships.family_visibility_at is
  'A-02: when the member agreed that their Buddy Family in this Space may see their progress. Set only by give_family_consent.';

update public.memberships m
   set family_visibility_at = p.family_visibility_at
  from public.profiles p
 where p.id = m.user_id
   and p.family_visibility_at is not null
   and m.created_at <= p.family_visibility_at;

-- 2. The Space-aware checks.
create function private.shares_family(p_user uuid, p_space uuid)
returns boolean
language sql
stable security definer
set search_path = ''
as $$
  select exists (
    select 1
      from public.buddy_family_members mine
      join public.buddy_family_members theirs on theirs.family_id = mine.family_id
     where mine.user_id = private.current_user_id()
       and mine.space_id = p_space
       and theirs.space_id = p_space
       and theirs.user_id = p_user
       and (mine.left_on is null or mine.left_on > private.member_today(mine.user_id))
       and (theirs.left_on is null or theirs.left_on > private.member_today(mine.user_id))
  )
$$;

create function private.family_can_see(p_user uuid, p_space uuid)
returns boolean
language sql
stable security definer
set search_path = ''
as $$
  select private.shares_family(p_user, p_space)
     and exists (select 1 from public.memberships
                  where space_id = p_space and user_id = p_user and status = 'active'
                    and family_visibility_at is not null)
$$;

revoke all on function private.shares_family(uuid, uuid) from public, anon;
revoke all on function private.family_can_see(uuid, uuid) from public, anon;
grant execute on function private.shares_family(uuid, uuid) to authenticated;
grant execute on function private.family_can_see(uuid, uuid) to authenticated;

-- 3. Policies: the row's own Space.
alter policy goals_select on public.goals using (
  owner_id = (select private.current_user_id())
  or private.has_role(space_id, '{owner,admin}')
  or private.family_can_see(owner_id, space_id));
alter policy tasks_select on public.tasks using (
  owner_id = (select private.current_user_id())
  or private.has_role(space_id, '{owner,admin}')
  or private.family_can_see(owner_id, space_id));
alter policy task_days_select on public.task_days using (
  owner_id = (select private.current_user_id())
  or private.has_role(space_id, '{owner,admin}')
  or private.family_can_see(owner_id, space_id));
alter policy day_results_select on public.day_results using (
  user_id = (select private.current_user_id())
  or private.has_role(space_id, '{owner,admin}')
  or private.family_can_see(user_id, space_id));
-- A voice note on a family post: the post's own family, as family_posts_select allows.
alter policy files_select_family_voice on public.files using (
  kind = 'post_voice_note'
  and exists (select 1 from public.family_posts fp
               where fp.voice_file_id = files.id
                 and fp.author_id is not null
                 and private.is_family_member(fp.family_id)));

-- 4. Functions: the call's own Space. journal_shared_with_me already takes it.
create or replace function private.journal_shared_with_me(p_space uuid, p_user uuid, p_share text[])
returns boolean
language sql
stable security definer
set search_path = ''
as $$
  select ('family' = any (p_share) and private.shares_family(p_user, p_space))
      or ('buddy' = any (p_share) and private.is_current_buddy(p_space, p_user))
      or ('mentor' = any (p_share) and private.is_current_mentor(p_space, p_user))
$$;

-- my_day, family_space, nudge_family_member and my_weekly_story each take p_space and read only that
-- Space's family; their bodies are kept as they are with the Space passed to the check.
do $$
declare
  f regprocedure;
  def text;
begin
  foreach f in array array[
    'public.my_day(uuid)'::regprocedure,
    'public.family_space(uuid)'::regprocedure,
    'public.nudge_family_member(uuid,uuid)'::regprocedure,
    'public.my_weekly_story(uuid)'::regprocedure]
  loop
    def := pg_get_functiondef(f);
    def := regexp_replace(def, 'private\.family_can_see\(([a-z_.]+)\)', 'private.family_can_see(\1, p_space)', 'g');
    def := regexp_replace(def, 'private\.shares_family\(([a-z_.]+)\)', 'private.shares_family(\1, p_space)', 'g');
    if def ~ 'private\.(family_can_see|shares_family)\([a-z_.]+\)' then
      raise exception 'A-02: % still has a family check without a Space', f;
    end if;
    execute def;
  end loop;
end $$;

-- 5. Nothing is left that checks a family without a Space.
drop function private.family_can_see(uuid);
drop function private.shares_family(uuid);

-- 6. Consent for one Space.
drop function public.give_family_consent();
create function public.give_family_consent(p_space uuid default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := private.current_user_id();
  v_space uuid := p_space;
begin
  if v_user is null then raise exception 'not_signed_in' using errcode = '42501'; end if;
  if v_space is null then
    -- Only a member of exactly one Space can mean that Space without naming it.
    if (select count(*) from public.memberships where user_id = v_user and status = 'active') <> 1 then
      raise exception 'space_needed' using errcode = 'P0001';
    end if;
    select space_id into v_space from public.memberships where user_id = v_user and status = 'active';
  end if;
  if not private.is_member(v_space) then raise exception 'not_allowed' using errcode = '42501'; end if;

  update public.memberships set family_visibility_at = coalesce(family_visibility_at, now())
   where space_id = v_space and user_id = v_user and status = 'active';
  update public.profiles set family_visibility_at = coalesce(family_visibility_at, now()) where id = v_user;
  insert into public.audit_log (space_id, actor_id, action, target_table, target_id, details)
  values (v_space, v_user, 'consent.family_visibility', 'memberships', v_user, jsonb_build_object('given_at', now()));
end;
$$;
revoke all on function public.give_family_consent(uuid) from public, anon;
grant execute on function public.give_family_consent(uuid) to authenticated, service_role;

-- complete_onboarding: the consent on this Space's membership.
do $$
declare
  def text := pg_get_functiondef('public.complete_onboarding(uuid)'::regprocedure);
  old text := 'if p.family_visibility_at is null then raise exception ''consent_needed''';
begin
  if position(old in def) = 0 then raise exception 'A-02: complete_onboarding consent check not found'; end if;
  def := replace(def, old,
    'if not exists (select 1 from public.memberships where space_id = p_space and user_id = v_user'
    || ' and status = ''active'' and family_visibility_at is not null) then raise exception ''consent_needed''');
  execute def;
end $$;
