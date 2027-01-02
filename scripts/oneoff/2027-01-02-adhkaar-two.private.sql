-- Two members may see the adhkaar, to check them (2 January 2027, on the owner's word). Needs 20270222997637. They are found by a hash,
-- so nobody is named here. All or nothing; a second run refuses. RUN ONCE.
begin;
set local statement_timeout = '30s';
do $$
declare v_space uuid; v_n integer;
begin
  select id into strict v_space from public.spaces where slug = 'wmt';
  insert into private.adhkaar_people (space_id, user_id)
  select m.space_id, m.user_id from public.memberships m
   where m.space_id = v_space and m.status = 'active'
     and md5(m.user_id::text) in ('3ffe35fed71a79e8c7e1af0fff638c9e', '8faff375b4ec33a98a7efb6cfea8a3be');
  get diagnostics v_n = row_count;
  if v_n <> 2 then raise exception 'expected two people, found %', v_n; end if;
  if (select count(*) from private.adhkaar_people) <> 2 then raise exception 'the list had someone on it already'; end if;
  raise notice 'added 2';
end $$;
commit;
