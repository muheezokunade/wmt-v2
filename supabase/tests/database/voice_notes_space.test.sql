-- Voice notes for the whole Space (Muheez, 16 Dec, #27). Own rows only; rolls back.
-- Space A: a owner, m1 records, m2 and m3 members, x has left. Space B: b member.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;
select plan(19);

insert into auth.users (id, email)
select ('d7a00000-0000-4000-8000-0000000000' || x)::uuid, 'd7a-' || x || '@example.test' from unnest(array['e0', 'e1', 'e2', 'e3', 'e4', 'e5']) x;
insert into public.spaces (id, slug, name) values
  ('d7a00000-0000-4000-8000-0000000000a1', 'd7a-a', 'Voices A'), ('d7a00000-0000-4000-8000-0000000000a2', 'd7a-b', 'Voices B');
insert into public.memberships (space_id, user_id, role, status) values
  ('d7a00000-0000-4000-8000-0000000000a1', 'd7a00000-0000-4000-8000-0000000000e0', 'owner', 'active'),
  ('d7a00000-0000-4000-8000-0000000000a1', 'd7a00000-0000-4000-8000-0000000000e1', 'member', 'active'),
  ('d7a00000-0000-4000-8000-0000000000a1', 'd7a00000-0000-4000-8000-0000000000e2', 'member', 'active'),
  ('d7a00000-0000-4000-8000-0000000000a1', 'd7a00000-0000-4000-8000-0000000000e3', 'member', 'active'),
  ('d7a00000-0000-4000-8000-0000000000a1', 'd7a00000-0000-4000-8000-0000000000e5', 'member', 'removed'),
  ('d7a00000-0000-4000-8000-0000000000a2', 'd7a00000-0000-4000-8000-0000000000e4', 'member', 'active');
create function pg_temp.act_as(p_user text) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
end $$;
create function pg_temp.sees(p_mime text) returns text language sql as $$
  select coalesce(string_agg(kind || ' ' || visibility, ', ' order by kind, visibility), 'nothing') from public.files
   where mime = p_mime and space_id::text like 'd7a00000-%' $$;

-- Recorded before the change, or by the older app: nothing asked for (audio/ogg here).
select pg_temp.act_as('d7a00000-0000-4000-8000-0000000000e1');
select lives_ok($$ insert into public.files (space_id, kind, mime, size_bytes, duration_seconds) values
  ('d7a00000-0000-4000-8000-0000000000a1', 'reflection_note', 'audio/ogg', 1000, 300),
  ('d7a00000-0000-4000-8000-0000000000a1', 'buddy_note', 'audio/ogg', 1000, 120) $$, 'a note uploaded without asking for more');
select is(pg_temp.sees('audio/ogg'), 'buddy_note private, reflection_note private', 'is private, and its owner can play it');
-- Recorded after being told that everyone can hear it (audio/webm here).
select lives_ok($$ insert into public.files (space_id, kind, mime, size_bytes, duration_seconds, visibility) values
  ('d7a00000-0000-4000-8000-0000000000a1', 'reflection_note', 'audio/webm', 1000, 300, 'space'),
  ('d7a00000-0000-4000-8000-0000000000a1', 'buddy_note', 'audio/webm', 1000, 120, 'space') $$, 'a reflection and a buddy note can be for the whole Space');

-- Nothing else can be opened this way.
select throws_ok(format($$ insert into public.files (space_id, kind, mime, size_bytes, duration_seconds, visibility) values
  ('d7a00000-0000-4000-8000-0000000000a1', %L, %L, 1000, %s, 'space') $$, k, m, d), '23514', null, k || ' can''t be opened to the Space here')
  from (values ('donation_proof', 'image/jpeg', 'null'), ('journal_note', 'audio/webm', '60'), ('community_voice_note', 'audio/webm', '60'), ('post_voice_note', 'audio/webm', '60')) v(k, m, d);
select throws_ok($$ update public.files set visibility = 'space' where mime = 'audio/ogg' $$, '42501', null, 'an older note can''t be opened afterwards');
select throws_ok($$ insert into public.files (space_id, kind, mime, size_bytes, duration_seconds, visibility) values
  ('d7a00000-0000-4000-8000-0000000000a2', 'reflection_note', 'audio/webm', 1000, 300, 'space') $$, '42501', null, 'nor can one be put in another Space');

-- Who can play them.
select pg_temp.act_as('d7a00000-0000-4000-8000-0000000000e2');
select is(pg_temp.sees('audio/webm'), 'buddy_note space, reflection_note space', 'a member of the Space can play both');
select is(pg_temp.sees('audio/ogg'), 'nothing', 'the older ones stay private');
select pg_temp.act_as('d7a00000-0000-4000-8000-0000000000e3');
select is(pg_temp.sees('audio/webm'), 'buddy_note space, reflection_note space', 'so can any other member');
select pg_temp.act_as('d7a00000-0000-4000-8000-0000000000e4');
select is(pg_temp.sees('audio/webm'), 'nothing', 'a member of another Space can''t');
select is(pg_temp.sees('audio/ogg'), 'nothing', 'nor the older ones');
select pg_temp.act_as('d7a00000-0000-4000-8000-0000000000e5');
select is(pg_temp.sees('audio/webm'), 'nothing', 'someone who was removed can''t');
select pg_temp.act_as('d7a00000-0000-4000-8000-0000000000e0');
select is(pg_temp.sees('audio/ogg'), 'buddy_note private, reflection_note private', 'the owner still can, as before');
reset role;
select ok(not has_table_privilege('anon', 'public.files', 'select'), 'nobody signed out can');
select is((select count(*)::int from public.files where space_id = 'd7a00000-0000-4000-8000-0000000000a1' and retention_until between now() + interval '89 days' and now() + interval '91 days'), 4,
  'all of them are still deleted after 90 days');
select pg_temp.act_as('d7a00000-0000-4000-8000-0000000000e2');
update public.files set starred = true where mime = 'audio/webm';
reset role;
select is((select count(*)::int from public.files where starred and space_id = 'd7a00000-0000-4000-8000-0000000000a1'), 0, 'hearing a note doesn''t let you keep or change it');

select * from finish();
rollback;
