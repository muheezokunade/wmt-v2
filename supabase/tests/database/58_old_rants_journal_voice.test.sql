-- Dec-53: old rants move into Community rants (author, date, text, anonymity, reposts, one file each), and
-- the old journal voice note attaches to its moved entry. Media bytes are copied at the switch.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;
select plan(15);
-- The restore test runs this on a copy of a live group too: only this test's old records count. Rolls back.
do $$ declare t regclass; begin
  for t in select oid from pg_class where relnamespace = 'migration'::regnamespace and relkind = 'r' loop
    execute format('truncate %s cascade', t);
  end loop;
end $$;

insert into auth.users (id, email) values
  ('a5800000-0000-4000-8000-0000000000e1', 'rants-amina@example.test'),
  ('a5800000-0000-4000-8000-0000000000e2', 'rants-yusuf@example.test');
insert into migration.old_users (id, email, is_active, is_admin, created_at) values
  ('b5800000-0000-4000-8000-000000000001', 'rants-amina@example.test', true, false, '2026-03-01'),
  ('b5800000-0000-4000-8000-000000000002', 'rants-yusuf@example.test', true, false, '2026-03-01');
insert into migration.id_map (old_table, old_id, new_id) values
  ('users', 'b5800000-0000-4000-8000-000000000001', 'a5800000-0000-4000-8000-0000000000e1'),
  ('users', 'b5800000-0000-4000-8000-000000000002', 'a5800000-0000-4000-8000-0000000000e2');
insert into public.memberships (space_id, user_id)
  select s.id, u.id from public.spaces s, (values ('a5800000-0000-4000-8000-0000000000e1'::uuid), ('a5800000-0000-4000-8000-0000000000e2'::uuid)) u(id)
   where s.slug = 'wmt';

insert into migration.old_rants (id, user_id, text, is_anonymous, repost_of, status, created_at, audio_path, audio_duration_seconds, audio_mime_type, image_paths) values
  ('c5800000-0000-4000-8000-000000000001', 'b5800000-0000-4000-8000-000000000001', 'A long day, alhamdulillah.', false, null, 'active', '2026-07-01 18:00+00', null, null, null, '{}'),
  ('c5800000-0000-4000-8000-000000000002', 'b5800000-0000-4000-8000-000000000001', 'Three pictures', true, null, 'active', '2026-07-02 18:00+00', null, null, null, '{p/1.jpg,p/2.jpg,p/3.webp}'),
  ('c5800000-0000-4000-8000-000000000003', 'b5800000-0000-4000-8000-000000000002', repeat('long ', 500), false, null, 'active', '2026-07-03 18:00+00', null, null, null, '{}'),
  ('c5800000-0000-4000-8000-000000000004', 'b5800000-0000-4000-8000-000000000002', '', false, 'c5800000-0000-4000-8000-000000000001', 'active', '2026-07-04 18:00+00', null, null, null, '{}'),
  ('c5800000-0000-4000-8000-000000000005', 'b5800000-0000-4000-8000-000000000001', 'Listen', false, null, 'active', '2026-07-05 18:00+00', 'a/1.webm', 40, 'audio/webm', '{}'),
  ('c5800000-0000-4000-8000-000000000006', 'b5800000-0000-4000-8000-000000000001', 'Removed one', false, null, 'removed', '2026-07-06 18:00+00', null, null, null, '{}'),
  ('c5800000-0000-4000-8000-000000000007', 'b5800000-0000-4000-8000-000000000001', 'After the switch', false, null, 'active', '2026-12-10 18:00+00', null, null, null, '{}');

create function pg_temp.post(p_old text) returns public.community_posts language sql as $$
  select * from public.community_posts where id = migration.new_id('rants', p_old)
$$;

select is(migration.run_rants(null, '2026-12-05'), '{"rants_moved": 5, "rant_images_not_moved": 0}'::jsonb,
  'five rants move (not the removed one, nor one after the cutover); with 4 photos a post (Dec-54), no image is left out');
select results_eq($$ select author_id, kind, body, anonymous, created_at, family_id from pg_temp.post('c5800000-0000-4000-8000-000000000001') $$,
  $$ values ('a5800000-0000-4000-8000-0000000000e1'::uuid, 'rant', 'A long day, alhamdulillah.', false, '2026-07-01 18:00+00'::timestamptz, null::uuid) $$,
  'author, text and date are kept, for everyone in the Space');
