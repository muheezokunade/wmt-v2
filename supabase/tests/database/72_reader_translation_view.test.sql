-- G-15c: the reading mode may be 'translation' (Translation only); anything else unknown is still refused.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;
select plan(2);

insert into auth.users (id, email) values ('00000000-0000-0000-0000-000000007901', 'reader-prose@example.test');
insert into public.spaces (id, slug, name) values ('00000000-0000-0000-0000-000000007903', 'reader-prose', 'Reader prose');
insert into public.space_settings (space_id, default_time_zone, use_member_time_zone) values ('00000000-0000-0000-0000-000000007903', 'UTC', false);
insert into public.memberships (space_id, user_id) values ('00000000-0000-0000-0000-000000007903', '00000000-0000-0000-0000-000000007901');
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-000000007901","role":"authenticated"}', true);
set local role authenticated;

select public.save_quran_reader_preferences('00000000-0000-0000-0000-000000007903', 'translation', 'qpc', 2, 3, true, null);
select is((select reader_preferences ->> 'mode' from public.quran_profiles), 'translation', 'Translation only is saved as the reading mode');
select throws_ok($$select public.save_quran_reader_preferences('00000000-0000-0000-0000-000000007903', 'scroll', 'qpc', 2, 3, true, null)$$,
  '22023', 'invalid_reader_preferences', 'an unknown mode is still refused');

select * from finish();
rollback;
