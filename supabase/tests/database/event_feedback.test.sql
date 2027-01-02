-- EVENT-RECORDING: the recording's link comes back only from sending feedback; the page says only that there is one; counts for
-- admins, answers for the owner. Made-up people only; rolls back. Every date counts from now, so it passes on any day.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;
select no_plan();
-- The restore test runs this on a copy of a live group too: only this test's feedback counts. Rolls back.
delete from public.event_feedback;

create function pg_temp.u(n int) returns uuid language sql as $$ select ('ef000000-0000-4000-8000-0000000000e' || n)::uuid $$;
insert into auth.users (id, email, email_confirmed_at) select pg_temp.u(n), 'ef-' || n || '@example.test', now() from generate_series(1, 4) n;
insert into public.spaces (slug, name) select 'wmt', 'We Move Tomorrow' where not exists (select 1 from public.spaces where slug = 'wmt');
insert into public.spaces (id, slug, name) values ('ef000000-0000-4000-8000-0000000000a2', 'ef-other', 'Other, disposable');
-- A copy of a real database already has its owner, and a group has one: the test's owner stands in until the rollback.
update public.memberships m set role = 'admin' from public.spaces s where s.id = m.space_id and s.slug = 'wmt' and m.role = 'owner';
insert into public.memberships (space_id, user_id, role)
select s.id, pg_temp.u(n), r::public.space_role from public.spaces s, (values (1, 'owner'), (2, 'admin'), (3, 'member')) v(n, r) where s.slug = 'wmt';
insert into public.memberships (space_id, user_id, role) values ('ef000000-0000-4000-8000-0000000000a2', pg_temp.u(4), 'owner');
insert into public.events (key, space_id, title, starts_at, ends_at, status, published, recording_url)
select k, s.id, k, now() - interval '1 day', now() - interval '23 hours', st, pub, url from public.spaces s,
  (values ('ef-night', 'past', true, 'https://youtu.be/AAAAAAAAAAA'), ('ef-none', 'past', true, null), ('ef-hidden', 'past', false, 'https://youtu.be/BBBBBBBBBBB')) v(k, st, pub, url)
 where s.slug = 'wmt';
insert into public.events (key, space_id, title, starts_at, ends_at, status, published, recording_url)
select 'ef-soon', id, 'Soon', now() + interval '1 day', now() + interval '25 hours', 'open', true, 'https://youtu.be/CCCCCCCCCCC' from public.spaces where slug = 'wmt';

create function pg_temp.act_as(n int) returns void language plpgsql as $$ begin
  perform set_config('request.jwt.claims', json_build_object('sub', pg_temp.u(n), 'role', 'authenticated', 'aal', 'aal2')::text, true); execute 'set local role authenticated'; end $$;
create function pg_temp.send(p_email text, p_event text default 'ef-night', p_there boolean default true, p_rating int default 4, p_wmt text default 'want',
  p_name text default 'Sample', p_takeaway text default null, p_better text default null) returns text language plpgsql as $$
declare r jsonb;
begin
  execute 'set local role service_role';
  r := public.submit_event_feedback(p_event, p_name, p_email, p_there, p_rating, p_takeaway, p_better, p_wmt);
  execute 'reset role';
  return r::text;
exception when others then
  execute 'reset role';
  return sqlerrm;
end $$;

-- What may be pasted in -----------------------------------------------------------------------------------------------------
select lives_ok(format('update public.events set recording_url = %L where key = %L', x, 'ef-none'), 'a YouTube link: ' || x) from unnest(array[
  'https://www.youtube.com/watch?v=AAAAAAAAAAA', 'https://youtube.com/watch?v=AAAAAAAAAAA&t=30s', 'https://m.youtube.com/watch?app=desktop&v=AAAAAAAAAAA',
  'https://youtu.be/AAAAAAAAAAA?si=abc_DEF-1', 'https://www.youtube.com/live/AAAAAAAAAAA?feature=shared']) x;
select throws_ok(format('update public.events set recording_url = %L where key = %L', x, 'ef-none'), '23514', null, 'not a YouTube link: ' || x) from unnest(array[
  '', 'http://youtu.be/AAAAAAAAAAA', 'https://youtube.com.example.test/watch?v=AAAAAAAAAAA', 'https://example.test/https://youtu.be/AAAAAAAAAAA', 'https://youtu.be/short',
  'https://www.youtube.com/@somebody', 'https://www.youtube.com/watch?list=x', 'https://user@youtu.be/AAAAAAAAAAA', 'https://youtu.be/AAAAAAAAAAA"onload="x', E'https://youtu.be/AAAAAAAAAAA\nx', 'javascript:alert(1)']) x;
update public.events set recording_url = null where key = 'ef-none';

