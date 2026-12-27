-- COACH: opens "Plan with me" again after coach-close.sql, for the people already on its list. It adds nobody.
-- On production it needs Muheez's yes. It stops, and changes nothing, if the list is empty, if there are more than the
-- agreed four on it, or if the budget isn't the testing part ($5). A second run changes nothing. Prints counts only.
begin;
do $$
declare
  v_space uuid := (select id from public.spaces where slug = 'wmt');
  v_people int := (select count(*) from private.coach_people);
begin
  if v_space is null then raise exception 'COACH: the WMT Space was not found'; end if;
  if v_people not between 1 and 4 then raise exception 'COACH: expected one to four people on the list, found %', v_people; end if;
  if not exists (select 1 from private.coach_settings where budget_period = 'ever' and budget_micros = 5000000) then
    raise exception 'COACH: the budget is not the testing one';
  end if;
  update private.coach_settings set calls_on = true where not calls_on;
  update public.platform_flags set enabled = true, reason = 'On again: the coach, for the people on its list only', updated_at = now()
   where key = 'coach' and not enabled;
  if found then
    insert into public.audit_log (space_id, actor_id, action, target_table, details)
    values (v_space, null, 'platform_flag.set', 'platform_flags', jsonb_build_object('key', 'coach', 'from', false, 'to', true, 'by', 'one-off'));
  end if;
  if not public.feature_enabled('coach', v_space) then
    raise exception 'COACH: still off for WMT: its own switch (feature_flags) says off';
  end if;
end $$;
commit;
select (select count(*) from private.coach_people) as people_on_the_list,
       (select calls_on from private.coach_settings) as calls_on,
       public.feature_enabled('coach', (select id from public.spaces where slug = 'wmt')) as flag_on;
