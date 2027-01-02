-- One-off, 2 January 2027, on the owner's typed word: accounts that stayed silent after today's last message are set to inactive, as
-- Admin's "Deactivate" does it. Nothing is deleted, no message is sent, and each one can be brought back. Anyone who ticked,
-- accepted the rules, added a goal or sent something today is left alone, whatever the list says, and so is anyone on "keep".
-- 2 January, their last open day, isn't held against them: if it closes as missed, it's undone in the same step.
-- All or nothing. Names nobody in this file. Private: the output is encrypted to the Reviewer. RUN ONCE, after 23:00.
begin;
set local statement_timeout = '50s';
set local lock_timeout = '4s';
\pset pager off
create temporary table refs (ref text primary key) on commit drop;
insert into refs (ref) values
    ('03c6488d109e382b3c61c28599da5f74'), ('0e12dd2b14d90cc600744a48e2e6c886'),
    ('13f7a8df82b52e6c6571284f58a3da2c'), ('177271a1f54b93a44ebd3d792d217b40'),
    ('1a7d07e41536f9dff6a3f527ae51e019'), ('1ba134ca31a5745fd80286dcbc3c7cb2'),
    ('1e01d7b304af659c3ac5c1f7afdae2f3'), ('25af26e8b5e1444dba358639d4ca7702'),
    ('2b51a4323b0f9a90d58e8938b69633a6'), ('33c087358b6b5796a901241251d7db6f'),
    ('38bfd419cf395364562858cce2840ef1'), ('3999289062d58b8e9b4b02ce5c104dee'),
    ('40a42c39b57aef248c3d96acadd47452'), ('41cb2db59f0c6ce8125c2333087b4b57'),
    ('453e868f2a85ed35aa8b00c05093365e'), ('4eae4cad1abb4d609612f0153f11ba9a'),
    ('69b9b353d38b8f34b5d1b73f101411d8'), ('6c3143e81165c271431adbbf9261bc2c'),
    ('6cbbdaf451ce4d6063310e7853c4c5ff'), ('6e03bf4ad7a33f3fd6d1c94e2d4c7842'),
    ('78374709f4529d521a449deed55d55b5'), ('7bd4d4ad6f396b72230a9a86e5eeb8de'),
    ('87aff92a53184b4530be6cd9d5b68f2c'), ('8a47b44ff8b50316c36565cc66895724'),
    ('8a8334dc3426d8c56fb3b4eece2dfcba'), ('8b69be374429b8bb1b0da0169f425a9c'),
    ('8c903a6b08c5af9bdf731e0063474f1c'), ('91ca874764265c24929bc1dad94f4977'),
    ('93f3e3f15f1930d249eef93d085ef942'), ('afa2bdf035d28df4a7fd590f3899a1e3'),
    ('b115112c6d747306c5ee1d26cda08da3'), ('b1a335a0b4bcb58db18d6f356f845aca'),
    ('c19efec2a9cb61b3dd0df07cb99c5dd5'), ('c254cfca575cb155fa09193248b78ba6'),
    ('c2ce39a59d53ac34702a6b116e75983a'), ('d70cfa48b3b92158884647a101a3158c'),
    ('e271d2b16380715e4d1a70c781ec3bdb'), ('e78a36d0ccefa443e5c2c693a4257ba6'),
    ('eb0f43fc222472114a5e565b5cbb6fea'), ('f3bbc6150639a99e6506beaa2a6c268b'),
    ('ff7baa3710f9d2b081a2263a43a8e940');
create temporary table keep (ref text primary key) on commit drop;
-- KEEP: who replied, added once the owner has said.
insert into keep (ref) values
    ('453e868f2a85ed35aa8b00c05093365e'), ('4eae4cad1abb4d609612f0153f11ba9a');
