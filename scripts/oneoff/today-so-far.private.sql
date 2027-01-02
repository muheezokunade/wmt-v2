-- Read only, its output encrypted to the Reviewer (.private.sql), from Saturday 2 January, for the owner's evening reminder. How far
-- each active member is today, from the app's own sum (private.prayers_apart_judge). No action, prayer or reason is printed.
begin transaction read only;
set local statement_timeout = '50s';
\pset pager off
\echo 'Today so far'
with who as (
  select m.space_id, m.user_id, p.first_name, split_part(u.email, '@', 1) as email_name, private.member_date(m.space_id, m.user_id) as today
    from public.memberships m join public.spaces s on s.id = m.space_id and s.slug = 'wmt'
    join public.profiles p on p.id = m.user_id join auth.users u on u.id = m.user_id where m.status = 'active')
select w.first_name, w.email_name, md5(w.user_id::text) as ref, w.today, private.first_counted_day(w.space_id, w.user_id) as first_day,
       private.counts_on(w.space_id, w.user_id, w.today) as counts,
       exists (select 1 from public.pauses z where z.space_id = w.space_id and z.user_id = w.user_id and z.cancelled_at is null
                and w.today between z.start_day and z.end_day) as paused,
       exists (select 1 from private.overdue_items(w.space_id, w.user_id, private.rules_now())) as locked,
       case when j.total = 0 then 'nothing of their own today' when j.done = j.total then 'all done'
            when j.status in ('met', 'perfect') then '80 or more' when j.pct >= 80 then '80 or more, but a MUST left'
            when j.done > 0 then 'started' else 'not started' end as so_far,
       (select count(*) from public.task_days k where k.space_id = w.space_id and k.owner_id = w.user_id and k.day = w.today and k.done) > 0 as ticked_today,
       (select count(*) from public.task_days k where k.space_id = w.space_id and k.owner_id = w.user_id and k.day = w.today - 1 and k.done) > 0 as ticked_yesterday,
       (select case when r.tasks_total = 0 then 'nothing of their own' when r.tasks_done >= r.tasks_total then 'all done'
                    when r.tasks_done * 100 >= 80 * r.tasks_total then '80 or more' when r.tasks_done > 0 then 'started' else 'not started' end
          from public.day_results r where r.space_id = w.space_id and r.user_id = w.user_id and r.day = w.today - 1) as yesterday
  from who w cross join lateral private.prayers_apart_judge(w.space_id, w.user_id, w.today, false) j
 order by so_far, w.first_name;
commit;
