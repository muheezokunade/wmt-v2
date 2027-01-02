-- Read-only, 2 January 2027, for the owner: of the accounts he asked about, who has done something in the app today and who hasn't.
-- Names nobody in this file; the output is encrypted to the Reviewer.
begin transaction read only;
set local statement_timeout = '30s';
\pset pager off
with refs (ref) as (values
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
    ('ff7baa3710f9d2b081a2263a43a8e940')),
them as (select m.*, r.ref from refs r join public.memberships m on md5(m.user_id::text) = r.ref join public.spaces s on s.id = m.space_id and s.slug = 'wmt')
select p.first_name, left(t.ref, 8) as ref, t.status, t.role,
       (exists (select 1 from public.task_days k where k.space_id = t.space_id and k.owner_id = t.user_id and k.done and k.synced_at >= timestamptz '2027-01-02 03:00+01')
        or exists (select 1 from public.covenant_acceptances c where c.user_id = t.user_id and c.accepted_at >= timestamptz '2027-01-02 03:00+01')
        or exists (select 1 from public.goals g where g.space_id = t.space_id and g.owner_id = t.user_id and g.created_at >= timestamptz '2027-01-02 03:00+01')
        or exists (select 1 from public.miss_items i where i.space_id = t.space_id and i.owner_id = t.user_id and i.submitted_at >= timestamptz '2027-01-02 03:00+01')) as did_something,
       (select to_char(max(coalesce(z.refreshed_at at time zone 'UTC', z.updated_at)) at time zone 'Africa/Lagos', 'DD Mon HH24:MI') from auth.sessions z where z.user_id = t.user_id) as last_in_touch,
       (select count(*) from public.payments y where y.space_id = t.space_id and y.user_id = t.user_id and y.status in ('pending', 'success')) as payments,
       (select count(*) from public.membership_exits e where e.space_id = t.space_id and e.user_id = t.user_id and e.ended_at is null) as leaving,
       (select count(*) from public.buddy_pairs b where b.space_id = t.space_id and t.user_id in (b.member_a, b.member_b) and (b.ended_on is null or b.ended_on > current_date)) as pairs,
       (select string_agg(d.day || ' ' || d.status, ', ' order by d.day) from public.day_results d where d.space_id = t.space_id and d.user_id = t.user_id and d.day >= '2027-01-01') as days
  from them t join public.profiles p on p.id = t.user_id order by did_something desc, 1;
rollback;
