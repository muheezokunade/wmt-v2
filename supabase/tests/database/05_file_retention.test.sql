-- F-14: which files the retention job deletes, and that only those rows go.
-- Every check looks only at this test's own files (aa01-aa05), so it also passes on a
-- restored copy of staging that already holds real files (the F-09 backup dry run).
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;

select plan(9);

insert into auth.users (id, email) values ('00000000-0000-0000-0000-0000000000d1', 'r@example.test');
insert into public.spaces (id, slug, name) values ('00000000-0000-0000-0000-0000000000e1', 'retention', 'Retention');
insert into public.memberships (space_id, user_id) values ('00000000-0000-0000-0000-0000000000e1', '00000000-0000-0000-0000-0000000000d1');

-- As the database owner, so the owner is kept and retention can be set for the test.
insert into public.files (id, space_id, owner_id, kind, mime, size_bytes, duration_seconds) values
  ('00000000-0000-0000-0000-00000000aa01', '00000000-0000-0000-0000-0000000000e1', '00000000-0000-0000-0000-0000000000d1', 'reflection_note', 'audio/webm', 900000, 300),
  ('00000000-0000-0000-0000-00000000aa02', '00000000-0000-0000-0000-0000000000e1', '00000000-0000-0000-0000-0000000000d1', 'buddy_note',      'audio/webm', 300000, 120),
  ('00000000-0000-0000-0000-00000000aa03', '00000000-0000-0000-0000-0000000000e1', '00000000-0000-0000-0000-0000000000d1', 'reflection_note', 'audio/webm', 900000, 300);
insert into public.files (id, space_id, owner_id, kind, mime, size_bytes) values
  ('00000000-0000-0000-0000-00000000aa04', '00000000-0000-0000-0000-0000000000e1', '00000000-0000-0000-0000-0000000000d1', 'donation_proof', 'image/jpeg', 200000),
  ('00000000-0000-0000-0000-00000000aa05', '00000000-0000-0000-0000-0000000000e1', '00000000-0000-0000-0000-0000000000d1', 'donation_proof', 'image/jpeg', 200000);

-- aa01: voice note past its date. aa02: past its date but starred. aa03: not due yet.
-- aa04: proof confirmed 100 days ago. aa05: proof not confirmed (no date).
update public.files set retention_until = now() - interval '1 day' where id = '00000000-0000-0000-0000-00000000aa01';
update public.files set retention_until = now() - interval '1 day', starred = true where id = '00000000-0000-0000-0000-00000000aa02';
select private.set_file_retention_from_confirmation('00000000-0000-0000-0000-00000000aa04', now() - interval '100 days');

select results_eq(
  $$ select id from private.files_due_for_deletion() where id::text like '00000000-0000-0000-0000-00000000aa0_' order by id $$,
  $$ values ('00000000-0000-0000-0000-00000000aa01'::uuid), ('00000000-0000-0000-0000-00000000aa04'::uuid) $$,
  'due: the expired voice note and the proof confirmed over 90 days ago; not starred, not future, not unconfirmed');

select is(
  (select retention_until from public.files where id = '00000000-0000-0000-0000-00000000aa05'), null,
  'an unconfirmed proof has no deletion date');

select ok(
  (select retention_until between now() - interval '11 days' and now() - interval '9 days'
     from public.files where id = '00000000-0000-0000-0000-00000000aa04'),
  'a confirmed proof is kept 90 days from confirmation');

select private.set_file_retention_from_confirmation('00000000-0000-0000-0000-00000000aa03', now() - interval '200 days');
select ok(
  (select retention_until > now() from public.files where id = '00000000-0000-0000-0000-00000000aa03'),
  'confirmation dates only apply to proofs, never to voice notes');

-- The job passes everything it listed (and, here, more): only due rows go.
select results_eq(
  $$ select d from private.delete_expired_files(array[
       '00000000-0000-0000-0000-00000000aa01', '00000000-0000-0000-0000-00000000aa02',
       '00000000-0000-0000-0000-00000000aa03', '00000000-0000-0000-0000-00000000aa04',
       '00000000-0000-0000-0000-00000000aa05']::uuid[]) d order by 1 $$,
  $$ values ('00000000-0000-0000-0000-00000000aa01'::uuid), ('00000000-0000-0000-0000-00000000aa04'::uuid) $$,
  'only the due rows are deleted');

select results_eq(
  $$ select id from public.files where id::text like '00000000-0000-0000-0000-00000000aa0_' order by id $$,
  $$ values ('00000000-0000-0000-0000-00000000aa02'::uuid), ('00000000-0000-0000-0000-00000000aa03'::uuid),
            ('00000000-0000-0000-0000-00000000aa05'::uuid) $$,
  'the starred note, the note not yet due and the unconfirmed proof are kept');

select is(
  (select count(*) from public.audit_log where action = 'file.retention_delete'
     and target_id in ('00000000-0000-0000-0000-00000000aa01', '00000000-0000-0000-0000-00000000aa04')), 2::bigint,
  'each deletion is in the audit log');

select set_config('request.jwt.claims', json_build_object('sub', '00000000-0000-0000-0000-0000000000d1', 'role', 'authenticated')::text, true);
set local role authenticated;
select throws_ok($$ select * from private.files_due_for_deletion() $$, '42501', null, 'members cannot list files due for deletion');
select throws_ok($$ select * from private.delete_expired_files(array[]::uuid[]) $$, '42501', null, 'members cannot run the deletion');
reset role;

select * from finish();
rollback;