select is((pg_temp.post('c5800000-0000-4000-8000-000000000002')).anonymous, true, 'an anonymous rant stays anonymous');
select is(char_length((pg_temp.post('c5800000-0000-4000-8000-000000000003')).body), 2499, 'a rant longer than 2,000 characters keeps its whole text');
select results_eq($$ select repost_of, body from pg_temp.post('c5800000-0000-4000-8000-000000000004') $$,
  $$ select migration.new_id('rants', 'c5800000-0000-4000-8000-000000000001'), '…'::text $$, 'a repost points at the moved original');
select results_eq($$ select kind, count(*)::int from migration.issues where old_table = 'rants' group by kind order by kind $$,
  $$ values ('rant_not_active', 1) $$, 'what isn''t moved is reported for an admin');
select is(migration.run_rants(null, '2026-12-05') ->> 'rants_moved', '0', 'running the move again moves nothing twice');

-- The copy at the switch (each call first, then what it wrote).
create temp table attached (name text primary key, file uuid);
insert into attached values
  ('voice', (migration.attach_rant_file('c5800000-0000-4000-8000-000000000005', 'a/1.webm', 'audio/webm', 1000) ->> 'file_id')::uuid);
insert into attached values
  ('voice again', (migration.attach_rant_file('c5800000-0000-4000-8000-000000000005', 'a/1.webm', 'audio/webm', 1000) ->> 'file_id')::uuid);
insert into attached values
  ('image', (migration.attach_rant_file('c5800000-0000-4000-8000-000000000002', 'p/1.jpg', 'image/jpeg', 500) ->> 'file_id')::uuid);
select is((select f.kind || ' ' || f.duration_seconds from public.files f join attached a on a.file = f.id where a.name = 'voice'),
  'community_voice_note 40', 'a rant''s voice note becomes the post''s voice note, with its length');
select results_eq($$ select (pg_temp.post('c5800000-0000-4000-8000-000000000005')).file_id, (select file from attached where name = 'voice again') $$,
  $$ select file, file from attached where name = 'voice' $$, 'attached to the post, and the same file when the copy runs again');
select is((select f.kind from public.files f join attached a on a.file = f.id where a.name = 'image'),
  'post_image', 'the first image becomes the post''s image');
select lives_ok($$ select migration.attach_rant_file('c5800000-0000-4000-8000-000000000002', 'p/2.jpg', 'image/jpeg', 500) $$,
  'a second image is attached too (Dec-54: up to 4 photos a post)');
select throws_ok($$ insert into public.community_posts (id, space_id, author_id, kind, body, anonymous)
  select gen_random_uuid(), id, 'a5800000-0000-4000-8000-0000000000e1', 'rant', repeat('x', 2100), false from public.spaces where slug = 'wmt' $$,
  '23514', null, 'a new post still keeps the 2,000-character limit');

-- The old journal voice note.
insert into migration.old_journal_entries (id, user_id, entry_date, audio_path, audio_duration_seconds, audio_mime_type) values
  ('d5800000-0000-4000-8000-000000000001', 'b5800000-0000-4000-8000-000000000001', '2026-11-20', 'j/1.webm', 55, 'audio/webm');
insert into public.journal_entries (space_id, user_id, day, reflection, client_id)
  select id, 'a5800000-0000-4000-8000-0000000000e1', '2026-11-20', 'Moved entry', migration.stable_uuid('journal:d5800000-0000-4000-8000-000000000001')
    from public.spaces where slug = 'wmt';
insert into attached values
  ('journal', (migration.attach_journal_voice('d5800000-0000-4000-8000-000000000001', 'j/1.webm', 'audio/webm', 900) ->> 'file_id')::uuid);
select is((select f.kind || ' ' || f.duration_seconds from public.journal_entries j join public.files f on f.id = j.voice_file_id
            where j.client_id = migration.stable_uuid('journal:d5800000-0000-4000-8000-000000000001')
              and f.id = (select file from attached where name = 'journal')),
  'journal_note 55', 'the old journal voice note is the moved entry''s voice note');
select is(migration.media_plan(), '{"rant_voice_notes": 1, "rant_first_images": 1, "rant_extra_images_reported": 0, "rant_files_attached": 3, "journal_voice_notes": 1, "journal_voice_attached": 1}'::jsonb,
  'the compare''s media counts');
select ok(migration.run_records('nobody@example.test', '2026-12-05') ? 'rants_moved', 'run_records moves the rants');

select * from finish();
rollback;
