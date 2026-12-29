-- Read-only (Muheez, 29 Dec): who the Members page marks Quiet or Not set up, the same rules as public.admin_members (897600),
-- by whether they've signed in and set their own actions. PRIVATE: go-live encrypts the whole output to
-- ops/oneoff-recipient.pem. Names nobody here. Delete after use.
begin transaction read only;
set local statement_timeout = '30s';
\pset pager off
\pset format csv
with sp as (select id from public.spaces where slug = 'wmt'),
marked as (
  select m.user_id, sp.id as space_id, d.today, private.set_up(sp.id, m.user_id) as set_up, p.first_name, u.email, u.last_sign_in_at,
         floor(extract(epoch from now() - coalesce(
           (select max(td.ticked_at) from public.task_days td where td.space_id = sp.id and td.owner_id = m.user_id), m.created_at)) / 86400) >= 3
         and (select count(*) from public.day_results r where r.space_id = sp.id and r.user_id = m.user_id
                and r.status = 'missed' and r.day >= d.today - 7 and r.day < d.today) < 3
         and not exists (select 1 from private.overdue_items(sp.id, m.user_id, now()))
         and not exists (select 1 from public.subscriptions s where s.space_id = sp.id and s.user_id = m.user_id
                and s.status = 'blocked' and s.ended_at is null) as quiet
    from sp join public.memberships m on m.space_id = sp.id and m.status = 'active'
    join public.profiles p on p.id = m.user_id
    join auth.users u on u.id = m.user_id
    cross join lateral (select private.member_date(sp.id, m.user_id) as today offset 0) d
),
people as (
  select k.*,
         coalesce(
           (select c.phone from public.whatsapp_contacts c where c.user_id = k.user_id and c.verified_at is not null and c.stopped_at is null),
           (select private.whatsapp_e164(r.whatsapp) from public.website_registrations r
             where r.space_id = k.space_id and lower(r.email) = lower(k.email) and private.whatsapp_e164(r.whatsapp) is not null
             order by r.created_at desc limit 1),
           (select w.phone from private.moved_whatsapp w where w.user_id = k.user_id)) as phone,
         t.active, t.later
    from marked k
    cross join lateral (
      select count(distinct t.series_id) filter (where t.effective_from <= k.today
                 and (g.id is null or g.month = date_trunc('month', k.today)::date)) as active,
             count(distinct t.series_id) filter (where t.effective_from > k.today or g.month > k.today) as later
        from public.tasks t left join public.goals g on g.id = t.goal_id
       where t.space_id = k.space_id and t.owner_id = k.user_id and t.builtin is null
         and (t.effective_to is null or t.effective_to >= k.today)
         and (g.dropped_from is null or g.dropped_from > k.today)) t
   where k.quiet or not k.set_up
)
select case when last_sign_in_at is null then '1. Never signed in'
            when active + later = 0 then '2. Signed in, no tasks'
            else '3. Signed in, tasks set' end as "Group",
       first_name as "Name", phone as "Phone", email as "Email",
       to_char(last_sign_in_at at time zone 'Africa/Lagos', 'DD Mon YYYY HH24:MI') as "Last sign-in (Lagos)",
       active as "Active tasks", later as "Tasks starting later",
       concat_ws(' + ', case when quiet then 'Quiet' end, case when not set_up then 'Not set up' end) as "Marked"
  from people
 order by 1, 2;
rollback;
