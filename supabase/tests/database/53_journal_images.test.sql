-- MG-01 (Dec-42, Dec-49): a journal entry's images from the old app are attached to the moved
-- entry as journal_image files, in their old order, once; only who may see the entry sees them
-- (a private entry: its author, not another member, not an admin). Members can't add one.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;

select plan(8);

select set_config('wmt.test_now', '2026-12-04 09:00+00', true);
insert into auth.users (id, email) values
  ('a5300000-0000-4000-8000-0000000000e1', 'img-amina@example.test'),
  ('a5300000-0000-4000-8000-0000000000e2', 'img-other@example.test');
insert into migration.old_users (id, email, is_active, is_admin, created_at) values
  ('b5300000-0000-4000-8000-000000000001', 'img-amina@example.test', true, false, '2026-03-01'),
  ('b5300000-0000-4000-8000-000000000002', 'img-other@example.test', true, true, '2026-03-01');
insert into migration.old_journal_entries (id, user_id, entry_date, mood, went_well, challenge, gratitude, tomorrow_commitment, body, image_paths) values
  ('b5300000-0000-4000-8000-0000000000e1', 'b5300000-0000-4000-8000-000000000001', '2026-11-20', 'good', 'Fajr on time', null, 'My mother', null, null,
   '{b5300000/entry/first.jpg,b5300000/entry/second.webp}');

select migration.run();
select migration.run_records();
select is(migration.journal_image_plan(),
  '{"images": 2, "images_attached": 0, "entries_with_images": 1, "entries_moved_with_images": 1}'::jsonb, 'the plan: one entry, two images');

-- The copy at the switch puts the bytes in R2, then attaches each (here the second one first).
select migration.attach_journal_image('b5300000-0000-4000-8000-0000000000e1', 'b5300000/entry/second.webp', 'journal/test/second.webp', 'image/webp', 2048);
select migration.attach_journal_image('b5300000-0000-4000-8000-0000000000e1', 'b5300000/entry/first.jpg', 'journal/test/first.jpg', 'image/jpeg', 4096);
select results_eq(
  $$ select f.r2_key from public.journal_entries j cross join lateral unnest(j.image_file_ids) with ordinality u(id, n)
      join public.files f on f.id = u.id where j.user_id = 'a5300000-0000-4000-8000-0000000000e1' order by u.n $$,
  $$ values ('journal/test/first.jpg'), ('journal/test/second.webp') $$, 'attached to the moved entry, in the old order');
select is((select owner_id from public.files where r2_key = 'journal/test/first.jpg'), 'a5300000-0000-4000-8000-0000000000e1'::uuid,
  'as the author''s files');
select migration.attach_journal_image('b5300000-0000-4000-8000-0000000000e1', 'b5300000/entry/first.jpg', 'journal/test/first-again.jpg', 'image/jpeg', 4096);
select is((select count(*)::int from public.files where kind = 'journal_image'), 2, 'safe to run again: one file per old image');
select throws_ok($$ select migration.attach_journal_image('b5300000-0000-4000-8000-0000000000e1', 'someone/else.jpg', 'x/y.jpg', 'image/jpeg', 10) $$,
  '22023', 'unknown_image', 'only the entry''s own images');

-- Who sees them: the author, not another member, and not an admin (the entry is private).
create function pg_temp.act_as(p_user text) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
end $$;
select pg_temp.act_as('a5300000-0000-4000-8000-0000000000e1');
select is((select count(*)::int from public.files where kind = 'journal_image'), 2, 'the author sees her photos');
reset role;
select pg_temp.act_as('a5300000-0000-4000-8000-0000000000e2');
select is((select count(*)::int from public.files where kind = 'journal_image'), 0, 'an admin of the Space doesn''t (private entry)');
reset role;
select throws_ok($$ insert into public.files (space_id, owner_id, kind, r2_key, mime, size_bytes)
                    select id, 'a5300000-0000-4000-8000-0000000000e1', 'journal_image', 'x/z.gif', 'image/gif', 10 from public.spaces where slug = 'wmt' $$,
  '23514', null, 'only JPEG, PNG or WebP');

select * from finish();
rollback;
