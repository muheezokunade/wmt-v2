-- Read-only (Muheez, 29 Dec): who registered for Goal-Setting Night, for the one email about it, and whether each already has
-- WMT; the event's live Meet link; and when a new sign-up's days start to count. PRIVATE: go-live encrypts the whole output to
-- ops/oneoff-recipient.pem. Names nobody here. Delete after use.
begin transaction read only;
set local statement_timeout = '30s';
\pset pager off
\pset format csv
\echo 'The event'
select e.key, e.status, e.published, to_char(e.starts_at at time zone 'Africa/Lagos', 'Dy DD Mon HH24:MI') as starts, e.meet_link
  from public.events e where e.published order by e.starts_at;
\echo 'Registered'
with reg as (
  select r.*, u.id as user_id, u.last_sign_in_at,
         (select m.status::text from public.memberships m join public.spaces s on s.id = m.space_id and s.slug = 'wmt' where m.user_id = u.id) as member,
         exists (select 1 from public.website_registrations w where lower(w.email) = r.email) as place
    from public.event_registrations r left join auth.users u on lower(u.email) = r.email
   where r.event_key = 'goal-setting-night-2027'
)
select count(*) as registered, count(distinct whatsapp) as different_numbers, count(*) filter (where source = 'import') as brought_over,
       count(*) filter (where member = 'active') as active_members, count(*) filter (where member = 'active' and last_sign_in_at is not null) as members_who_signed_in,
       count(*) filter (where member is distinct from 'active') as no_active_membership, count(*) filter (where place and member is null) as place_saved_only,
       count(*) filter (where reminder_ok) as ticked_reminders, count(*) filter (where contact_ok) as ticked_contact,
       count(*) filter (where email !~ '@(gmail|googlemail)\.com$') as not_gmail
  from reg;
\echo 'Registered, by day'
select to_char(r.created_at at time zone 'Africa/Lagos', 'DD Mon') as day, count(*) from public.event_registrations r
 where r.event_key = 'goal-setting-night-2027' group by 1, (r.created_at at time zone 'Africa/Lagos')::date order by (r.created_at at time zone 'Africa/Lagos')::date;
\echo 'The list'
select r.first_name, r.email, r.whatsapp, coalesce(m.status::text, '') as member, u.last_sign_in_at is not null as signed_in,
       to_char(r.created_at at time zone 'Africa/Lagos', 'DD Mon HH24:MI') as registered
  from public.event_registrations r left join auth.users u on lower(u.email) = r.email
  left join public.memberships m on m.user_id = u.id and m.space_id = (select id from public.spaces where slug = 'wmt')
 where r.event_key = 'goal-setting-night-2027' order by r.created_at;
\echo 'New sign-ups: first day that counts, and their free days'
select f.season, f.first_day, f.signups_from, f.season = any (ss.open_seasons) as open
  from private.season_first_days f join public.space_settings ss on ss.space_id = f.space_id;
select r.counts_from, private.first_counted_day(r.space_id, r.user_id) as first_counted_day, s.status::text as membership, s.free_from,
       (s.trial_ends_at at time zone 'Africa/Lagos')::date as free_until, count(*) as people,
       sum((select count(*) from public.day_results d where d.space_id = r.space_id and d.user_id = r.user_id and d.status = 'missed')) as missed_days
  from private.rules_first r left join public.subscriptions s on s.space_id = r.space_id and s.user_id = r.user_id
 where r.since >= '2026-12-26' group by 1, 2, 3, 4, 5 order by 1, 2, 3;
rollback;
