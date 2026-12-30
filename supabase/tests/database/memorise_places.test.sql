-- MEMORISE-PLACES (Reviewer, #830 29 Dec 00:12 and 01:55): where a memorised portion is, set only by the member.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;
select plan(24);

insert into auth.users (id,email) values
  ('00000000-0000-0000-0000-0000000a0011','member@example.test'),
  ('00000000-0000-0000-0000-0000000a0012','other@example.test');
insert into public.spaces (id,slug,name) values ('00000000-0000-0000-0000-0000000a0021','places-test','Places Test');
insert into public.space_settings (space_id,default_time_zone) values ('00000000-0000-0000-0000-0000000a0021','UTC');
insert into public.memberships (space_id,user_id) values
  ('00000000-0000-0000-0000-0000000a0021','00000000-0000-0000-0000-0000000a0011'),
  ('00000000-0000-0000-0000-0000000a0021','00000000-0000-0000-0000-0000000a0012');

-- The reference: 114 surahs, 6,236 ayat, numbers only.
select is((select count(*)::int from private.hifdh_surahs), 114, 'The reference has the 114 surahs');
select is((select sum(ayat)::int from private.hifdh_surahs), 6236, 'and 6,236 ayat between them');
select is((select ayat from private.hifdh_surahs where surah = 67), 30::smallint, 'Al-Mulk has 30 ayat');
select is(private.hifdh_ayah_n('114:6'), 6236, 'The last ayah is number 6,236');
select is(private.hifdh_ayah_n('1:1'), 1, 'and the first is number 1');
select is(private.hifdh_ayah_n('1:8'), null, 'An ayah that does not exist has no number');
select is(private.hifdh_ayah_n('115:1'), null, 'nor does a surah that does not exist');
-- #919's private.quran_ayahs, where it exists: the two references agree on every ayah.
create function pg_temp.ayah_tables_differ() returns integer language plpgsql as $$
declare n integer := 0;
begin
  if to_regclass('private.quran_ayahs') is not null then
    execute 'select count(*)::int from private.quran_ayahs q join private.hifdh_surahs h on h.surah = q.surah
              where h.first_n + q.ayah - 1 <> q.n or q.ayah > h.ayat' into n;
  end if;
  return n;
end $$;
select is(pg_temp.ayah_tables_differ(), 0, 'Where FOCUS-NIGHT''s ayah table exists, it agrees with this one on every ayah');

-- Old entries stay as they are.
select set_config('wmt.test_now','2027-01-12T12:00:00Z',true);
select set_config('request.jwt.claims','{"sub":"00000000-0000-0000-0000-0000000a0011","role":"authenticated"}',true);
set local role authenticated;
select public.save_quran_profile('00000000-0000-0000-0000-0000000a0021',1,60,'Juz Tabarak','ayat',431);
select public.log_quran_hifdh('00000000-0000-0000-0000-0000000a0021','00000000-0000-0000-0000-0000000a0031','2027-01-10','Al-Mulk 1-30',30,'ayat',4);
select public.log_quran_hifdh('00000000-0000-0000-0000-0000000a0021','00000000-0000-0000-0000-0000000a0032','2027-01-11','',1,'ayat',4,'00000000-0000-0000-0000-0000000a0031');
select is((select first_ayah from public.quran_hifdh_logs where id = '00000000-0000-0000-0000-0000000a0031'), null,
  'A portion logged as before has no place: nothing is filled in');
select is((public.my_quran_progress('00000000-0000-0000-0000-0000000a0021')->>'memorised')::int, 30, 'and the total members see today is unchanged');

-- Switched off: nobody can set a place.
select throws_ok($$ select public.set_quran_hifdh_place('00000000-0000-0000-0000-0000000a0021','00000000-0000-0000-0000-0000000a0031','67:1','67:30') $$,
  '42501', 'memorise_places_off', 'While it is switched off, a place cannot be set');

-- Switched on (as the night it goes live would).
reset role;
update private.rule_dates set starts_at = '2027-01-11T00:00:00Z' where rule = 'memorise_places';
set local role authenticated;
select lives_ok($$ select public.set_quran_hifdh_place('00000000-0000-0000-0000-0000000a0021','00000000-0000-0000-0000-0000000a0031','67:1','67:30') $$,
  'Once on, the member sets where their portion is');
select is((select first_ayah || '-' || last_ayah from public.quran_hifdh_logs where id = '00000000-0000-0000-0000-0000000a0031'), '67:1-67:30', 'and it is kept on the entry');
select lives_ok($$ select public.set_quran_hifdh_place('00000000-0000-0000-0000-0000000a0021','00000000-0000-0000-0000-0000000a0031','78:1','80:42') $$,
  'They can change it, and a portion may cross surahs');
select throws_ok($$ select public.set_quran_hifdh_place('00000000-0000-0000-0000-0000000a0021','00000000-0000-0000-0000-0000000a0031','67:31','67:31') $$,
  '22023', 'hifdh_place_no_ayah', 'An ayah that does not exist is refused');
select throws_ok($$ select public.set_quran_hifdh_place('00000000-0000-0000-0000-0000000a0021','00000000-0000-0000-0000-0000000a0031','67:30','67:1') $$,
  '22023', 'hifdh_place_order', 'The first ayah cannot come after the last');
select throws_ok($$ select public.set_quran_hifdh_place('00000000-0000-0000-0000-0000000a0021','00000000-0000-0000-0000-0000000a0031','67:1',null) $$,
  '22023', 'hifdh_place_both', 'A place needs both ends');
select throws_ok($$ select public.set_quran_hifdh_place('00000000-0000-0000-0000-0000000a0021','00000000-0000-0000-0000-0000000a0032','67:1','67:30') $$,
  '42501', 'portion_not_available', 'A revision has no place of its own: it shares its portion''s');
select throws_ok($$ insert into public.quran_hifdh_logs (id,space_id,user_id,day,portion,units,unit,firmness,first_ayah)
  values (gen_random_uuid(),'00000000-0000-0000-0000-0000000a0021','00000000-0000-0000-0000-0000000a0011','2027-01-12','x',1,'ayat',3,'67:1') $$,
  '42501', null, 'Members cannot write entries directly');
select lives_ok($$ select public.set_quran_hifdh_place('00000000-0000-0000-0000-0000000a0021','00000000-0000-0000-0000-0000000a0031',null,null) $$,
  'They can clear it');
select is((select coalesce(first_ayah, 'none') from public.quran_hifdh_logs where id = '00000000-0000-0000-0000-0000000a0031'), 'none', 'and it is gone');

-- Someone else's portion.
select set_config('request.jwt.claims','{"sub":"00000000-0000-0000-0000-0000000a0012","role":"authenticated"}',true);
select throws_ok($$ select public.set_quran_hifdh_place('00000000-0000-0000-0000-0000000a0021','00000000-0000-0000-0000-0000000a0031','67:1','67:30') $$,
  '42501', 'portion_not_available', 'Nobody can place someone else''s portion');

-- Download my data carries both columns.
select set_config('request.jwt.claims','{"sub":"00000000-0000-0000-0000-0000000a0011","role":"authenticated"}',true);
select public.set_quran_hifdh_place('00000000-0000-0000-0000-0000000a0021','00000000-0000-0000-0000-0000000a0031','67:1','67:30');
select is((select e->>'first_ayah' || ' ' || (e->>'last_ayah') from jsonb_array_elements(public.export_my_data()->'quran_hifdh_logs') e
  where e->>'id' = '00000000-0000-0000-0000-0000000a0031'), '67:1 67:30', 'Download my data carries the place');

-- Nothing members see today moves.
select is((public.my_quran_progress('00000000-0000-0000-0000-0000000a0021')->>'memorised')::int, 30, 'Placing a portion leaves today''s total as it was');

select * from finish();
rollback;
