-- STAR-NOTE (Reviewer, 22 Dec): a member stars her own voice note, as herself through the API, and the nightly
-- clean-up keeps it past 90 days. Nobody else can star it, and starring changes nothing else. Own rows; rolls back.
-- Space A: e1 and e2 members, e6 admin.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;
select plan(15);

insert into auth.users (id, email)
select ('5a700000-0000-4000-8000-0000000000' || x)::uuid, 'star-' || x || '@example.test' from unnest(array['e1','e2','e6']) x;
insert into public.spaces (id, slug, name) values ('5a700000-0000-4000-8000-0000000000a1', 'star-a', 'Stars A');
insert into public.memberships (space_id, user_id, role, status) values
  ('5a700000-0000-4000-8000-0000000000a1', '5a700000-0000-4000-8000-0000000000e1', 'member', 'active'),
  ('5a700000-0000-4000-8000-0000000000a1', '5a700000-0000-4000-8000-0000000000e2', 'member', 'active'),
  ('5a700000-0000-4000-8000-0000000000a1', '5a700000-0000-4000-8000-0000000000e6', 'admin', 'active');
insert into public.space_settings (space_id, module_community) values ('5a700000-0000-4000-8000-0000000000a1', true)
  on conflict (space_id) do update set module_community = true;

-- f1 her reflection, sent to the Space; f2 her second one; f3 someone else's.
insert into public.files (id, space_id, owner_id, kind, mime, size_bytes, duration_seconds, visibility)
select ('5a700000-0000-4000-8000-0000000000f' || n)::uuid, '5a700000-0000-4000-8000-0000000000a1', ('5a700000-0000-4000-8000-0000000000' || o)::uuid,
       'reflection_note', 'audio/webm', 1000, 120, 'space'
  from (values (1, 'e1'), (2, 'e1'), (3, 'e2')) t(n, o);
insert into public.miss_items (id, space_id, owner_id, member_id, day, kind, due_at, min_seconds, status, submitted_at, file_id)
values ('5a700000-0000-4000-8000-0000000001f1', '5a700000-0000-4000-8000-0000000000a1', '5a700000-0000-4000-8000-0000000000e1',
        '5a700000-0000-4000-8000-0000000000e1', current_date - 100, 'reflection_note', now(), 120, 'submitted', now(), '5a700000-0000-4000-8000-0000000000f1');

create function pg_temp.act_as(p_user text) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', '5a700000-0000-4000-8000-0000000000' || p_user, 'role', 'authenticated', 'aal', 'aal2')::text, true);
  execute 'set local role authenticated';
end $$;
create function pg_temp.f(p_n text) returns uuid language sql as $$ select ('5a700000-0000-4000-8000-0000000000f' || p_n)::uuid $$;
-- What the app sends: update files set starred where id and owner, returning the id.
create function pg_temp.star(p_n text, p_on boolean, p_owner text) returns integer language plpgsql as $$
declare v integer;
begin
  with done as (update public.files set starred = p_on where id = pg_temp.f(p_n) and owner_id = ('5a700000-0000-4000-8000-0000000000' || p_owner)::uuid returning id)
  select count(*) into v from done;
  return v;
end $$;

-- She stars her own, as herself.
select pg_temp.act_as('e1');
select is(pg_temp.star('1', true, 'e1'), 1, 'a member stars her own voice note');
select is((select array_agg(id order by id) from public.files where starred and owner_id = '5a700000-0000-4000-8000-0000000000e1'), array[pg_temp.f('1')], 'and the app reads back which of hers are starred');
select throws_ok($$ update public.files set retention_until = now() + interval '10 years' where id = pg_temp.f('2') $$, '42501', null, 'starring is all she can change: not the date it goes');
select throws_ok($$ update public.files set visibility = 'private' where id = pg_temp.f('2') $$, '42501', null, 'nor who can hear it');

-- Nobody else can star it, or theirs for her.
select pg_temp.act_as('e2');
select is(pg_temp.star('1', false, 'e1'), 0, 'another member can''t unstar it');
select is((select starred from public.files where id = pg_temp.f('1')), true, 'she can see it (it was sent to the group), but it''s still starred');
select pg_temp.act_as('e6');
select is(pg_temp.star('1', false, 'e1'), 0, 'an admin, who can see it, can''t change its star');
select pg_temp.act_as('e1');
select is(pg_temp.star('3', true, 'e2'), 0, 'she can''t star someone else''s');
reset role;
select is((select starred from public.files where id = pg_temp.f('1')), true, 'hers is still starred');

-- 100 days on: the clean-up keeps the starred one, and takes the other.
update public.files set created_at = now() - interval '100 days', retention_until = now() - interval '10 days' where id in (pg_temp.f('1'), pg_temp.f('2'));
select ok(pg_temp.f('1') not in (select id from private.files_due_for_deletion(5000)), 'the starred note isn''t due for deletion after 90 days');
select ok(pg_temp.f('2') in (select id from private.files_due_for_deletion(5000)), 'her unstarred one is');
select is((select array_agg(x order by x) from private.delete_expired_files(array[pg_temp.f('1'), pg_temp.f('2')]) x), array[pg_temp.f('2')],
  'the nightly delete keeps the starred note even when it''s asked for both');
select pg_temp.act_as('e2');
select ok((public.space_voice_notes('5a700000-0000-4000-8000-0000000000a1') -> 'notes')::text like '%' || pg_temp.f('1') || '%', 'and it''s still on Community > Voice notes');

-- Unstarred, it goes at the next run.
select pg_temp.act_as('e1');
select is(pg_temp.star('1', false, 'e1'), 1, 'she unstars it');
reset role;
select ok(pg_temp.f('1') in (select id from private.files_due_for_deletion(5000)), 'unstarred, it''s due again');

select * from finish();
rollback;
