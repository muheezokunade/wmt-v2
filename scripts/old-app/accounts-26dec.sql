-- Read-only, on the old app (Muheez, 26 Dec: move the deactivated accounts, but only those with real records): what each account
-- has there. Its whole output is encrypted (old-app-lookup.yml). It names nobody, and shows no email or number. Who has already
-- moved is told from v2's side (scripts/oneoff/2026-12-26-moved-refs.private.sql), by the hash.
begin transaction read only;
set local statement_timeout = '50s';
\pset pager off
\pset format unaligned
\pset fieldsep '|'
with ticks as (
  select c.user_id, count(*) filter (where c.completed) as ticks, count(distinct c.date) filter (where c.completed) as days,
         min(c.date) filter (where c.completed) as first_tick, max(c.date) filter (where c.completed) as last_tick
    from public.checkins c group by c.user_id
), goals as (select g.user_id, count(*) as goals from public.goals g group by g.user_id
), paid as (
  select p.user_id, count(*) as months, max(p.month_start) as last_paid_month from public.membership_payments p
   where p.confirmed group by p.user_id
)
select md5(u.id::text) as ref, md5(lower(btrim(u.email))) as mail_ref, u.username, p.display_name, p.gender, u.is_active, u.is_admin,
       u.created_at::date as joined, coalesce(t.ticks, 0) as ticks, coalesce(t.days, 0) as days, t.first_tick, t.last_tick,
       coalesce(g.goals, 0) as goals, coalesce(m.months, 0) as months_paid, m.last_paid_month,
       (select f.name from public.wmt_family_members x join public.wmt_families f on f.id = x.family_id where x.user_id = u.id limit 1) as family
  from public.users u
  left join public.user_profiles p on p.user_id = u.id
  left join ticks t on t.user_id = u.id left join goals g on g.user_id = u.id left join paid m on m.user_id = u.id
 order by coalesce(t.days, 0) desc, u.username;
rollback;
