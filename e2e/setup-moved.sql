-- D-11: the moved test member (e2e/setup-signup.mjs) made as the move makes a member: their name and
-- Brother/Sister from the old app, an active WMT membership, a family (their own, named for this
-- run), and a migration.id_map row, whose trigger marks their welcome as from the old app.
-- psql -v moved=<user id> -v tag=<pr tag> -f e2e/setup-moved.sql. STAGING ONLY (the workflow refuses production).
\set ON_ERROR_STOP on
\if :{?moved}
\else
  \echo 'Pass -v moved=<user id>'
  \quit
\endif
\if :{?tag}
\else
  \set tag local
\endif
-- Before its migration reaches staging (on merge), there's nothing to mark: say so and change nothing.
select count(*) = 1 as ready from information_schema.columns
 where table_schema = 'public' and table_name = 'onboarding' and column_name = 'from_old_app' \gset
\if :ready
\else
  \echo 'from_old_app is not on staging yet (its migration applies on merge): the moved-member test will skip.'
  \quit
\endif
begin;
update public.profiles set first_name = 'Maryam', gender = 'sister' where id = :'moved';
insert into public.memberships (space_id, user_id, role, status)
select id, :'moved', 'member', 'active' from public.spaces where slug = 'wmt'
on conflict (user_id, space_id) do nothing;
with f as (
  insert into public.buddy_families (space_id, name)
  select id, left('QA moved ' || :'tag' || ' ' || to_char(now(), 'HH24MISS'), 40) from public.spaces where slug = 'wmt'
  returning id, space_id
)
insert into public.buddy_family_members (space_id, family_id, user_id, joined_on)
select space_id, id, :'moved', current_date - 30 from f;
-- A staging dump can capture this mapping mid-test. Real old Auth IDs are UUIDs.
-- Use a deterministic synthetic UUID so cleanup can recognise only our mapping.
-- Exercise the same cast as rerun_beta_payments without printing the identifier.
insert into migration.id_map (old_table, old_id, new_id)
values ('users', md5('e2e-moved-' || :'moved'::uuid::text)::uuid::text, :'moved')
returning old_id::uuid is not null as valid_old_uuid \gset
select count(*) as moved_member_marked from public.onboarding where user_id = :'moved' and from_old_app;
commit;
