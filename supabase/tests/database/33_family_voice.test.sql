-- D-13 follow-up: voice notes in the family thread. u1 and u2 share a family; u3 is in the Space
-- but not the family. Own rows only (F-09).
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;

select plan(6);

insert into auth.users (id, email) values
  ('d1310000-0000-4000-8000-0000000000e1', 'd13v-u1@example.test'),
  ('d1310000-0000-4000-8000-0000000000e2', 'd13v-u2@example.test'),
  ('d1310000-0000-4000-8000-0000000000e3', 'd13v-u3@example.test');
insert into public.spaces (id, slug, name) values ('d1310000-0000-4000-8000-0000000000a1', 'd13v-voice', 'Voice');
insert into public.space_settings (space_id) values ('d1310000-0000-4000-8000-0000000000a1');
insert into public.memberships (space_id, user_id)
select 'd1310000-0000-4000-8000-0000000000a1', u
  from unnest(array['d1310000-0000-4000-8000-0000000000e1', 'd1310000-0000-4000-8000-0000000000e2', 'd1310000-0000-4000-8000-0000000000e3']::uuid[]) u;
insert into public.buddy_families (id, space_id, name) values ('d1310000-0000-4000-8000-0000000000f1', 'd1310000-0000-4000-8000-0000000000a1', 'Ihsan');
insert into public.buddy_family_members (space_id, family_id, user_id, joined_on)
select 'd1310000-0000-4000-8000-0000000000a1', 'd1310000-0000-4000-8000-0000000000f1', u, '2026-01-01'
  from unnest(array['d1310000-0000-4000-8000-0000000000e1', 'd1310000-0000-4000-8000-0000000000e2']::uuid[]) u;
insert into public.files (id, space_id, owner_id, kind, mime, size_bytes, duration_seconds) values
  ('d1310000-0000-4000-8000-0000000000c1', 'd1310000-0000-4000-8000-0000000000a1', 'd1310000-0000-4000-8000-0000000000e1', 'post_voice_note', 'audio/webm', 1000, 20),
  ('d1310000-0000-4000-8000-0000000000c2', 'd1310000-0000-4000-8000-0000000000a1', 'd1310000-0000-4000-8000-0000000000e2', 'post_voice_note', 'audio/webm', 1000, 20),
  ('d1310000-0000-4000-8000-0000000000c3', 'd1310000-0000-4000-8000-0000000000a1', 'd1310000-0000-4000-8000-0000000000e1', 'journal_note', 'audio/webm', 1000, 20);

create function pg_temp.act_as(p_user text) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
end $$;

select pg_temp.act_as('d1310000-0000-4000-8000-0000000000e1');
select isnt(public.post_family_voice('d1310000-0000-4000-8000-0000000000a1', 'd1310000-0000-4000-8000-0000000000c1'), null,
  'a voice note posts to her family thread, with no words needed');
select throws_ok($$ select public.post_family_voice('d1310000-0000-4000-8000-0000000000a1', 'd1310000-0000-4000-8000-0000000000c2') $$,
  'P0001', 'wrong_file', 'not someone else''s file');
select throws_ok($$ select public.post_family_voice('d1310000-0000-4000-8000-0000000000a1', 'd1310000-0000-4000-8000-0000000000c3') $$,
  'P0001', 'wrong_file', 'nor a private journal note');
select throws_ok($$ select public.post_family_message('d1310000-0000-4000-8000-0000000000a1', '  ') $$,
  'P0001', 'empty', 'a post with neither words nor a voice note is still refused');

select pg_temp.act_as('d1310000-0000-4000-8000-0000000000e2');
select is((select count(*)::int from public.files where id = 'd1310000-0000-4000-8000-0000000000c1'), 1, 'her family can play it');
select pg_temp.act_as('d1310000-0000-4000-8000-0000000000e3');
select is((select count(*)::int from public.files where id = 'd1310000-0000-4000-8000-0000000000c1'), 0, 'someone outside the family can''t');

select * from finish();
rollback;
