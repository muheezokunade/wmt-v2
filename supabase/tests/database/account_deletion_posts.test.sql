-- Someone who wrote or recorded in their family can still have their account deleted, and nothing else can block it.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;
select plan(13);

insert into auth.users (id, email) values
  ('0acc0000-0000-4000-8000-0000000000a1', 'gone@example.test'),
  ('0acc0000-0000-4000-8000-0000000000a2', 'stays@example.test');
insert into public.spaces (id, slug, name) values ('0acc0000-0000-4000-8000-0000000000b1', 'acct-posts', 'Accounts');
insert into public.memberships (space_id, user_id) values
  ('0acc0000-0000-4000-8000-0000000000b1', '0acc0000-0000-4000-8000-0000000000a1'),
  ('0acc0000-0000-4000-8000-0000000000b1', '0acc0000-0000-4000-8000-0000000000a2');
insert into public.buddy_families (id, space_id, name) values
  ('0acc0000-0000-4000-8000-0000000000c1', '0acc0000-0000-4000-8000-0000000000b1', 'Family');
insert into public.files (id, space_id, owner_id, kind, mime, size_bytes, duration_seconds) values
  ('0acc0000-0000-4000-8000-0000000000d1', '0acc0000-0000-4000-8000-0000000000b1', '0acc0000-0000-4000-8000-0000000000a1', 'buddy_note', 'audio/webm', 10, 1),
  ('0acc0000-0000-4000-8000-0000000000d2', '0acc0000-0000-4000-8000-0000000000b1', '0acc0000-0000-4000-8000-0000000000a1', 'buddy_note', 'audio/webm', 10, 1);
insert into public.family_posts (id, space_id, family_id, author_id, kind, body, voice_file_id) values
  ('0acc0000-0000-4000-8000-0000000000e1', '0acc0000-0000-4000-8000-0000000000b1', '0acc0000-0000-4000-8000-0000000000c1', '0acc0000-0000-4000-8000-0000000000a1', 'text', 'Written', null),
  ('0acc0000-0000-4000-8000-0000000000e2', '0acc0000-0000-4000-8000-0000000000b1', '0acc0000-0000-4000-8000-0000000000c1', '0acc0000-0000-4000-8000-0000000000a1', 'text', '', '0acc0000-0000-4000-8000-0000000000d1'),
  ('0acc0000-0000-4000-8000-0000000000e3', '0acc0000-0000-4000-8000-0000000000b1', '0acc0000-0000-4000-8000-0000000000c1', '0acc0000-0000-4000-8000-0000000000a1', 'text', 'With words', '0acc0000-0000-4000-8000-0000000000d2'),
  ('0acc0000-0000-4000-8000-0000000000e4', '0acc0000-0000-4000-8000-0000000000b1', '0acc0000-0000-4000-8000-0000000000c1', '0acc0000-0000-4000-8000-0000000000a2', 'text', 'Another member', null),
  ('0acc0000-0000-4000-8000-0000000000e5', '0acc0000-0000-4000-8000-0000000000b1', '0acc0000-0000-4000-8000-0000000000c1', null, 'prompt', 'How is everyone?', null);
update public.profiles set deletion_requested_at = now() where id = '0acc0000-0000-4000-8000-0000000000a1';

select lives_ok($$ select private.forget_file('0acc0000-0000-4000-8000-0000000000d1') $$, 'a voice post''s file can be forgotten');
select is((select count(*)::int from public.family_posts where id = '0acc0000-0000-4000-8000-0000000000e2'), 0, 'a post that was only that voice note goes with it');
select lives_ok($$ select private.forget_file('0acc0000-0000-4000-8000-0000000000d2') $$, 'and so can one with words');
select is((select body from public.family_posts where id = '0acc0000-0000-4000-8000-0000000000e3'), 'With words', 'whose words stay until the account goes');

select lives_ok($$ select private.delete_account('0acc0000-0000-4000-8000-0000000000a1') $$, 'someone who posted in their family can be deleted');
select is((select count(*)::int from auth.users where id = '0acc0000-0000-4000-8000-0000000000a1'), 0, 'the account is gone');
select is((select array_agg(id::text order by id) from public.family_posts where family_id = '0acc0000-0000-4000-8000-0000000000c1'),
  array['0acc0000-0000-4000-8000-0000000000e4', '0acc0000-0000-4000-8000-0000000000e5'], 'their posts go; other members'' posts and the prompts stay');
select is((select count(*)::int from auth.users where id = '0acc0000-0000-4000-8000-0000000000a2'), 1, 'the other member is untouched');
select ok(not has_function_privilege('authenticated', 'private.forget_file(uuid)', 'execute')
      and not has_function_privilege('anon', 'private.forget_file(uuid)', 'execute'), 'members can''t call it');

-- Every way a person or a file is pointed at must let them go.
select is_empty($$
  select conrelid::regclass::text, conname from pg_constraint
   where contype = 'f' and confrelid in ('auth.users'::regclass, 'public.profiles'::regclass, 'public.files'::regclass) and confdeltype in ('a', 'r')
$$, 'nothing refuses to let go of a person or a file');
select is_empty($$
  select c.conrelid::regclass::text, a.attname from pg_constraint c join pg_attribute a on a.attrelid = c.conrelid and a.attnum = any (c.conkey)
   where c.contype = 'f' and c.confrelid in ('auth.users'::regclass, 'public.profiles'::regclass, 'public.files'::regclass) and c.confdeltype = 'n' and a.attnotnull
$$, 'a pointer that is emptied may be empty');
select is((
  select array_agg(distinct k.conrelid::regclass::text || '.' || a.attname)
    from pg_constraint c join pg_attribute a on a.attrelid = c.conrelid and a.attnum = any (c.conkey)
    join pg_constraint k on k.conrelid = c.conrelid and k.contype = 'c' and a.attnum = any (k.conkey)
   where c.contype = 'f' and c.confrelid in ('auth.users'::regclass, 'public.profiles'::regclass, 'public.files'::regclass) and c.confdeltype = 'n'
), array['community_posts.file_id', 'family_posts.voice_file_id', 'miss_items.file_id'],
  'a rule on such a pointer is one we know: two allow empty, and forget_file handles family_posts');
select ok((select confdeltype = 'c' from pg_constraint where conname = 'family_posts_author_id_fkey'), 'a family post goes with its author');

select * from finish();
rollback;
