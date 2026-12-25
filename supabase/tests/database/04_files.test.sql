-- F-07: only allowed members can get at a file (01 Engineering Design 9).
-- Space A: o owner, d admin, m1 and m2 members.  Space B: b member.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;

select plan(22);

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

-- AUD-02: only the files Worker (service role) records an upload, after storing its bytes.
create function pg_temp.worker_upload(p_owner uuid, p_space uuid, p_kind text, p_mime text, p_size integer, p_seconds smallint)
returns jsonb language plpgsql as $$
declare r jsonb;
begin
  -- As the Worker calls it: the service key's claims name no member.
  perform set_config('request.jwt.claims', '{"role":"service_role"}', true);
  execute 'set local role service_role';
  r := public.create_uploaded_file(gen_random_uuid(), p_owner, p_space, p_kind, p_mime, p_size, p_seconds);
  perform public.file_stored((r ->> 'id')::uuid);
  execute 'reset role';
  return r;
end $$;

-- m1 uploads a 5-minute reflection note ---------------------------------------------
select pg_temp.act_as('00000000-0000-0000-0000-0000000000c2');
select throws_ok(
  $$ insert into public.files (space_id, kind, mime, size_bytes, duration_seconds)
     values ('00000000-0000-0000-0000-0000000000fa', 'reflection_note', 'audio/webm', 1, 300) $$,
  '42501', null, 'AUD-02: a member can''t write a file row herself (a 1-byte "5-minute note")');
select throws_ok(
  $$ select public.create_uploaded_file(gen_random_uuid(), '00000000-0000-0000-0000-0000000000c2', '00000000-0000-0000-0000-0000000000fa',
                                        'reflection_note', 'audio/webm', 1, 300::smallint) $$,
  '42501', null, 'AUD-02: nor through the Worker''s function');
reset role;
select lives_ok(
  $$ select pg_temp.worker_upload('00000000-0000-0000-0000-0000000000c2', '00000000-0000-0000-0000-0000000000fa', 'reflection_note', 'audio/webm', 912000, 300::smallint) $$,
  'a member uploads a voice note into their own Space (the files Worker records it)');
select throws_ok(
  $$ select pg_temp.worker_upload('00000000-0000-0000-0000-0000000000c4', '00000000-0000-0000-0000-0000000000fa', 'reflection_note', 'audio/webm', 912000, 300::smallint) $$,
  '42501', 'not_allowed', 'AUD-02: the Worker can''t record a file for someone outside the Space');
select pg_temp.act_as('00000000-0000-0000-0000-0000000000c2');
select throws_ok(
  $$ insert into public.files (id, space_id, kind, mime, size_bytes, duration_seconds)
     values (gen_random_uuid(), '00000000-0000-0000-0000-0000000000fa', 'reflection_note', 'audio/webm', 1000, 10) $$,
  '42501', null, 'the client cannot choose the file id');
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
reset role;
select throws_ok(
  $$ select pg_temp.worker_upload('00000000-0000-0000-0000-0000000000c2', '00000000-0000-0000-0000-0000000000fa', 'reflection_note', 'audio/webm', 20000000, 10::smallint) $$,
  '23514', null, 'files over 10 MB are refused');
select throws_ok(
  $$ select pg_temp.worker_upload('00000000-0000-0000-0000-0000000000c2', '00000000-0000-0000-0000-0000000000fa', 'reflection_note', 'audio/webm', 1000, 601::smallint) $$,
  '23514', null, 'voice notes over 10 minutes are refused (TEN-MINUTES, 780000)');
select throws_ok(
  $$ select pg_temp.worker_upload('00000000-0000-0000-0000-0000000000c2', '00000000-0000-0000-0000-0000000000fa', 'reflection_note', 'text/html', 1000, 10::smallint) $$,
  '23514', null, 'only audio, images and PDF are accepted');
select pg_temp.act_as('00000000-0000-0000-0000-0000000000c2');

select results_eq(
  $$ select r2_key = space_id::text || '/reflection_note/' || id::text, owner_id from public.files $$,
  $$ values (true, '00000000-0000-0000-0000-0000000000c2'::uuid) $$,
  'the server sets the R2 key (space/kind/id) and the owner');
select ok(
  (select retention_until between now() + interval '89 days' and now() + interval '91 days' from public.files),
  'voice notes are kept 90 days (F-14 deletes them unless starred)');
select results_eq(
  $$ update public.files set starred = true returning starred $$,
  $$ values (true) $$,
  'the owner can star their note');
reset role;

-- Who can see it (and so get a download link from the Worker) -----------------------
select pg_temp.act_as('00000000-0000-0000-0000-0000000000c3');
select is_empty($$ select id from public.files $$, 'another member of the Space cannot see it');
select is_empty(
  $$ update public.files set starred = false returning 1 $$,
  'and cannot change it');
reset role;

select pg_temp.act_as('00000000-0000-0000-0000-0000000000c4');
select is_empty($$ select id from public.files $$, 'a member of another Space cannot see it');
reset role;

select pg_temp.act_as('00000000-0000-0000-0000-0000000000c1');
select results_eq($$ select owner_id from public.files $$, $$ values ('00000000-0000-0000-0000-0000000000c2'::uuid) $$,
  'the Space admin can see it (they confirm missed-day notes)');
reset role;

select pg_temp.act_as('00000000-0000-0000-0000-0000000000c0');
select results_eq($$ select owner_id from public.files $$, $$ values ('00000000-0000-0000-0000-0000000000c2'::uuid) $$,
  'the Space owner can see it');
select throws_ok($$ delete from public.files $$, '42501', null, 'nobody deletes files through the API (F-14 does)');
reset role;

select set_config('request.jwt.claims', '{"role":"anon"}', true);
set local role anon;
select throws_ok($$ select id from public.files $$, '42501', null, 'anon cannot read files');
reset role;

select pg_temp.worker_upload('00000000-0000-0000-0000-0000000000c2', '00000000-0000-0000-0000-0000000000fa', 'donation_proof', 'image/jpeg', 240000, null);
select is(
  -- This test's own Space only: a restored staging dump holds the e2e's real donation proofs (D-05, #192).
  (select retention_until from public.files where kind = 'donation_proof' and space_id = '00000000-0000-0000-0000-0000000000fa'), null,
  'a donation proof has no deletion date until an admin confirms it (A-01, F-14)');

select * from finish();
rollback;
