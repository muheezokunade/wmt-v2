-- Go live, step "owner": make the member with this first name the WMT Space's owner on production
-- (after they first sign in and give their name). F-10 seeds the Space without an owner.
-- Stops unless exactly one profile has that first name. The previous owner, if any, becomes an
-- admin (one owner per Space). Audited. Run by .github/workflows/go-live.yml with -v first_name=...
\set ON_ERROR_STOP on
begin;
-- Accounts made before the migrations ran on production have no profile: the new-user trigger
-- didn't exist yet (15 Dec: 1 account, 0 profiles). Give them the empty profile it would have made.
insert into public.profiles (id) select u.id from auth.users u on conflict (id) do nothing;
create temp table target on commit drop as
select sp.id as space_id, p.id as user_id
  from public.profiles p cross join public.spaces sp
 where sp.slug = 'wmt' and lower(btrim(p.first_name)) = lower(btrim(:'first_name'));

-- The owner signs in before any invite exists, so the app shows "open your invite link" and never
-- asks for a name (15 Dec). Fallback: a profile with no first name whose Google sign-in name starts
-- with that first name. Still exactly one, and the profile gets the first name.
create temp table google_match on commit drop as
select p.id as user_id
  from public.profiles p join auth.users u on u.id = p.id
 where p.first_name is null
   and lower(split_part(btrim(coalesce(u.raw_user_meta_data ->> 'given_name',
                                       u.raw_user_meta_data ->> 'full_name',
                                       u.raw_user_meta_data ->> 'name', '')), ' ', 1))
       = lower(btrim(:'first_name'));

insert into target (space_id, user_id)
select sp.id, g.user_id
  from google_match g cross join public.spaces sp
 where sp.slug = 'wmt'
   and not exists (select 1 from target)
   and (select count(*) from google_match) = 1;

-- Last fallback, before launch only: production has no members yet, so if exactly one profile has
-- no first name (signed in with an email code, so no Google name), that is the owner's account.
-- The run prints its email domain and creation date for Muheez to confirm.
insert into target (space_id, user_id)
select sp.id, p.id
  from public.profiles p cross join public.spaces sp
 where sp.slug = 'wmt' and p.first_name is null
   and not exists (select 1 from target)
   and (select count(*) from public.profiles where first_name is null) = 1
   and not exists (select 1 from public.memberships m where m.space_id = sp.id and m.status = 'active');

update public.profiles p set first_name = btrim(:'first_name'), updated_at = now()
  from target t where p.id = t.user_id and p.first_name is null;

do $$
declare n integer := (select count(*) from target);
begin
  if n <> 1 then raise exception 'Expected exactly one profile with that first name, found %. Profiles: % (no first name: %), sign-in accounts: %, Google-named accounts: %, active members: %',
    n, (select count(*) from public.profiles), (select count(*) from public.profiles where first_name is null),
    (select count(*) from auth.users),
    (select count(*) from auth.users where coalesce(raw_user_meta_data ->> 'full_name', raw_user_meta_data ->> 'name', '') <> ''),
    (select count(*) from public.memberships where status = 'active'); end if;
end $$;

update public.memberships m set role = 'admin'
  from target t
 where m.space_id = t.space_id and m.role = 'owner' and m.user_id <> t.user_id;
insert into public.memberships (space_id, user_id, role, status)
select space_id, user_id, 'owner', 'active' from target
on conflict (user_id, space_id) do update set role = 'owner', status = 'active';
insert into public.audit_log (space_id, actor_id, action, target_table, target_id, details)
select space_id, null, 'membership.owner_set', 'memberships', user_id, '{"by": "go-live"}'::jsonb from target;
-- So Muheez can confirm it picked his account: the email's domain only, and when it was made.
select 'The WMT Space has its owner' as done, split_part(u.email, '@', 2) as email_domain, u.created_at::date as account_created
  from target t join auth.users u on u.id = t.user_id;
commit;
