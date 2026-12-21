-- Read-only (Muheez, 22 Dec): moved members who haven't signed in to the new app, for him to follow up with.
-- PRIVATE: lists members, so go-live encrypts the whole output to ops/oneoff-recipient.pem. Delete after use.
-- "signed up another way": another account with the same first name has signed in and wasn't moved, so she or he may
-- already be here under a different email. A hint to check, not proof.
begin transaction read only;
with moved as (
  select p.id, p.first_name, p.deletion_requested_at, u.email, u.last_sign_in_at
    from migration.id_map m
    join public.profiles p on p.id = m.new_id
    join auth.users u on u.id = p.id
   where m.old_table = 'users'
)
select count(*) as moved, count(last_sign_in_at) as signed_in, count(*) - count(last_sign_in_at) as not_signed_in from moved;

with moved as (
  select p.id, p.first_name, p.deletion_requested_at, u.email, u.last_sign_in_at
    from migration.id_map m
    join public.profiles p on p.id = m.new_id
    join auth.users u on u.id = p.id
   where m.old_table = 'users'
)
select coalesce((select string_agg(distinct f.name, ', ') from public.buddy_family_members bm
                   join public.buddy_families f on f.id = bm.family_id
                  where bm.user_id = mv.id and bm.left_on is null), '-') as family,
       mv.first_name, mv.email,
       exists (select 1 from public.profiles p2 join auth.users u2 on u2.id = p2.id
                where lower(btrim(p2.first_name)) = lower(btrim(mv.first_name)) and p2.id <> mv.id
                  and u2.last_sign_in_at is not null and not exists (select 1 from moved m2 where m2.id = p2.id)) as signed_up_another_way,
       mv.deletion_requested_at is not null as asked_to_delete
  from moved mv
 where mv.last_sign_in_at is null
 order by 1, 2;
rollback;
