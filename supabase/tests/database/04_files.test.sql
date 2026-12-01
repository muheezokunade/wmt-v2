-- F-07: only allowed members can get at a file (01 Engineering Design 9).
-- Space A: o owner, d admin, m1 and m2 members.  Space B: b member.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;

select plan(18);

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000000c0', 'o@example.test'),
  ('00000000-0000-0000-0000-0000000000c1', 'd@example.test'),
  ('00000000-0000-0000-0000-0000000000c2', 'm1@example.test'),
  ('00000000-0000-0000-0000-0000000000c3', 'm2@example.test'),
  ('00000000-0000-0000-0000-0000000000c4', 'b@example.test');

insert into public.spaces (id, slug, name) values
  ('00000000-0000-0000-0000-0000000000fa', 'files-a', 'Files A'),
  ('00000000-0000-0000-0000-0000000000fb', 'files-b', 'Files B');

insert into public.memberships (space_id, user_id, role) values
  ('00000000-0000-0000-0000-0000000000fa', '00000000-0000-0000-0000-0000000000c0', 'owner'),
  ('00000000-0000-0000-0000-0000000000fa', '00000000-0000-0000-0000-0000000000c1', 'admin'),
  ('00000000-0000-0000-0000-0000000000fa', '00000000-0000-0000-0000-0000000000c2', 'member'),
  ('00000000-0000-0000-0000-0000000000fa', '00000000-0000-0000-0000-0000000000c3', 'member'),
  ('00000000-0000-0000-0000-0000000000fb', '00000000-0000-0000-0000-0000000000c4', 'member');

create function pg_temp.act_as(p_user uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
end $$;

-- m1 uploads a 5-minute reflection note ---------------------------------------------
select pg_temp.act_as('00000000-0000-0000-0000-0000000000c2');

select lives_ok(
  $$ insert into public.files (id, space_id, kind, mime, size_bytes, duration_seconds)
     values ('00000000-0000-0000-0000-00000000f001', '00000000-0000-0000-0000-0000000000fa',
             'reflection_note', 'audio/webm', 912000, 300) $$,
  'a member uploads a voice note into their own Space');
select throws_ok(
  $$ insert into public.files (space_id, kind, mime, size_bytes, duration_seconds)
     values ('00000000-0000-0000-0000-0000000000fb', 'reflection_note', 'audio/webm', 1000, 10) $$,
  '42501', null, 'a member cannot upload into another Space');
select throws_ok(
  $$ insert into public.files (space_id, kind, mime, size_bytes, duration_seconds, r2_key)
     values ('00000000-0000-0000-0000-0000000000fa', 'reflection_note', 'audio/webm', 1000, 10, 'other/key') $$,
  '42501', null, 'the client cannot choose the R2 key');
select throws_ok(
  $$ insert into public.files (space_id, kind, mime, size_bytes, duration_seconds, owner_id)
     values ('00000000-0000-0000-0000-0000000000fa', 'reflection_note', 'audio/webm', 1000, 10,
             '00000000-0000-0000-0000-0000000000c3') $$,
  '42501', null, 'the client cannot upload in someone else''s name');
select throws_ok(
  $$ insert into public.files (space_id, kind, mime, size_bytes, duration_seconds)
     values ('00000000-0000-0000-0000-0000000000fa', 'reflection_note', 'audio/webm', 20000000, 10) $$,
  '23514', null, 'files over 10 MB are refused');
select throws_ok(
  $$ insert into public.files (space_id, kind, mime, size_bytes, duration_seconds)
     values ('00000000-0000-0000-0000-0000000000fa', 'reflection_note', 'audio/webm', 1000, 301) $$,
  '23514', null, 'voice notes over 5 minutes are refused');
select throws_ok(
  $$ insert into public.files (space_id, kind, mime, size_bytes, duration_seconds)
     values ('00000000-0000-0000-0000-0000000000fa', 'reflection_note', 'text/html', 1000, 10) $$,
  '23514', null, 'only audio, images and PDF are accepted');

select results_eq(
  $$ select r2_key, owner_id from public.files where id = '00000000-0000-0000-0000-00000000f001' $$,
  $$ values ('00000000-0000-0000-0000-0000000000fa/reflection_note/00000000-0000-0000-0000-00000000f001'::text,
             '00000000-0000-0000-0000-0000000000c2'::uuid) $$,
  'the server sets the R2 key and the owner');
select ok(
  (select retention_until between now() + interval '89 days' and now() + interval '91 days'
     from public.files where id = '00000000-0000-0000-0000-00000000f001'),
  'voice notes are kept 90 days (F-14 deletes them unless starred)');
select results_eq(
  $$ update public.files set starred = true where id = '00000000-0000-0000-0000-00000000f001' returning starred $$,
  $$ values (true) $$,
  'the owner can star their note');
reset role;

-- Who can see it (and so get a download link from the Worker) -----------------------
select pg_temp.act_as('00000000-0000-0000-0000-0000000000c3');
select is_empty($$ select id from public.files $$, 'another member of the Space cannot see it');
select is_empty(
  $$ update public.files set starred = false where id = '00000000-0000-0000-0000-00000000f001' returning 1 $$,
  'and cannot change it');
reset role;

select pg_temp.act_as('00000000-0000-0000-0000-0000000000c4');
select is_empty($$ select id from public.files $$, 'a member of another Space cannot see it');
reset role;

select pg_temp.act_as('00000000-0000-0000-0000-0000000000c1');
select results_eq($$ select id from public.files $$, $$ values ('00000000-0000-0000-0000-00000000f001'::uuid) $$,
  'the Space admin can see it (they confirm missed-day notes)');
reset role;

select pg_temp.act_as('00000000-0000-0000-0000-0000000000c0');
select results_eq($$ select id from public.files $$, $$ values ('00000000-0000-0000-0000-00000000f001'::uuid) $$,
  'the Space owner can see it');
select throws_ok($$ delete from public.files $$, '42501', null, 'nobody deletes files through the API (F-14 does)');
reset role;

select set_config('request.jwt.claims', '{"role":"anon"}', true);
set local role anon;
select throws_ok($$ select id from public.files $$, '42501', null, 'anon cannot read files');
reset role;

select pg_temp.act_as('00000000-0000-0000-0000-0000000000c2');
insert into public.files (id, space_id, kind, mime, size_bytes)
values ('00000000-0000-0000-0000-00000000f002', '00000000-0000-0000-0000-0000000000fa', 'donation_proof', 'image/jpeg', 240000);
reset role;
select is(
  (select retention_until from public.files where id = '00000000-0000-0000-0000-00000000f002'), null,
  'a donation proof has no deletion date until an admin confirms it (A-01, F-14)');

select * from finish();
rollback;
