-- Read-only (Muheez, 1 January 2027: the morning list by email to himself): who missed yesterday, and every day that still has
-- something open, with what the member owes, their buddy, and what the buddy owes. WMT's active members only.
-- PRIVATE: go-live encrypts the whole output to ops/oneoff-recipient.pem. Names nobody here. Changes nothing.
begin transaction read only;
set local statement_timeout = '30s';
\pset pager off
\echo 'Yesterday closed for everyone it counted for? (not_closed must be 0 before the list is used)'
select count(*) filter (where private.counts_on(m.space_id, m.user_id, private.member_today(m.user_id) - 1)
                          and not exists (select 1 from public.day_results r where r.space_id = m.space_id and r.user_id = m.user_id
                                             and r.day = private.member_today(m.user_id) - 1)) as not_closed,
       to_char(now() at time zone 'Africa/Lagos', 'Dy DD Mon HH24:MI') as checked_at_lagos
  from public.memberships m join public.spaces s on s.id = m.space_id and s.slug = 'wmt' where m.status = 'active';
\echo 'Missed yesterday, or something still open'
with who as (
  select m.space_id, m.user_id, p.first_name, private.member_today(m.user_id) - 1 as yesterday,
         (select f.name from public.buddy_family_members a join public.buddy_families f on f.id = a.family_id
           where a.space_id = m.space_id and a.user_id = m.user_id and a.left_on is null limit 1) as family
    from public.memberships m join public.spaces s on s.id = m.space_id and s.slug = 'wmt'
    join public.profiles p on p.id = m.user_id where m.status = 'active'),
days as (
  select w.*, r.day from who w join public.day_results r on r.space_id = w.space_id and r.user_id = w.user_id and r.day = w.yesterday and r.status = 'missed'
  union
  select w.*, i.day from who w join public.miss_items i on i.space_id = w.space_id and i.member_id = w.user_id and i.status::text in ('open', 'submitted')),
items as (
  select i.space_id, i.member_id, i.day, i.kind::text as kind, i.owner_id, i.status::text as status,
         case when i.status::text = 'open' and i.due_at < now() then 'LATE, was due ' when i.status::text = 'open' then 'owes, due ' else i.status::text || ', was due ' end
           || to_char(i.due_at at time zone 'Africa/Lagos', 'Dy DD Mon HH24:MI') || coalesce(' (' || i.amount_kobo / 100 || ' naira)', '') as says
    from public.miss_items i)
select d.first_name, d.family, d.day, d.day = d.yesterday as is_yesterday, r.status as closed_as, r.tasks_done || '/' || r.tasks_total as ticked,
       (select string_agg(x.says, '; ') from items x where x.space_id = d.space_id and x.member_id = d.user_id and x.day = d.day and x.kind = 'reflection_note') as reflection,
       (select string_agg(x.says, '; ') from items x where x.space_id = d.space_id and x.member_id = d.user_id and x.day = d.day and x.kind = 'donation') as donation,
       coalesce((select string_agg(b.first_name, ' + ' order by b.first_name) from items x join public.profiles b on b.id = x.owner_id
                  where x.space_id = d.space_id and x.member_id = d.user_id and x.day = d.day and x.kind = 'buddy_note'),
                (select string_agg(b.first_name, ' + ' order by b.first_name) from public.buddy_pairs q
                   join public.profiles b on b.id = case when q.member_a = d.user_id then q.member_b else q.member_a end
                  where q.space_id = d.space_id and q.kind = 'buddy' and q.ended_on is null and d.user_id in (q.member_a, q.member_b))) as buddy,
       (select string_agg(x.says, '; ') from items x where x.space_id = d.space_id and x.member_id = d.user_id and x.day = d.day and x.kind = 'buddy_note') as buddy_note,
       exists (select 1 from public.pardon_requests q where q.space_id = d.space_id and q.member_id = d.user_id and q.day = d.day and q.decided_at is null) as pardon_asked
  from days d left join public.day_results r on r.space_id = d.space_id and r.user_id = d.user_id and r.day = d.day
 order by (d.day = d.yesterday) desc, d.day, d.first_name;
\echo 'Who can''t tick right now, and why'
select p.first_name, o.day, o.kind::text, case when o.member_id = o.owner_id then 'their own' else 'for their buddy' end as whose
  from public.memberships m join public.spaces s on s.id = m.space_id and s.slug = 'wmt' join public.profiles p on p.id = m.user_id
  cross join lateral private.overdue_items(m.space_id, m.user_id, now()) o
 where m.status = 'active' order by 1, 2;
rollback;
