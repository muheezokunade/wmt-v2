-- Read only, its output encrypted to the Reviewer (.private.sql), from Saturday 2 January. How many coins active members hold, before the gifts get a price.
begin transaction read only;
set local statement_timeout = '30s';
with b as (
  select m.user_id, coalesce((select c.coins from public.member_stats c where c.space_id = m.space_id and c.user_id = m.user_id), 0) as coins
    from public.memberships m join public.spaces s on s.id = m.space_id and s.slug = 'wmt' where m.status = 'active')
select count(*) as members, max(coins) as most, percentile_disc(0.5) within group (order by coins) as middle,
       count(*) filter (where coins >= 80) as c80, count(*) filter (where coins >= 400) as c400, count(*) filter (where coins >= 650) as c650, count(*) filter (where coins >= 800) as c800,
       count(*) filter (where coins >= 1000) as c1000, count(*) filter (where coins >= 1200) as c1200, count(*) filter (where coins >= 2000) as c2000, count(*) filter (where coins >= 5000) as c5000 from b;
commit;
