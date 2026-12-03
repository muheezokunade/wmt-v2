-- Staging only, for Muheez's testing (reviewer's request on #27, Dec-37). Run by
-- .github/workflows/staging-tools.yml with psql -v first_name=... -v do_owner=... -v do_tasks=...
--
-- 1. Makes the member the WMT Space's owner (the old owner becomes an admin; one owner per Space).
-- 2. Makes their actions that start after today start today, in their own time zone, so they can
--    tick today. New actions still start tomorrow for everyone else (Dec-37).
-- Finds the member by first name and stops unless exactly one active WMT member has it.
\set ON_ERROR_STOP on
begin;

create temp table target on commit drop as
select m.space_id, m.user_id, (now() at time zone private.member_time_zone(m.space_id, m.user_id))::date as today
  from public.memberships m
  join public.spaces sp on sp.id = m.space_id and sp.slug = 'wmt'
  join public.profiles p on p.id = m.user_id
 where m.status = 'active' and lower(p.first_name) = lower(:'first_name');

do $$
declare n integer := (select count(*) from target);
begin
  if n <> 1 then raise exception 'Expected exactly one active WMT member with that first name, found %', n; end if;
end $$;

-- 1. Owner
\if :do_owner
update public.memberships m set role = 'admin'
  from target t
 where m.space_id = t.space_id and m.role = 'owner' and m.status = 'active' and m.user_id <> t.user_id;
update public.memberships m set role = 'owner'
  from target t
 where m.space_id = t.space_id and m.user_id = t.user_id;
insert into public.audit_log (space_id, actor_id, action, target_table, target_id, details)
select space_id, null, 'membership.owner_set', 'memberships', user_id, '{"by": "staging-tools", "staging_only": true}'::jsonb
  from target;
\endif

-- 2. Tasks start today
\if :do_tasks
with moved as (
  update public.tasks k set effective_from = t.today
    from target t
   where k.space_id = t.space_id and k.owner_id = t.user_id
     and k.effective_from > t.today
     and (k.effective_to is null or k.effective_to >= t.today)
  returning k.id
)
insert into public.audit_log (space_id, actor_id, action, target_table, target_id, details)
select space_id, null, 'tasks.start_today', 'tasks', user_id,
       jsonb_build_object('by', 'staging-tools', 'staging_only', true, 'tasks', (select count(*) from moved))
  from target;
\endif

select m.role as wmt_role, t.today,
       (select count(*) from public.tasks k
         where k.owner_id = t.user_id and k.space_id = t.space_id
           and k.effective_from <= t.today and (k.effective_to is null or k.effective_to >= t.today)) as actions_today
  from target t join public.memberships m on m.space_id = t.space_id and m.user_id = t.user_id;

commit;
