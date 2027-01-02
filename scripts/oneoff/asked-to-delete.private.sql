-- Read-only, for the owner: who has asked to delete their account, when, and whether a payment is waiting on it.
-- Also who stopped being active, and who was removed, in the last 3 days. Names nobody here; it prints no one's words.
-- PRIVATE: go-live encrypts the whole output to ops/oneoff-recipient.pem. Changes nothing.
begin transaction read only;
set local statement_timeout = '30s';
\pset pager off
\echo 'Asked to delete their account'
select p.first_name, u.email, to_char(p.deletion_requested_at at time zone 'Africa/Lagos', 'DD Mon HH24:MI') as asked,
       to_char(p.created_at at time zone 'Africa/Lagos', 'DD Mon HH24:MI') as account_made, m.status as membership, m.role,
       coalesce(o.from_old_app, false) as from_old_app,
       (select count(*) from public.payments y where y.user_id = p.id) as payment_rows,
       (select string_agg(distinct f.name, ', ') from public.buddy_family_members fm join public.buddy_families f on f.id = fm.family_id where fm.user_id = p.id) as family,
       (select string_agg(q.first_name, ', ') from public.buddy_pairs b join public.profiles q on q.id = case when b.member_a = p.id then b.member_b else b.member_a end
         where p.id in (b.member_a, b.member_b) and b.ended_on is null) as buddy
  from public.profiles p join auth.users u on u.id = p.id
  left join public.memberships m on m.user_id = p.id
  left join public.onboarding o on o.space_id = m.space_id and o.user_id = m.user_id
 where p.deletion_requested_at is not null order by p.deletion_requested_at desc;
\echo 'Account changes in the last 3 days (what, when)'
select a.action, count(*), max(to_char(a.created_at at time zone 'Africa/Lagos', 'DD Mon HH24:MI')) as latest
  from public.audit_log a where a.created_at > now() - interval '3 days' and a.action ~ '(delet|deactivat|remov|left|account)' group by 1 order by 3 desc;
rollback;