-- The link never shows to visitors ------------------------------------------------------------------------------------------
set local role anon;
select is(public.event_page('ef-night') -> 'has_recording', 'true'::jsonb, 'the page says there is a recording');
select is(public.event_page('ef-none') -> 'has_recording', 'false'::jsonb, 'or that there isn''t');
select is(public.event_page('ef-hidden'), null, 'a hidden event''s page still isn''t there');
select ok((public.event_page('ef-night')::text || public.event_page('ef-soon')::text || public.public_events(10)::text || coalesce(public.next_event()::text, '')) !~* 'youtu|recording_url', 'the link is in none of the public answers');
select ok(public.public_events(10)::text !~ 'has_recording', 'and the lists are as they were');
select throws_ok($$ select * from public.event_feedback $$, '42501', null, 'visitors can''t read feedback');
select throws_ok($$ insert into public.event_feedback (event_key, first_name, email, was_there, rating, wmt) values ('ef-night', 'x', 'x@example.test', true, 4, 'in') $$, '42501', null, 'or write it');
select throws_ok($$ select public.submit_event_feedback('ef-night', 'x', 'x@example.test', true, 4, null, null, 'in') $$, '42501', null, 'or send it past the Worker');
select throws_ok($$ select public.admin_event_feedback('ef-night') $$, '42501', null, 'or see the admin''s view');
reset role;
select pg_temp.act_as(3);
select throws_ok($$ select * from public.event_feedback $$, '42501', null, 'members can''t read the table');
select throws_ok($$ select public.submit_event_feedback('ef-night', 'x', 'x@example.test', true, 4, null, null, 'in') $$, '42501', null, 'or send it past the Worker');
select throws_ok($$ select public.admin_event_feedback('ef-night') $$, '42501', 'not_allowed', 'or see the admin''s view');
reset role;
select ok((select relrowsecurity from pg_class where oid = 'public.event_feedback'::regclass), 'row level security is on');

-- Sending it ----------------------------------------------------------------------------------------------------------------
create temporary table answer as select pg_temp.send('  New@Example.test ', p_name => '  Sam   Ple ', p_takeaway => E'  Start small.\n', p_better => '   ') as v;
select is((select v from answer), '{"recording_url": "https://youtu.be/AAAAAAAAAAA"}', 'the link comes back, and nothing else');
select is((select row(first_name, email, was_there, rating, takeaway, better, wmt)::text from public.event_feedback), '("Sam Ple",new@example.test,t,4,"Start small.",,want)', 'kept tidy; an empty answer is no answer');
select is(pg_temp.send('NEW@example.test', p_there => false, p_rating => null, p_wmt => 'in', p_name => 'Second'), (select v from answer), 'the same email again gets the very same answer');
select is((select string_agg(row(first_name, was_there, rating, takeaway, wmt)::text, ' ') from public.event_feedback), '(Second,f,,,in)', 'and is one row, brought up to date');
select is(pg_temp.send('ef-3@example.test'), (select v from answer), 'a member''s email gets the very same answer too');
select is(pg_temp.send('other@example.test', p_event => 'ef-soon', p_wmt => 'not_now'), '{"recording_url": "https://youtu.be/CCCCCCCCCCC"}', 'each event has its own');
select is(pg_temp.send('a@example.test', p_event => 'ef-none'), 'no_recording', 'no recording yet');
select is(pg_temp.send('a@example.test', p_event => 'ef-hidden'), 'event_not_found', 'a hidden event isn''t there');
select is(pg_temp.send('a@example.test', p_event => 'ef-nothing'), 'event_not_found', 'nor is one that doesn''t exist');
select is(pg_temp.send('a@example.test', p_event => null), 'event_not_found', 'nor none at all');
select is(pg_temp.send(e, p_there => t, p_rating => r, p_wmt => w, p_name => n, p_takeaway => a, p_better => b), 'invalid_feedback', 'refused: ' || why)
  from (values ('a@example.test', true, 4, 'in', '', null, null, 'no name'), ('a@example.test', true, 4, 'in', repeat('x', 81), null, null, 'a name over 80'),
    ('nope', true, 4, 'in', 'S', null, null, 'not an email'), (null, true, 4, 'in', 'S', null, null, 'no email'), (repeat('a', 250) || '@example.test', true, 4, 'in', 'S', null, null, 'an email too long'),
    ('a@example.test', null, 4, 'in', 'S', null, null, 'no word on whether they were there'), ('a@example.test', true, null, 'in', 'S', null, null, 'there, and no rating'),
    ('a@example.test', true, 0, 'in', 'S', null, null, 'a rating of 0'), ('a@example.test', true, 5, 'in', 'S', null, null, 'a rating of 5'), ('a@example.test', false, 3, 'in', 'S', null, null, 'not there, and a rating'),
    ('a@example.test', true, 4, 'maybe', 'S', null, null, 'another word about WMT'), ('a@example.test', true, 4, null, 'S', null, null, 'nothing about WMT'),
    ('a@example.test', true, 4, 'in', 'S', repeat('x', 2001), null, 'a takeaway over 2,000'), ('a@example.test', true, 4, 'in', 'S', null, repeat('x', 2001), 'a "better" over 2,000')) v(e, t, r, w, n, a, b, why);
