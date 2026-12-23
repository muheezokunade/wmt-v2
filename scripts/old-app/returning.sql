-- Read-only, on the old app (Muheez, 23 Dec): the stopped members who come back in January, before their move is built.
-- Its whole output is encrypted (old-app-lookup.yml). It names nobody: members are found by part of a hash, so it can
-- also find one or two who aren't on the list; the Reviewer leaves those out.
begin transaction read only;
set local statement_timeout = '40s';
\pset pager off
with wanted as (
  select u.id, u.username, u.is_active, u.is_admin, u.created_at::date as joined
    from public.users u
   where left(md5(lower(u.username)), 3) in ('603', '8be', '57d', '13c', 'fd5', 'edd', 'd78', '85b', 'b5d', 'afb', '733', 'd6c')
)
select w.username, p.display_name, p.gender, w.is_active, w.is_admin, w.joined, md5(w.id::text) as ref,
       (select max(c.date) from public.checkins c where c.user_id = w.id and c.completed) as last_tick,
       (select count(*) from public.checkins c where c.user_id = w.id) as ticks,
       (select count(*) from public.goals g where g.user_id = w.id and (g.end_date is null or g.end_date >= date '2026-12-24')) as goals_still_open,
       (select count(*) from public.penalties x where x.user_id = w.id and x.settled_at is null) as owed,
       (select f.name from public.wmt_family_members m join public.wmt_families f on f.id = m.family_id where m.user_id = w.id limit 1) as family,
       (select max(m.month_start) from public.membership_payments m where m.user_id = w.id and m.confirmed) as last_paid_month
  from wanted w left join public.user_profiles p on p.user_id = w.id
 order by lower(w.username);
rollback;
