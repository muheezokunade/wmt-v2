-- COACH, staging only: run by run.sh after the coach's migration, in the same transaction. Opens it on staging, to every member
-- there now. A member made later isn't on the list, as in production, until somebody adds them.
update private.coach_settings set calls_on = true;
update public.platform_flags set enabled = true where key = 'coach';
insert into private.coach_people (user_id) select distinct user_id from public.memberships where status = 'active';
do $$
begin
  if not exists (select 1 from private.coach_settings where calls_on) or not exists (select 1 from public.platform_flags where key = 'coach' and enabled) then
    raise exception 'The switch or the flag didn''t go on';
  end if;
end $$;
notify pgrst, 'reload schema';
select 'The coach''s database is on staging. The switch and the flag are on, for ' || count(*) || ' people.' from private.coach_people;
