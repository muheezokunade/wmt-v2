-- January goals: a look after planning closes. Read-only, from Friday 1 January 13:00 in Lagos. First one count. Then, for each
-- January goal that was dropped and is there again: whose it is, its title, when it was dropped and when it came back (both in
-- Lagos), and how many of its actions have been ticked. PRIVATE: go-live encrypts the whole output to ops/oneoff-recipient.pem.
begin transaction read only;
set local statement_timeout = '30s';
select count(*) as goals, count(distinct g.owner_id) as people
  from public.goals g
 where g.month = '2027-01-01' and g.dropped_from is null
   and exists (select 1 from public.goals d where d.kept_from = g.kept_from and d.month = g.month and d.owner_id = g.owner_id and d.space_id = g.space_id
                 and d.dropped_from is not null and d.created_at < g.created_at);
select p.first_name, g.title,
       to_char(d.dropped at time zone 'Africa/Lagos', 'DD Mon HH24:MI') as dropped,
       to_char(g.created_at at time zone 'Africa/Lagos', 'DD Mon HH24:MI') as came_back,
       (select count(*) from public.task_days x join public.tasks t on t.id = x.task_id where t.goal_id = g.id and x.done) as ticks,
       p.time_zone
  from public.goals g
  join public.profiles p on p.id = g.owner_id
  -- The newest one dropped before this one was made. Dropping is the last change to a goal, so its last change is when.
  cross join lateral (select max(d.updated_at) as dropped from public.goals d
                       where d.kept_from = g.kept_from and d.month = g.month and d.owner_id = g.owner_id and d.space_id = g.space_id
                         and d.dropped_from is not null and d.created_at < g.created_at) d
 where g.month = '2027-01-01' and g.dropped_from is null and d.dropped is not null
 order by p.first_name, g.created_at;
rollback;
