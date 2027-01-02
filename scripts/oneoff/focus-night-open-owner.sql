-- FOCUS-NIGHT: opens tonight's recitation to one person, the WMT Space's owner (Muheez asked for it, 2 January 2027).
-- Finds the owner by role. Stops and changes nothing if there isn't exactly one, or if anybody else is on the list.
-- A second run changes nothing. Prints counts only. To close it: delete from private.focus_night_people.
begin;
do $$
declare
  v_owners uuid[];
begin
  select array_agg(m.user_id) into v_owners
    from public.memberships m join public.spaces s on s.id = m.space_id
   where s.slug = 'wmt' and m.role = 'owner' and m.status = 'active';
  if coalesce(cardinality(v_owners), 0) <> 1 then
    raise exception 'FOCUS-NIGHT: expected one owner, found %', coalesce(cardinality(v_owners), 0);
  end if;
  if exists (select 1 from private.focus_night_people p where p.user_id <> v_owners[1]) then
    raise exception 'FOCUS-NIGHT: somebody else is on the list already';
  end if;
  if (select everyone from private.focus_night_settings) then
    raise exception 'FOCUS-NIGHT: it is open to everyone already';
  end if;
  insert into private.focus_night_people (user_id) values (v_owners[1]) on conflict do nothing;
end $$;
commit;
select (select count(*) from private.focus_night_people) as people, (select everyone from private.focus_night_settings) as everyone;
