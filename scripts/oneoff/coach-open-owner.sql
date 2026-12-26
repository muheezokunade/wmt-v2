-- COACH: opens "Plan with me" to one person, the WMT Space's owner, and turns on its calls and its flag.
-- On production it needs Muheez's explicit yes (given 26 Dec, for the owner's account only).
-- It finds the owner by role. It stops, and changes nothing, if there isn't exactly one, if anybody else is on the list, or if
-- the budget isn't the testing one (never refilled). It sets production's part of it: $5. A second run changes nothing.
-- To close it again: coach-close.sql. Prints counts only.
begin;
do $$
declare
  v_space uuid := (select id from public.spaces where slug = 'wmt');
  v_owners uuid[];
  v_before boolean;
begin
  if v_space is null then raise exception 'COACH: the WMT Space was not found'; end if;
  if not exists (select 1 from supabase_migrations.schema_migrations where version = '20270222893000') then
    raise exception 'COACH: its database update is not live yet';
  end if;
  select array_agg(m.user_id) into v_owners from public.memberships m where m.space_id = v_space and m.role = 'owner' and m.status = 'active';
  if coalesce(cardinality(v_owners), 0) <> 1 then
    raise exception 'COACH: expected one owner, found %', coalesce(cardinality(v_owners), 0);
  end if;
  if exists (select 1 from private.coach_people p where p.user_id <> v_owners[1]) then
    raise exception 'COACH: somebody else is on the list already';
  end if;
  if not exists (select 1 from private.coach_settings where budget_period = 'ever' and budget_micros in (15000000, 5000000)) then
    raise exception 'COACH: the budget is not the testing one';
  end if;
  v_before := exists (select 1 from private.coach_people) and (select calls_on from private.coach_settings) and public.feature_enabled('coach', v_space);
  insert into private.coach_people (user_id) values (v_owners[1]) on conflict do nothing;
  -- $15 pays for all the testing together (docs/runbooks/coach.md). This is the owner's part.
  update private.coach_settings set budget_micros = 5000000 where budget_micros <> 5000000;
  update private.coach_settings set calls_on = true where not calls_on;
  update public.platform_flags set enabled = true, reason = 'On: the coach, for the people on its list only (Muheez, 26 Dec)', updated_at = now()
   where key = 'coach' and not enabled;
  if not v_before then
    insert into public.audit_log (space_id, actor_id, action, target_table, details)
    values (v_space, null, 'platform_flag.set', 'platform_flags',
            jsonb_build_object('key', 'coach', 'from', false, 'to', true, 'reason', 'Muheez, 26 Dec', 'by', 'one-off'));
  end if;
  if not public.feature_enabled('coach', v_space) then
    raise exception 'COACH: still off for WMT: its own switch (feature_flags) says off';
  end if;
end $$;
commit;
select (select count(*) from private.coach_people) as people_on_the_list,
       (select calls_on from private.coach_settings) as calls_on,
       (select budget_micros / 1000000.0 from private.coach_settings) as budget_in_dollars,
       public.feature_enabled('coach', (select id from public.spaces where slug = 'wmt')) as flag_on,
       (select count(*) from public.coach_consents) as agreements,
       (select count(*) from private.coach_calls) as calls_so_far;
