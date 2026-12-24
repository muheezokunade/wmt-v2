-- Read-only (Muheez, 24 Dec: how many have signed in, when was their first sign-in, and how long from activation to it?).
-- Activation: the move for a moved member, else the day the account was made. First sign-in: the earliest record there is
-- AFTER activation, with where it came from: Auth's own log, a session, the rules accepted, or the first tick. The last
-- sign-in is shown too, and stands in (marked "last known") when nothing earlier is left.
-- Also post times for 21 December: time and first words only, never the author.
-- PRIVATE: go-live encrypts the whole output to ops/oneoff-recipient.pem. Names nobody here. Delete after use.
begin transaction read only;
set local statement_timeout = '30s';
\pset pager off
\echo 'Each family'
with who as (
  select m.user_id, m.status, coalesce(f.name, '(no family)') as family, p.first_name, split_part(u.email, '@', 1) as email_name,
         x.moved_at is not null as moved, coalesce(x.moved_at, u.created_at) as active_from, u.last_sign_in_at as last_in
    from public.memberships m
    join public.spaces sp on sp.id = m.space_id and sp.slug = 'wmt'
    join public.profiles p on p.id = m.user_id
    join auth.users u on u.id = m.user_id
    left join lateral (select min(i.moved_at) as moved_at from migration.id_map i where i.old_table = 'users' and i.new_id::text = m.user_id::text) x on true
    left join public.buddy_family_members fm on fm.space_id = m.space_id and fm.user_id = m.user_id and fm.left_on is null
    left join public.buddy_families f on f.id = fm.family_id
   where m.status = 'active'
), seen as (
  select w.user_id, s.at, s.src from who w
  cross join lateral (
    select min(a.created_at) as at, 'log' as src from auth.audit_log_entries a
     where a.payload->>'actor_id' = w.user_id::text and a.payload->>'action' in ('login', 'user_signedup') and a.created_at >= w.active_from
    union all select min(s0.created_at), 'session' from auth.sessions s0 where s0.user_id = w.user_id and s0.created_at >= w.active_from
    union all select min(c.accepted_at), 'rules accepted' from public.covenant_acceptances c where c.user_id = w.user_id and c.accepted_at >= w.active_from
    union all select min(t.ticked_at), 'first tick' from public.task_days t where t.owner_id = w.user_id and t.ticked_at >= w.active_from
    union all select w.last_in, 'last known'
  ) s where s.at is not null and w.last_in is not null
), first_in as (
  select distinct on (user_id) user_id, at, src from seen order by user_id, at, (src = 'last known')
), r as (
  select w.*, f.at as first_in, f.src, f.at - w.active_from as took from who w left join first_in f using (user_id)
)
select coalesce(family, 'ALL') as family, count(*) as people, count(first_in) as signed_in, count(*) - count(first_in) as not_yet,
       date_trunc('minute', percentile_cont(0.5) within group (order by took)) as half_within,
       date_trunc('minute', min(took)) as quickest, date_trunc('minute', max(took)) as slowest,
       count(*) filter (where took <= interval '24 hours') as within_a_day
  from r group by rollup (family) order by grouping(family), family;

\echo 'One by one'
with who as (
  select m.user_id, m.status, coalesce(f.name, '(no family)') as family, p.first_name, split_part(u.email, '@', 1) as email_name,
         x.moved_at is not null as moved, coalesce(x.moved_at, u.created_at) as active_from, u.last_sign_in_at as last_in
    from public.memberships m
    join public.spaces sp on sp.id = m.space_id and sp.slug = 'wmt'
    join public.profiles p on p.id = m.user_id
    join auth.users u on u.id = m.user_id
    left join lateral (select min(i.moved_at) as moved_at from migration.id_map i where i.old_table = 'users' and i.new_id::text = m.user_id::text) x on true
    left join public.buddy_family_members fm on fm.space_id = m.space_id and fm.user_id = m.user_id and fm.left_on is null
    left join public.buddy_families f on f.id = fm.family_id
   where m.status = 'active'
), seen as (
  select w.user_id, s.at, s.src from who w
  cross join lateral (
    select min(a.created_at) as at, 'log' as src from auth.audit_log_entries a
     where a.payload->>'actor_id' = w.user_id::text and a.payload->>'action' in ('login', 'user_signedup') and a.created_at >= w.active_from
    union all select min(s0.created_at), 'session' from auth.sessions s0 where s0.user_id = w.user_id and s0.created_at >= w.active_from
    union all select min(c.accepted_at), 'rules accepted' from public.covenant_acceptances c where c.user_id = w.user_id and c.accepted_at >= w.active_from
    union all select min(t.ticked_at), 'first tick' from public.task_days t where t.owner_id = w.user_id and t.ticked_at >= w.active_from
    union all select w.last_in, 'last known'
  ) s where s.at is not null and w.last_in is not null
), first_in as (
  select distinct on (user_id) user_id, at, src from seen order by user_id, at, (src = 'last known')
), r as (
  select w.*, f.at as first_in, f.src, f.at - w.active_from as took from who w left join first_in f using (user_id)
)
select family, first_name, email_name, case when moved then 'moved' else 'joined' end as how,
       to_char(active_from at time zone 'Africa/Lagos', 'Dy DD Mon HH24:MI') as active_from,
       to_char(first_in at time zone 'Africa/Lagos', 'Dy DD Mon HH24:MI') as first_in, src,
       date_trunc('minute', took) as took, date_trunc('minute', now() - active_from) as since_activation
  from r order by family, r.first_in nulls last, first_name;

\echo 'Post times, 21 December'
select to_char(p.created_at at time zone 'Africa/Lagos', 'DD Mon HH24:MI:SS') as posted, left(regexp_replace(p.body, '\s+', ' ', 'g'), 40) as starts
  from public.community_posts p
 where p.anonymous and p.kind = 'rant' and p.hidden_at is null
   and (p.created_at at time zone 'Africa/Lagos')::date = date '2026-12-21'
 order by p.created_at;
rollback;
