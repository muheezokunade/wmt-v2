-- D-11 (Builder (Claude 3), #27, 12 Dec): a fresh STAGING test member for the welcome flow.
--   psql -v user_id=<id> -v kind=new|moved [-v first_name=Maryam -v gender=sister|brother] -f ...
--
--   new    an active WMT member and nothing else, as join_space leaves a new member: on first
--          sign-in they land on /welcome/1 and go through all six steps.
--   moved  as the move makes a member (e2e/setup-moved.sql): their first name and Brother/Sister
--          from the old app, an active WMT membership, a family of their own, and a migration.id_map
--          row, whose trigger marks their welcome as from the old app: the short welcome (1, 5, 6).
--
-- Refuses any account that isn't a qa-proof test address. Audited. Prints no email address.
\set ON_ERROR_STOP on
\if :{?user_id}
\else
  \echo 'Pass -v user_id=<test account id>'
  \quit
\endif
\if :{?kind}
\else
  \set kind 'new'
\endif
\if :{?first_name}
\else
  \set first_name 'Maryam'
\endif
\if :{?gender}
\else
  \set gender 'sister'
\endif

select exists (select 1 from auth.users where id = :'user_id'::uuid and email ~ '^qa-proof\+\d+@example\.test$') as is_proof,
       :'kind' in ('new', 'moved') as kind_ok,
       :'kind' = 'moved' as moved,
       :'gender' in ('sister', 'brother') as gender_ok \gset
\if :is_proof
\else
  do $$ begin raise exception 'Not a qa-proof test account: refusing.'; end $$;
\endif
\if :kind_ok
\else
  do $$ begin raise exception 'kind must be new or moved.'; end $$;
\endif

begin;
insert into public.memberships (space_id, user_id, role, status)
select id, :'user_id'::uuid, 'member', 'active' from public.spaces where slug = 'wmt'
on conflict (user_id, space_id) do nothing;

\if :moved
  \if :gender_ok
  \else
    do $$ begin raise exception 'gender must be sister or brother.'; end $$;
  \endif
  update public.profiles set first_name = btrim(:'first_name'), gender = :'gender' where id = :'user_id';
  with f as (
    insert into public.buddy_families (space_id, name)
    select id, left('QA proof ' || btrim(:'first_name') || ' ' || to_char(now(), 'DD Mon HH24MI'), 40)
      from public.spaces where slug = 'wmt'
    returning id, space_id
  )
  insert into public.buddy_family_members (space_id, family_id, user_id, joined_on)
  select space_id, id, :'user_id'::uuid, current_date - 30 from f;
  -- As migration.run records a moved member: the trigger marks their welcome as from the old app.
  insert into migration.id_map (old_table, old_id, new_id) values ('users', 'qa-proof-' || :'user_id', :'user_id'::uuid);
\endif

insert into public.audit_log (space_id, actor_id, action, target_table, target_id, details)
select id, null, 'staging_proofs.d11', 'profiles', :'user_id'::uuid,
       jsonb_build_object('by', 'staging-proofs', 'staging_only', true, 'kind', :'kind')
  from public.spaces where slug = 'wmt';

\echo 'The test member now:'
select :'kind' as kind,
       coalesce(p.first_name, '(set on welcome step 1)') as first_name,
       coalesce(p.gender, '(set on welcome step 1)') as brother_or_sister,
       m.status as wmt_membership,
       coalesce(o.from_old_app, false) as from_old_app,
       case when coalesce(o.from_old_app, false) then 'short welcome: steps 1, 5, 6'
            else 'full welcome: steps 1 to 6' end as welcome,
       (select f.name from public.buddy_family_members fm join public.buddy_families f on f.id = fm.family_id
         where fm.user_id = p.id and fm.left_on is null limit 1) as family
  from public.profiles p
  join public.memberships m on m.user_id = p.id and m.space_id = (select id from public.spaces where slug = 'wmt')
  left join public.onboarding o on o.user_id = p.id and o.space_id = m.space_id
 where p.id = :'user_id';
commit;
