-- Read-only (Muheez, 31 Dec): the members who were here before the 2027 sign-ups opened, with what each still needs before
-- 1 January, for the WhatsApp messages he sends by hand. The groups are: never signed in, nothing set for January, paused,
-- no tick for a week, ready. "No tick for a week" is about a friendly message only: anyone it might not suit counts as ready.
-- PRIVATE: go-live encrypts the whole output to ops/oneoff-recipient.pem. Names nobody here. Delete after use.
begin transaction read only;
set local statement_timeout = '30s';
\pset pager off
with sp as (select id from public.spaces where slug = 'wmt'),
people as (
  select m.space_id, m.user_id, m.role::text as role, p.first_name, u.email, u.last_sign_in_at,
         coalesce(
           (select c.phone from public.whatsapp_contacts c where c.user_id = m.user_id and c.verified_at is not null and c.stopped_at is null),
           (select private.whatsapp_e164(r.whatsapp) from public.website_registrations r
             where r.space_id = m.space_id and lower(r.email) = lower(u.email) and private.whatsapp_e164(r.whatsapp) is not null
             order by r.created_at desc limit 1),
           (select w.phone from private.moved_whatsapp w where w.user_id = m.user_id)) as phone,
         (select f.name from public.buddy_family_members a join public.buddy_families f on f.id = a.family_id
           where a.space_id = m.space_id and a.user_id = m.user_id and a.left_on is null limit 1) as family,
         (select count(distinct t.series_id) from public.tasks t join public.goals g on g.id = t.goal_id
           where t.space_id = m.space_id and t.owner_id = m.user_id and t.builtin is null and g.month = '2027-01-01'
             and g.dropped_from is null and (t.effective_to is null or t.effective_to >= '2027-01-01')) as january_actions,
         (select max(x.end_day) from public.pauses x where x.space_id = m.space_id and x.user_id = m.user_id
             and x.cancelled_at is null and x.start_day <= '2026-12-31' and x.end_day >= '2026-12-31') as paused_to,
         (select max(td.ticked_at) from public.task_days td where td.space_id = m.space_id and td.owner_id = m.user_id) as last_tick,
         exists (select 1 from public.excused_periods e where e.user_id = m.user_id and e.starts_on <= '2027-01-01' and e.ends_on >= '2026-12-17') as leave_out,
         coalesce(btrim(p.prayer_city), '') <> '' or exists (select 1 from public.prayer_locations l where l.user_id = m.user_id) as has_place
    from sp join public.memberships m on m.space_id = sp.id and m.status = 'active'
    join public.profiles p on p.id = m.user_id
    join auth.users u on u.id = m.user_id
   where u.created_at < '2026-12-26 00:00+01'
      or exists (select 1 from migration.id_map i where i.old_table = 'users' and i.new_id = u.id)
)
select case when last_sign_in_at is null then '1 never signed in'
            when paused_to is not null then '2 paused'
            when january_actions = 0 then '3 nothing for January'
            when (last_tick is null or last_tick < now() - interval '7 days') and not leave_out then '4 no tick for a week'
            else '5 ready' end as grp,
       first_name, phone, split_part(email, '@', 1) as email_name, coalesce(family, '') as family, role, paused_to, has_place
  from people
 order by 1, 2;
rollback;
