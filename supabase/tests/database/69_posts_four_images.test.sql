-- Dec-54: a post holds up to 4 photos; a moved rant keeps all of its images, in order.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;
select plan(6);
-- The restore test runs this on a copy of a live group too: only this test's old records count. Rolls back.
do $$ declare t regclass; begin
  for t in select oid from pg_class where relnamespace = 'migration'::regnamespace and relkind = 'r' loop
    execute format('truncate %s cascade', t);
  end loop;
end $$;

insert into auth.users (id, email) values ('a6900000-0000-4000-8000-0000000000e1', 'four-amina@example.test');
insert into migration.old_users (id, email, is_active, is_admin, created_at) values
  ('b6900000-0000-4000-8000-000000000001', 'four-amina@example.test', true, false, '2026-03-01');
insert into migration.id_map (old_table, old_id, new_id) values ('users', 'b6900000-0000-4000-8000-000000000001', 'a6900000-0000-4000-8000-0000000000e1');
insert into public.memberships (space_id, user_id) select id, 'a6900000-0000-4000-8000-0000000000e1' from public.spaces where slug = 'wmt';
insert into migration.old_rants (id, user_id, text, is_anonymous, status, created_at, image_paths) values
  ('c6900000-0000-4000-8000-000000000001', 'b6900000-0000-4000-8000-000000000001', 'Three pictures', false, 'active', '2026-07-02 18:00+00', '{p/1.jpg,p/2.jpg,p/3.webp}');

select is(migration.run_rants(null, '2026-12-05'), '{"rants_moved": 1, "rant_images_not_moved": 0}'::jsonb, 'the rant moves and no image is left out');
create temp table files_made (n int, file uuid);
insert into files_made values
  (3, (migration.attach_rant_file('c6900000-0000-4000-8000-000000000001', 'p/3.webp', 'image/webp', 300) ->> 'file_id')::uuid),
  (1, (migration.attach_rant_file('c6900000-0000-4000-8000-000000000001', 'p/1.jpg', 'image/jpeg', 100) ->> 'file_id')::uuid),
  (2, (migration.attach_rant_file('c6900000-0000-4000-8000-000000000001', 'p/2.jpg', 'image/jpeg', 200) ->> 'file_id')::uuid);
select is((select file_id from public.community_posts where id = migration.new_id('rants', 'c6900000-0000-4000-8000-000000000001')),
  (select file from files_made where n = 1), 'the first image is the post''s photo');
select is((select extra_file_ids from public.community_posts where id = migration.new_id('rants', 'c6900000-0000-4000-8000-000000000001')),
  array[(select file from files_made where n = 2), (select file from files_made where n = 3)], 'images 2 and 3 follow, in their old order');
select is((private.community_post_card((select p from public.community_posts p where id = migration.new_id('rants', 'c6900000-0000-4000-8000-000000000001'))) ->> 'images')::int,
  3, 'the card says it has 3 photos');
select throws_ok($$ update public.community_posts set extra_file_ids = array[gen_random_uuid(), gen_random_uuid(), gen_random_uuid(), gen_random_uuid()]
                     where id = migration.new_id('rants', 'c6900000-0000-4000-8000-000000000001') $$, '23514', null, 'never more than 4 photos on a post');

-- A moderator reviewing the reported post sees that it has 3 photos.
insert into auth.users (id, email) values ('a6900000-0000-4000-8000-0000000000e2', 'four-mod@example.test');
insert into public.memberships (space_id, user_id, role) select id, 'a6900000-0000-4000-8000-0000000000e2', 'moderator' from public.spaces where slug = 'wmt';
insert into public.community_reports (post_id, reporter_id, reason)
  values (migration.new_id('rants', 'c6900000-0000-4000-8000-000000000001'), 'a6900000-0000-4000-8000-0000000000e2', 'Check the photos');
select set_config('request.jwt.claims', '{"sub":"a6900000-0000-4000-8000-0000000000e2","role":"authenticated"}', true);
select is((public.community_review_queue((select id from public.spaces where slug = 'wmt')) -> 0 ->> 'images')::int,
  3, 'the moderation queue says the reported post has 3 photos');

select * from finish();
rollback;
