-- Read-only (Muheez, 22 Dec): each moved member who hasn't signed in, beside any other account that has the same first
-- name and has signed in, so he can tell whether they are one person. Names nobody here.
-- PRIVATE: go-live encrypts the whole output to ops/oneoff-recipient.pem. Delete after use.
begin transaction read only;
\x on
with moved as (
  select distinct m.new_id as id from migration.id_map m where m.old_table = 'users'
), people as (
  select p.id, p.first_name, lower(btrim(p.first_name)) as name_key, p.gender, p.time_zone, p.deletion_requested_at,
         u.email, u.created_at, u.last_sign_in_at, exists (select 1 from moved mv where mv.id = p.id) as moved
    from public.profiles p join auth.users u on u.id = p.id
), pairs as (
  select a.name_key from people a join people b on b.name_key = a.name_key and b.id <> a.id
   where a.moved and a.last_sign_in_at is null and not b.moved and b.last_sign_in_at is not null
)
select p.first_name, p.email, p.moved as moved_from_old_app, p.gender, p.time_zone,
       p.created_at::timestamp(0) as account_made_utc, p.last_sign_in_at::timestamp(0) as last_sign_in_utc,
       (select string_agg(distinct i.provider, ', ') from auth.identities i where i.user_id = p.id) as signs_in_with,
       (select string_agg(s.name || ' (' || m.role || ', ' || m.status || ')', '; ' order by s.name)
          from public.memberships m join public.spaces s on s.id = m.space_id where m.user_id = p.id) as spaces,
       (select string_agg(distinct f.name, ', ') from public.buddy_family_members bm join public.buddy_families f on f.id = bm.family_id
         where bm.user_id = p.id and bm.left_on is null) as family,
       (select count(*) from public.goals g where g.owner_id = p.id and g.dropped_from is null) as goals,
       (select count(*) from public.tasks t where t.owner_id = p.id and t.effective_to is null) as actions,
       (select count(*) from public.day_results r where r.user_id = p.id and r.tasks_done > 0) as days_with_ticks,
       (select max(r.day) from public.day_results r where r.user_id = p.id and r.tasks_done > 0) as last_day_with_ticks,
       (select string_agg(b.status || ', next charge ' || coalesce(b.next_charge_at::date::text, 'none'), '; ')
          from public.subscriptions b where b.user_id = p.id) as membership_fee,
       p.deletion_requested_at is not null as asked_to_delete
  from people p
 where p.name_key in (select name_key from pairs) and p.moved = (p.last_sign_in_at is null)
 order by p.name_key, p.moved desc, p.created_at;
rollback;
