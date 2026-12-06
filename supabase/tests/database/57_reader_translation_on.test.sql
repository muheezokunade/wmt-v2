-- Reviewer (6 Dec): verse mode shows the translation by default, for new and existing members.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;
select plan(2);

insert into auth.users (id, email) values ('a5700000-0000-4000-8000-0000000000a1', 'reader-new@example.test');
insert into public.memberships (space_id, user_id)
  select id, 'a5700000-0000-4000-8000-0000000000a1' from public.spaces where slug = 'wmt';
insert into public.quran_profiles (space_id, user_id)
  select id, 'a5700000-0000-4000-8000-0000000000a1' from public.spaces where slug = 'wmt';
select is((select (reader_preferences ->> 'show_translation')::boolean from public.quran_profiles
            where user_id = 'a5700000-0000-4000-8000-0000000000a1'), true, 'a new member reads with the translation on');
select is((select count(*)::int from public.quran_profiles where (reader_preferences ->> 'show_translation')::boolean is not true), 0,
  'no existing member is left with it off by the old default');

select * from finish();
rollback;