select is(pg_temp.send('long@example.test', p_rating => 2, p_takeaway => repeat('ض', 2000), p_better => repeat('x', 2000)), (select v from answer), '2,000 letters each is fine, in any script');
select is((select count(*)::int from public.event_feedback where email = 'a@example.test'), 0, 'nothing refused was kept');

-- Admin > Events ------------------------------------------------------------------------------------------------------------
select pg_temp.act_as(2);
create temporary table seen as select public.admin_event_feedback('ef-night') as v;
select is((select v - 'feedback' from seen), '{"event": "ef-night", "count": 3, "not_there": 1, "ratings": {"1": 0, "2": 1, "3": 0, "4": 1}, "wmt": {"in": 1, "want": 2, "not_now": 0}}'::jsonb, 'an admin sees the counts');
select is((select v -> 'feedback' from seen), '[]'::jsonb, 'and not who, or what they wrote');
select is(public.admin_event_feedback('ef-none') ->> 'count', '0', 'none yet: zero');
select is((select e ->> 'recording_url' from jsonb_array_elements(public.admin_events()) e where e ->> 'key' = 'ef-night'), 'https://youtu.be/AAAAAAAAAAA', 'the list has the link to edit');
create function pg_temp.fields(p jsonb) returns jsonb language sql as $$ select jsonb_build_object('title', 'Night', 'starts_at', now() - interval '1 day', 'ends_at', now() - interval '23 hours') || p $$;
select is(public.admin_save_event('ef-night', pg_temp.fields('{}')) ->> 'recording_url', 'https://youtu.be/AAAAAAAAAAA', 'an app from before this update saves the event and leaves the link');
select is(public.admin_save_event('ef-night', pg_temp.fields('{"recording_url": " https://youtu.be/DDDDDDDDDDD "}')) ->> 'recording_url', 'https://youtu.be/DDDDDDDDDDD', 'a new link is saved');
select throws_ok($$ select public.admin_save_event('ef-night', pg_temp.fields('{"recording_url": "https://example.test/x"}')) $$, '22023', 'invalid_event', 'another site''s isn''t');
select is(public.admin_save_event('ef-night', pg_temp.fields('{"recording_url": ""}')) -> 'recording_url', 'null'::jsonb, 'emptied: taken away');
select is(public.admin_save_event('ef-new-one', pg_temp.fields('{"recording_url": "https://youtu.be/EEEEEEEEEEE"}')) ->> 'recording_url', 'https://youtu.be/EEEEEEEEEEE', 'and a new event can have one');
reset role;
select pg_temp.act_as(1);
select is((select jsonb_agg(f ->> 'email' order by f ->> 'email') from jsonb_array_elements(public.admin_event_feedback('ef-night') -> 'feedback') f), '["ef-3@example.test", "long@example.test", "new@example.test"]'::jsonb, 'the owner sees each one');
select is((select array_agg(k order by k) from jsonb_object_keys(public.admin_event_feedback('ef-night') -> 'feedback' -> 0) k), array['better', 'created_at', 'email', 'first_name', 'rating', 'takeaway', 'updated_at', 'was_there', 'wmt'], 'with their answers');
reset role;
select set_config('request.jwt.claims', json_build_object('sub', pg_temp.u(1), 'role', 'authenticated', 'aal', 'aal1')::text, true);
set local role authenticated;
select throws_ok($$ select public.admin_event_feedback('ef-night') $$, '42501', 'not_allowed', 'not without the second sign-in step');
reset role;
select pg_temp.act_as(4);
select throws_ok($$ select public.admin_event_feedback('ef-night') $$, '42501', 'not_allowed', 'nor another group''s owner');
reset role;

-- Deleting an account, or the event -------------------------------------------------------------------------------------------
update public.profiles set deletion_requested_at = now() where id = pg_temp.u(3);
select is(private.delete_account(pg_temp.u(3)), true, 'a member deletes their account');
select is((select string_agg(email, ' ' order by email) from public.event_feedback where event_key = 'ef-night'), 'long@example.test new@example.test', 'their feedback goes with it, and nobody else''s');
delete from public.events where key = 'ef-night';
select is((select count(*)::int from public.event_feedback), 1, 'an event''s feedback goes with the event');
select * from finish();
rollback;
