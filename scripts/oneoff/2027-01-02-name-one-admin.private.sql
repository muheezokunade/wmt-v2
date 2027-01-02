-- The owner names one admin who may deactivate members (2 January 2027, on his word). Needs 20270222997636. The person is found by a
-- hash, so nobody is named here. All or nothing; a second run refuses. RUN ONCE.
begin;
set local statement_timeout = '30s';
do $$
declare v_space uuid; v_user uuid; v_owner uuid; v_n integer;
begin
  select m.space_id, m.user_id into strict v_space, v_user from public.memberships m join public.spaces s on s.id = m.space_id and s.slug = 'wmt'
   where md5(m.user_id::text) = '39903ce1e4f8e0fc0f9e79f1da958644' and m.role = 'admin' and m.status = 'active';
  select user_id into strict v_owner from public.memberships where space_id = v_space and role = 'owner' and status = 'active';
  insert into private.deactivate_people (space_id, user_id) values (v_space, v_user);
  insert into public.audit_log (space_id, actor_id, action, target_table, target_id, details)
  values (v_space, v_owner, 'membership.may_deactivate', 'memberships', v_user, '{"allowed": true}');
  select count(*) into v_n from private.deactivate_people where space_id = v_space;
  if v_n <> 1 then raise exception 'expected one name, found %', v_n; end if;
  raise notice 'named 1';
end $$;
commit;
