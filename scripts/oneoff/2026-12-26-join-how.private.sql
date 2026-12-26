-- Read-only (Muheez, 26 Dec: sign-ups open today). How did everyone who joined since 26 December get in: the Join page, an
-- invite, or a move? One new member has no place saved, which the Join page asks for.
-- PRIVATE: go-live encrypts the whole output to ops/oneoff-recipient.pem. Names nobody here. Delete after use.
begin transaction read only;
set local statement_timeout = '30s';
\pset pager off
\echo 'Joined since 26 December'
select to_char(a.created_at at time zone 'Africa/Lagos', 'Dy HH24:MI:SS') as at, p.first_name, u.email,
       coalesce(a.details ->> 'via', 'invite or other') as via,
       (select string_agg(k, ',' order by k) from jsonb_object_keys(a.details) k) as detail_names,
       (a.actor_id = m.user_id) as by_themselves
  from public.audit_log a join public.memberships m on m.id = a.target_id
  join auth.users u on u.id = m.user_id left join public.profiles p on p.id = u.id
 where a.action = 'membership.join' and a.created_at >= '2026-12-26 00:00+01' order by a.created_at;
\echo 'Memberships made since 26 December with no join in the log, not from a move'
select to_char(m.created_at at time zone 'Africa/Lagos', 'Dy HH24:MI:SS') as at, u.email, m.status
  from public.memberships m join auth.users u on u.id = m.user_id
 where m.created_at >= '2026-12-26 00:00+01'
   and not exists (select 1 from migration.id_map i where i.old_table = 'users' and i.new_id = m.user_id)
   and not exists (select 1 from public.audit_log a where a.target_id = m.id and a.action = 'membership.join') order by m.created_at;
rollback;
