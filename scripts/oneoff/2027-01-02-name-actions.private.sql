-- A member asked WMT for this (2 January 2027): several of their actions carry only their goal's name. Gives each one its own name.
-- Only the title changes: no day, tick, time, target or rule. The member and the actions are found by hashes, so nobody is
-- named here. All or nothing; a second run refuses. RUN ONCE.
begin;
set local statement_timeout = '30s';
set local lock_timeout = '5s';
do $$
declare
  v_space uuid; v_user uuid; v_n integer; r record;
begin
  if (now() at time zone 'Africa/Lagos')::date <> '2027-01-02' then raise exception 'only on 2 January'; end if;
  select m.space_id, m.user_id into strict v_space, v_user from public.memberships m join public.spaces s on s.id = m.space_id and s.slug = 'wmt'
   where md5(m.user_id::text) = '41b1836f5075d8d6c2268cc0dfd4f285';
  for r in select * from (values ('e899e855', 'Faith', 'Recite Yasin & Waqia'), ('28633a31', 'Faith', 'Recite Suratul Mulk & Rahman'),
      ('956aa5a5', 'Faith', 'Morning adhkar'), ('8c9176b3', 'Faith', 'Evening adhkar'),
      ('92813bb1', 'Faith', '30 minutes recitation of the Qur''an'), ('0918aef3', 'Health', 'Exercise')) x (ref, was, title) loop
    update public.tasks set title = r.title
     where space_id = v_space and owner_id = v_user and left(md5(series_id::text), 8) = r.ref and title = r.was and builtin is null and effective_to is null;
    get diagnostics v_n = row_count;
    if v_n <> 1 then raise exception 'one action isn''t as expected (% rows)', v_n; end if;
  end loop;
  raise notice 'named 6';
end;
$$;
commit;
