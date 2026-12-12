\set ON_ERROR_STOP on
begin;
\ir pick-member.sql

-- The recap is calculated on read. Give this fixture a closed last day in the previous month.
select (date_trunc('month', private.member_date(space_id, user_id)::timestamp)::date - 1) as last_day,
       user_id, space_id
from check_member \gset
select not exists (
  select 1 from public.buddy_family_members
  where space_id = :'space_id' and user_id = :'user_id'
    and joined_on <= :'last_day'::date and (left_on is null or left_on > :'last_day'::date)
) as unpaired \gset
\if :unpaired
\else
do $$begin raise exception 'Use a fixture without a family on the recap date.'; end$$;
\endif
insert into public.day_results (space_id, user_id, day, status, tasks_total, tasks_done, pct)
values (:'space_id', :'user_id', :'last_day', 'perfect', 1, 1, 100)
on conflict (space_id, user_id, day) do nothing;

select set_config('request.jwt.claims', json_build_object('sub', :'user_id', 'role', 'authenticated')::text, true) is not null as claims_set \gset
set local role authenticated;
select public.month_recap(:'space_id', :'last_day') as recap \gset
select (:'recap'::jsonb->>'ready')::boolean as ready \gset
\if :ready
select 'Month review: /goals/review/' || to_char(:'last_day'::date, 'YYYY-MM');
select 'On-track days: ' || (:'recap'::jsonb->>'days_on_track') || ' of ' || (:'recap'::jsonb->>'days_counted');
commit;
\else
do $$begin raise exception 'The month recap was not ready.'; end$$;
\endif
