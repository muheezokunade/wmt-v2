-- Go live, step "owner": make the member with this first name the WMT Space's owner on production
-- (after they first sign in and give their name). F-10 seeds the Space without an owner.
-- Stops unless exactly one profile has that first name. The previous owner, if any, becomes an
-- admin (one owner per Space). Audited. Run by .github/workflows/go-live.yml with -v first_name=...
\set ON_ERROR_STOP on
begin;
create temp table target on commit drop as
select sp.id as space_id, p.id as user_id
  from public.profiles p cross join public.spaces sp
 where sp.slug = 'wmt' and lower(btrim(p.first_name)) = lower(btrim(:'first_name'));

do $$
declare n integer := (select count(*) from target);
begin
  if n <> 1 then raise exception 'Expected exactly one profile with that first name, found %', n; end if;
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
