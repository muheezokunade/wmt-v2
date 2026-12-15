-- D-13: the family pair (e2e/setup-signup.mjs) for e2e/family.spec.ts. STAGING ONLY.
-- Zaynab: a member who finished her welcome (name, Sister, 18+, covenant, consent). Hafsa: in the
-- same family, consented, a member for 3 days with no tick, so she shows as quiet. Their own family.
-- psql -v member=<id> -v quiet=<id> -v tag=<pr tag> -f e2e/setup-family.sql
\set ON_ERROR_STOP on
\if :{?member}
\else
  \echo 'Pass -v member=<id> -v quiet=<id>'
  \quit
\endif
\if :{?tag}
\else
  \set tag local
\endif
begin;
update public.profiles set first_name = 'Zaynab', gender = 'sister', adult_confirmed_at = now(), family_visibility_at = now()
 where id = :'member';
update public.profiles set first_name = 'Hafsa', gender = 'sister', adult_confirmed_at = now(), family_visibility_at = now()
 where id = :'quiet';
insert into public.memberships (space_id, user_id, role, status, created_at)
select id, :'member', 'member', 'active', now() - interval '20 days' from public.spaces where slug = 'wmt'
on conflict (user_id, space_id) do nothing;
insert into public.memberships (space_id, user_id, role, status, created_at)
select id, :'quiet', 'member', 'active', now() - interval '3 days 2 hours' from public.spaces where slug = 'wmt'
on conflict (user_id, space_id) do nothing;
-- A-02: the family consent is per Space. Guarded so this also runs on a database without A-02 yet.
select exists (select 1 from information_schema.columns
                where table_schema = 'public' and table_name = 'memberships' and column_name = 'family_visibility_at') as a02 \gset
\if :a02
update public.memberships set family_visibility_at = coalesce(family_visibility_at, now())
 where user_id in (:'member', :'quiet') and space_id = (select id from public.spaces where slug = 'wmt');
\endif
insert into public.covenant_acceptances (space_id, user_id, version)
select id, :'member', private.covenant_version() from public.spaces where slug = 'wmt'
on conflict do nothing;
insert into public.onboarding (space_id, user_id, step, completed_at)
select id, :'member', 6, now() from public.spaces where slug = 'wmt'
on conflict (space_id, user_id) do update set step = 6, completed_at = now();
with f as (
  insert into public.buddy_families (space_id, name)
  select id, left('QA family ' || :'tag' || ' ' || to_char(now(), 'HH24MISS'), 40) from public.spaces where slug = 'wmt'
  returning id, space_id
)
insert into public.buddy_family_members (space_id, family_id, user_id, joined_on)
select f.space_id, f.id, u.id, current_date - 20 from f cross join (values (:'member'::uuid), (:'quiet'::uuid)) u(id);
commit;
