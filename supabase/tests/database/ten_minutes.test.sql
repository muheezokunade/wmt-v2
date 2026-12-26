-- TEN-MINUTES (#830, 24 Dec): a voice note may be up to 10 minutes. Own rows only; rolls back.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;
select plan(7);

insert into auth.users (id, email) values ('7e000000-0000-4000-8000-000000000001', 'ten-1@example.test');
insert into public.spaces (id, slug, name) values ('7e000000-0000-4000-8000-0000000000a1', 'ten-a', 'Ten A');
insert into public.memberships (space_id, user_id, role, status)
values ('7e000000-0000-4000-8000-0000000000a1', '7e000000-0000-4000-8000-000000000001', 'member', 'active');

create function pg_temp.keep(p_seconds int) returns void language sql as $$
  select public.create_uploaded_file(gen_random_uuid(), '7e000000-0000-4000-8000-000000000001', '7e000000-0000-4000-8000-0000000000a1',
    'reflection_note', 'audio/webm', 1830000, p_seconds::smallint, 'space') $$;

set local role service_role;
select lives_ok($$ select pg_temp.keep(300) $$, 'five minutes, as before');
select lives_ok($$ select pg_temp.keep(600) $$, 'ten minutes');
select lives_ok($$ select public.create_uploaded_file(gen_random_uuid(), '7e000000-0000-4000-8000-000000000001', '7e000000-0000-4000-8000-0000000000a1',
    'reflection_note', 'audio/mp4', 9600000, 600::smallint, 'space') $$, 'an iPhone''s ten minutes at 128 kbit/s (9.6 MB, MP4)');
select throws_ok($$ select pg_temp.keep(601) $$, '23514', null, 'nothing longer');
select throws_ok($$ select pg_temp.keep(0) $$, '23514', null, 'and nothing empty');
reset role;
select is((select count(*)::int from public.files where owner_id = '7e000000-0000-4000-8000-000000000001' and duration_seconds = 600), 2, 'its length is kept, both times');
select ok((select convalidated from pg_constraint where conrelid = 'public.files'::regclass and conname = 'files_duration_seconds_check'), 'every row there was checked');
select * from finish();
rollback;
