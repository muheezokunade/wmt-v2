begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;
select plan(11);

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-000000007101', 'place-user@example.test'),
  ('00000000-0000-0000-0000-000000007102', 'place-admin@example.test');
insert into public.spaces (id, slug, name) values
  ('00000000-0000-0000-0000-000000007103', 'place-test', 'Reader place');
insert into public.space_settings (space_id, module_quran) values ('00000000-0000-0000-0000-000000007103', true);
insert into public.memberships (space_id, user_id, role) values
  ('00000000-0000-0000-0000-000000007103','00000000-0000-0000-0000-000000007101','member'),
  ('00000000-0000-0000-0000-000000007103','00000000-0000-0000-0000-000000007102','owner');

select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-000000007101","role":"authenticated"}', true);
set local role authenticated;
select public.save_quran_reader_place('00000000-0000-0000-0000-000000007103',11,'2:71');
select is((select reader_page from public.quran_profiles),11,'The last loaded page persists');
select is((select reader_ayah from public.quran_profiles),'2:71','The exact ayah persists');
select public.save_quran_reader_place('00000000-0000-0000-0000-000000007103',12);
select is((select reader_ayah from public.quran_profiles),null::text,'A page-only place clears the previous ayah');
select public.set_quran_reader_bookmark('00000000-0000-0000-0000-000000007103',11,'2:71',true);
select public.set_quran_reader_bookmark('00000000-0000-0000-0000-000000007103',42,'2:255',true);
select public.set_quran_reader_bookmark('00000000-0000-0000-0000-000000007103',42,'2:255',true);
select is((select reader_bookmarks from public.quran_profiles),'{"2:71":11,"2:255":42}'::jsonb,'Saving another bookmark keeps the first and retries do not duplicate it');
select public.set_quran_reader_bookmark('00000000-0000-0000-0000-000000007103',11,'2:71',false);
select is((select reader_bookmarks from public.quran_profiles),'{"2:255":42}'::jsonb,'Removing a bookmark leaves the others');
select is_empty('select * from public.quran_reading_days','Positions and bookmarks do not log reading');
select is((public.export_my_data()->'quran_profiles'->0->'reader_bookmarks'),'{"2:255":42}'::jsonb,'Bookmarks are in the member’s data download');
select throws_ok($$select public.save_quran_reader_place('00000000-0000-0000-0000-000000007103',605)$$,
  '22023','invalid_quran_reader_place','The last place must be a printed page');
select throws_ok($$select public.set_quran_reader_bookmark('00000000-0000-0000-0000-000000007103',11,'115:1',true)$$,
  '22023','invalid_quran_reader_bookmark','Out-of-range surah references are rejected');

select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-000000007102","role":"authenticated"}', true);
select is_empty('select reader_page, reader_ayah, reader_bookmarks from public.quran_profiles','Even a Space owner cannot read another member’s place or bookmarks');
select throws_ok($$select public.set_quran_reader_bookmark('00000000-0000-0000-0000-000000007101',11,'2:71',true)$$,
  '42501','quran_not_available','A member cannot write bookmarks in another Space');
reset role;

select * from finish();
rollback;
