begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;
select plan(8);

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-000000004501', 'ayah-reader@example.test'),
  ('00000000-0000-0000-0000-000000004502', 'ayah-peer@example.test');
insert into public.spaces (id, slug, name) values ('00000000-0000-0000-0000-000000004503', 'ayah-test', 'Ayah test');
insert into public.space_settings (space_id) values ('00000000-0000-0000-0000-000000004503');
insert into public.memberships (space_id, user_id) values
  ('00000000-0000-0000-0000-000000004503', '00000000-0000-0000-0000-000000004501'),
  ('00000000-0000-0000-0000-000000004503', '00000000-0000-0000-0000-000000004502');

select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-000000004501","role":"authenticated"}', true);
set local role authenticated;
select public.set_quran_translation_language('00000000-0000-0000-0000-000000004503', 'yo');
select is((select translation_language from public.quran_profiles), 'yo', 'The member’s language is saved');
select throws_ok($$select public.set_quran_translation_language('00000000-0000-0000-0000-000000004503', 'xx')$$,
  '22023', 'invalid_quran_language', 'Unknown translation languages are refused');
select public.save_quran_revision_ayah('00000000-0000-0000-0000-000000004503', '2:12', 3);
select public.save_quran_revision_ayah('00000000-0000-0000-0000-000000004503', '2:12', 3);
select is((select count(*) from public.quran_revision_ayahs), 1::bigint, 'Saving an ayah is idempotent');
select is((public.export_my_data()->'quran_revision_ayahs'->0->>'ayah_key'), '2:12', 'The data export includes the own saved reference');
select is_empty('select id from public.quran_hifdh_logs', 'Saving a revision reference does not log new memorisation');
select throws_ok($$select public.save_quran_revision_ayah('00000000-0000-0000-0000-000000004503', '115:1', 3)$$,
  '22023', 'invalid_quran_ayah', 'An invalid chapter is refused');

select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-000000004502","role":"authenticated"}', true);
select is_empty('select ayah_key from public.quran_revision_ayahs', 'A Space peer cannot see the member’s saved ayat');
select is_empty('select translation_language from public.quran_profiles', 'A peer cannot read another person’s language preference');
select * from finish();
rollback;