create temporary table done_now (user_id uuid primary key) on commit drop;
do $$
declare
  v_space uuid := (select id from public.spaces where slug = 'wmt');
  v_owner uuid;
  v_day constant date := date '2027-01-02';
  v_batch uuid := gen_random_uuid();
  v_all integer; v_active integer; v_inactive integer; v_kept integer; v_n integer := 0;
  x record;
begin
  if now() < timestamptz '2027-01-02 23:00+01' or now() > timestamptz '2027-01-03 22:00+01' then raise exception 'not the time for this: nothing changed'; end if;
  select user_id into strict v_owner from public.memberships where space_id = v_space and role = 'owner' and status = 'active';
  if exists (select 1 from keep k where not exists (select 1 from refs r where r.ref = k.ref)) then raise exception 'a name to keep isn''t on the list: nothing changed'; end if;
  select count(*) into v_all from refs;
  select count(*) filter (where status = 'active'), count(*) filter (where status = 'deactivated') into v_active, v_inactive from public.memberships where space_id = v_space;
  perform set_config('request.jwt.claims', json_build_object('sub', v_owner, 'role', 'authenticated', 'aal', 'aal2')::text, true);
  for x in
    select m.user_id from refs r join public.memberships m on md5(m.user_id::text) = r.ref and m.space_id = v_space
     where m.status = 'active' and m.role = 'member' and not exists (select 1 from keep k where k.ref = r.ref)
       and not (exists (select 1 from public.task_days k where k.space_id = m.space_id and k.owner_id = m.user_id and k.done and k.synced_at >= timestamptz '2027-01-02 03:00+01')
        or exists (select 1 from public.covenant_acceptances c where c.user_id = m.user_id and c.accepted_at >= timestamptz '2027-01-02 03:00+01')
        or exists (select 1 from public.goals g where g.space_id = m.space_id and g.owner_id = m.user_id and g.created_at >= timestamptz '2027-01-02 03:00+01')
        or exists (select 1 from public.miss_items i where i.space_id = m.space_id and i.owner_id = m.user_id and i.submitted_at >= timestamptz '2027-01-02 03:00+01'))
     order by m.user_id
  loop
    perform private.lock_member_day(v_space, x.user_id, v_day);
    perform public.deactivate_member(v_space, x.user_id, 'No reply and nothing ticked after the last message on 2 January 2027. Owner''s decision.');
    if exists (select 1 from public.day_results d where d.space_id = v_space and d.user_id = x.user_id and d.day = v_day and d.status = 'missed') then
      perform private.undo_day(v_space, x.user_id, v_day, 'Owner''s decision, 2 Jan: not held against someone who is stopping', null, v_batch, false);
    end if;
    insert into done_now values (x.user_id);
    v_n := v_n + 1;
  end loop;
  perform set_config('request.jwt.claims', '', true);
  if (select count(*) from public.memberships where space_id = v_space and status = 'active') <> v_active - v_n
     or (select count(*) from public.memberships where space_id = v_space and status = 'deactivated') <> v_inactive + v_n then
    raise exception 'the numbers don''t add up: nothing changed'; end if;
  if exists (select 1 from done_now u join public.day_results d on d.space_id = v_space and d.user_id = u.user_id and d.day = v_day and d.status = 'missed')
     or exists (select 1 from done_now u join public.miss_items i on i.space_id = v_space and i.member_id = u.user_id and i.day = v_day and i.status in ('open', 'submitted')) then
    raise exception 'a day is still held against someone: nothing changed'; end if;
  raise notice 'DONE: % set to inactive, % on the list left alone', v_n, v_all - v_n;
end;
$$;
\echo 'Set to inactive'
select p.first_name from done_now u join public.profiles p on p.id = u.user_id order by 1;
\echo 'Left alone'
select p.first_name, m.status from refs r join public.memberships m on md5(m.user_id::text) = r.ref join public.spaces s on s.id = m.space_id and s.slug = 'wmt'
  join public.profiles p on p.id = m.user_id where not exists (select 1 from done_now u where u.user_id = m.user_id) order by 1;
commit;
