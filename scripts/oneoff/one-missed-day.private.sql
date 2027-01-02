-- Read-only: one member's missed day, action by action, for the group's owner, who was asked about it. The member is found
-- by a hash, so nobody is named here, and nothing about excused days is read. PRIVATE: go-live encrypts the whole output
-- to ops/oneoff-recipient.pem. Changes nothing.
begin transaction read only;
set local statement_timeout = '30s';
\pset pager off
\echo 'The day as it closed'
select r.day, r.status, r.tasks_done, r.tasks_total, r.pct, r.must_missed, r.blocked, private.missed_reason(r) as reason, d.due, d.done, d.left_prayers, d.compulsory
  from public.memberships m join public.spaces s on s.id = m.space_id and s.slug = 'wmt'
  join public.day_results r on r.space_id = m.space_id and r.user_id = m.user_id and r.day = '2027-01-01'
  left join private.day_prayers d on d.space_id = r.space_id and d.user_id = r.user_id and d.day = r.day
 where md5(m.user_id::text) = 'e0a6b321f9b1a38977c85d4a1b487a92';
\echo 'Each thing that counted, and its tick'
select t.title, t.builtin, t.must, k.done, to_char(k.ticked_at at time zone 'Africa/Lagos', 'DD HH24:MI:SS') as tapped, to_char(k.synced_at at time zone 'Africa/Lagos', 'DD HH24:MI:SS') as arrived
  from public.memberships m join public.spaces s on s.id = m.space_id and s.slug = 'wmt'
 cross join lateral private.tasks_on(m.space_id, m.user_id, '2027-01-01') t
  left join public.task_days k on k.task_id = t.id and k.day = '2027-01-01'
 where md5(m.user_id::text) = 'e0a6b321f9b1a38977c85d4a1b487a92' order by k.ticked_at nulls first;
\echo 'Prayer ticks on the days around it'
select k.day, t.builtin, k.done, to_char(k.ticked_at at time zone 'Africa/Lagos', 'DD HH24:MI:SS') as tapped, to_char(k.synced_at at time zone 'Africa/Lagos', 'DD HH24:MI:SS') as arrived
  from public.memberships m join public.spaces s on s.id = m.space_id and s.slug = 'wmt'
  join public.tasks t on t.space_id = m.space_id and t.owner_id = m.user_id and t.builtin is not null
  join public.task_days k on k.task_id = t.id and k.day in ('2027-01-01', '2027-01-02')
 where md5(m.user_id::text) = 'e0a6b321f9b1a38977c85d4a1b487a92' order by k.day, k.ticked_at;
rollback;
