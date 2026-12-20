-- Read-only (Muheez 20 Dec 23:13): who missed 20 Dec on v2, and why.
with moved as (select m.new_id as id from migration.id_map m join public.profiles p on p.id = m.new_id where m.old_table = 'users')
select r.status, count(*) as members,
       count(*) filter (where u.last_sign_in_at is null) as never_signed_in,
       count(*) filter (where u.last_sign_in_at is not null and r.tasks_done = 0) as signed_in_no_ticks,
       count(*) filter (where r.tasks_done > 0) as ticked_some,
       round(avg(r.pct)) as avg_pct
  from public.day_results r
  join moved mv on mv.id = r.user_id
  left join auth.users u on u.id = r.user_id
 where r.day = date '2026-12-20'
 group by r.status order by r.status;
with moved as (select m.new_id as id from migration.id_map m join public.profiles p on p.id = m.new_id where m.old_table = 'users')
select p.first_name, r.status, r.tasks_done || '/' || r.tasks_total as done, r.pct, r.must_missed,
       case when u.last_sign_in_at is null then 'never signed in' else to_char(u.last_sign_in_at at time zone 'Africa/Lagos', 'DD Mon HH24:MI') end as signed_in
  from public.day_results r join moved mv on mv.id = r.user_id join public.profiles p on p.id = r.user_id
  left join auth.users u on u.id = r.user_id
 where r.day = date '2026-12-20' order by r.status, r.pct desc;
select count(*) as open_miss_items_for_20_dec from public.miss_items where day = date '2026-12-20' and status = 'open';
