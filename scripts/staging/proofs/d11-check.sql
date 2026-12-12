-- D-11 "Done when" (tracker): a test member finishes the flow; covenant and consent rows exist;
-- their tasks start tomorrow. Read-only. psql -v first_name=<their first name> -f ...
\set ON_ERROR_STOP on
begin;
\ir pick-member.sql
select coalesce(o.from_old_app, false) as from_old_app,
       o.step as welcome_step,
       (o.completed_at at time zone 'Africa/Lagos') as welcome_finished_lagos,
       (select count(*) from public.covenant_acceptances c where c.user_id = t.user_id and c.space_id = t.space_id) as covenant_rows,
       (select string_agg(c.version || ' on ' || to_char(c.accepted_at at time zone 'Africa/Lagos', 'DD Mon YYYY HH24:MI'), ', ')
          from public.covenant_acceptances c where c.user_id = t.user_id and c.space_id = t.space_id) as covenant,
       (p.family_visibility_at at time zone 'Africa/Lagos') as family_consent_lagos,
       p.adult_confirmed_at is not null as confirmed_18_plus
  from target t
  join public.profiles p on p.id = t.user_id
  left join public.onboarding o on o.user_id = t.user_id and o.space_id = t.space_id;
\echo 'Their actions by the day they start (new members: tomorrow; moved members keep their moved goals):'
select k.effective_from as starts, count(*) as actions,
       case when k.effective_from = (now() at time zone p.time_zone)::date + 1 then 'tomorrow'
            when k.effective_from <= (now() at time zone p.time_zone)::date then 'already started'
            else 'later' end as when_
  from target t
  join public.profiles p on p.id = t.user_id
  join public.tasks k on k.owner_id = t.user_id and k.space_id = t.space_id and k.effective_to is null
 group by 1, 3 order by 1;
rollback;
