-- AUD-02 (re-audit, 17 Dec): a voice note that was never uploaded can't clear a missed day.
-- The re-audit's proof: a member wrote a files row (size_bytes=1, duration_seconds=300, no upload) and
-- handed it in through submit_miss_item, which cleared her overdue note. Synthetic members; rolls back.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;

select plan(11);

insert into auth.users (id, email) values
  ('a0200000-0000-4000-8000-0000000000e1', 'aud02-u1@example.test'),
  ('a0200000-0000-4000-8000-0000000000e2', 'aud02-u2@example.test');
insert into public.spaces (id, slug, name) values ('a0200000-0000-4000-8000-0000000000a1', 'aud02', 'AUD-02');
insert into public.space_settings (space_id, miss_buddy_note, miss_pledge_kobo) values ('a0200000-0000-4000-8000-0000000000a1', false, null);
insert into public.memberships (space_id, user_id, role, created_at) values
  ('a0200000-0000-4000-8000-0000000000a1', 'a0200000-0000-4000-8000-0000000000e1', 'member', '2027-03-10 06:00+00'),
  ('a0200000-0000-4000-8000-0000000000a1', 'a0200000-0000-4000-8000-0000000000e2', 'member', '2027-03-10 06:00+00');
insert into public.goals (id, space_id, owner_id, month, pillar, title, target_value, target_unit) values
  ('a0200000-0000-4000-8000-0000000000b1', 'a0200000-0000-4000-8000-0000000000a1', 'a0200000-0000-4000-8000-0000000000e1', '2027-03-01', 'faith', 'Salah', 150, 'prayers');
insert into public.tasks (id, space_id, owner_id, goal_id, title, effective_from) values
  ('a0200000-0000-4000-8000-0000000000c1', 'a0200000-0000-4000-8000-0000000000a1', 'a0200000-0000-4000-8000-0000000000e1', 'a0200000-0000-4000-8000-0000000000b1', 'Fajr', '2027-03-10');

create function pg_temp.act_as(p_user text) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
end $$;
create function pg_temp.note() returns uuid language sql security definer as $$
  select id from public.miss_items where member_id = 'a0200000-0000-4000-8000-0000000000e1' and day = '2027-03-10' and kind = 'reflection_note' $$;
create function pg_temp.status() returns text language sql security definer as $$
  select status::text from public.miss_items where id = pg_temp.note() $$;
-- As the files Worker does it (service role): the row first, then the bytes, then "stored".
create function pg_temp.worker_row(p_owner text, p_size integer, p_seconds smallint) returns uuid language plpgsql as $$
declare r jsonb;
begin
  -- As the Worker calls it: the service key's claims name no member.
  perform set_config('request.jwt.claims', '{"role":"service_role"}', true);
  execute 'set local role service_role';
  r := public.create_uploaded_file(gen_random_uuid(), p_owner::uuid, 'a0200000-0000-4000-8000-0000000000a1',
                                   'reflection_note', 'audio/webm', p_size, p_seconds);
  execute 'reset role';
  return (r ->> 'id')::uuid;
end $$;
create function pg_temp.as_worker(p_sql text) returns void language plpgsql as $$
begin
  -- As the Worker calls it: the service key's claims name no member.
  perform set_config('request.jwt.claims', '{"role":"service_role"}', true);
  execute 'set local role service_role';
  execute p_sql;
  execute 'reset role';
end $$;

-- She misses the 10th: a 5-minute reflection note is owed.
select set_config('wmt.test_now', '2027-03-10 22:05+00', true);
select private.close_member_day('a0200000-0000-4000-8000-0000000000a1', 'a0200000-0000-4000-8000-0000000000e1', '2027-03-10');
select set_config('wmt.test_now', '2027-03-11 07:00+00', true);
select is(pg_temp.status(), 'open', 'AUD-02: her reflection note for the 10th is owed');

-- The re-audit's attack: a row with no upload, written straight through the API.
select pg_temp.act_as('a0200000-0000-4000-8000-0000000000e1');
select throws_ok($$ insert into public.files (space_id, kind, mime, size_bytes, duration_seconds)
                   values ('a0200000-0000-4000-8000-0000000000a1', 'reflection_note', 'audio/webm', 1, 300) $$,
  '42501', null, 'AUD-02: she can''t write a files row (size_bytes=1, duration_seconds=300) herself');
select throws_ok($$ select public.create_uploaded_file(gen_random_uuid(), 'a0200000-0000-4000-8000-0000000000e1',
                     'a0200000-0000-4000-8000-0000000000a1', 'reflection_note', 'audio/webm', 1, 300::smallint) $$,
  '42501', null, 'AUD-02: nor call the Worker''s function');
select throws_ok($$ select public.file_stored(gen_random_uuid()) $$, '42501', null, 'AUD-02: nor mark a file as stored');
reset role;
select is(pg_temp.status(), 'open', 'AUD-02: so the note is still owed');

-- The Worker's own path: a row whose bytes haven't been stored yet doesn't count.
create temp table up as select pg_temp.worker_row('a0200000-0000-4000-8000-0000000000e1', 912000, 300::smallint) as id;
grant select on up to authenticated;
select pg_temp.act_as('a0200000-0000-4000-8000-0000000000e1');
select throws_ok($$ select public.submit_miss_item(pg_temp.note(), (select id from up)) $$, 'P0001', 'wrong_file',
  'AUD-02: a file whose bytes never reached storage can''t be handed in');
reset role;
select pg_temp.as_worker(format('select public.file_stored(%L)', (select id from up)));
select pg_temp.act_as('a0200000-0000-4000-8000-0000000000e1');
select lives_ok($$ select public.submit_miss_item(pg_temp.note(), (select id from up)) $$,
  'AUD-02: once stored, her real recording is handed in');
reset role;
select is(pg_temp.status(), 'submitted', 'AUD-02: and the note is submitted');

-- A row whose bytes failed to store is removed; a stored one can't be removed that way.
create temp table failed as select pg_temp.worker_row('a0200000-0000-4000-8000-0000000000e1', 912000, 300::smallint) as id;
select pg_temp.as_worker(format('select public.discard_uploaded_file(%L)', (select id from failed)));
select is((select count(*)::int from public.files where id = (select id from failed)), 0,
  'AUD-02: an upload whose bytes didn''t store leaves no row');
select pg_temp.as_worker(format('select public.discard_uploaded_file(%L)', (select id from up)));
select is((select count(*)::int from public.files where id = (select id from up)), 1,
  'AUD-02: a stored file isn''t removed by that');

-- Another member's stored recording isn't hers to hand in.
create temp table theirs as select pg_temp.worker_row('a0200000-0000-4000-8000-0000000000e2', 912000, 300::smallint) as id;
select pg_temp.as_worker(format('select public.file_stored(%L)', (select id from theirs)));
grant select on theirs to authenticated;
update public.miss_items set status = 'open', file_id = null, submitted_at = null, submitted_via = null where id = pg_temp.note();
select pg_temp.act_as('a0200000-0000-4000-8000-0000000000e1');
select throws_ok($$ select public.submit_miss_item(pg_temp.note(), (select id from theirs)) $$, 'P0001', 'wrong_file',
  'AUD-02: nor can she hand in someone else''s recording');
reset role;

select * from finish();
rollback;
