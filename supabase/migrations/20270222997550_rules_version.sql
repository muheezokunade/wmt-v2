-- PRAYERS-APART: the rules version (Reviewer, #830 27 Dec 17:32). Terms promises notice of a change, not a new agreement.
-- So from the Space's prayers_apart_from, a member who agrees to the rules is recorded against version '2027-01', on their
-- own calendar day; before it, and while no date is set, '2026-12' as now.
-- Reviewer, c704: by the same day Welcome uses to show the new words (#988, Welcome.tsx's rules step): the member's first
-- day, their date plus one. So someone who agrees on 31 December, reading the new words, is recorded under '2027-01'.
-- Change one, change the other: prayers_apart_rules_version.test.sql and Welcome's test name each other. Members who already agreed aren't asked again:
-- setup (complete_onboarding) accepts an agreement to any version of this Space's rules, so someone who agreed on
-- 31 December and finishes setting up on 1 January carries on. Where it's kept: covenant_acceptances.version, as before.
create function private.covenant_version(p_space uuid, p_user uuid)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select case when s.prayers_apart_from is not null
               and (private.rules_now() at time zone private.member_time_zone(p_space, p_user))::date + 1 >= s.prayers_apart_from
              then '2027-01' else private.covenant_version() end
    from (select (select x.prayers_apart_from from public.space_settings x where x.space_id = p_space) as prayers_apart_from) s;
$$;
revoke execute on function private.covenant_version(uuid, uuid) from public, anon, authenticated;

-- SHOWN (Reviewer, #830 28 Dec 12:59): what we keep is the version of the rules the person was shown. The date alone can't
-- know that: an app opened before the release shows the old words, and its "I commit" must not be kept as '2027-01'.
-- So Welcome says which version was on its screen (p_shown), and '2027-01' is kept only when it says so AND the date agrees
-- (private.covenant_version above). Anything else, nothing sent included (yesterday's app calls with p_space alone), keeps
-- '2026-12'. An unknown version is refused. One function only: the one-argument version is dropped here, with the same grants.
drop function public.accept_covenant(uuid);
create function public.accept_covenant(p_space uuid, p_shown text default null)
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
  if p_shown is not null and p_shown not in ('2026-12', '2027-01') then
    raise exception 'unknown_rules_version' using errcode = '22023';
  end if;
  insert into public.covenant_acceptances (space_id, user_id, version)
  values (p_space, v_user,
          case when p_shown = '2027-01' and private.covenant_version(p_space, v_user) = '2027-01' then '2027-01'
               else private.covenant_version() end)
  on conflict (space_id, user_id, version) do update set version = excluded.version
  returning accepted_at into v_at;
  return v_at;
end;
$$;
revoke execute on function public.accept_covenant(uuid, text) from public, anon;
grant execute on function public.accept_covenant(uuid, text) to authenticated;

do $$
declare
  f regprocedure := 'public.complete_onboarding(uuid)'::regprocedure;
  v_old text := pg_get_functiondef(f);
  v_new text := replace(v_old, 'where space_id = p_space and user_id = v_user and version = private.covenant_version()) then',
                                'where space_id = p_space and user_id = v_user) then   -- PRAYERS-APART: any version of these rules');
begin
  if v_new = v_old then raise exception 'PRAYERS-APART: complete_onboarding has changed; update the rules-version patch'; end if;
  execute v_new;
end $$;
