-- OWN-IDS: the same goal, message or voice note sent again is one, not two. Made-up people; rolls back.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;
select plan(23);
create function pg_temp.u(p text) returns uuid language sql immutable as $$ select ('aa550000-0000-4000-8000-' || lpad(p, 12, '0'))::uuid $$;
create function pg_temp.act_as(p text) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', pg_temp.u(p), 'role', 'authenticated')::text, true) $$;
create function pg_temp.goal(p_new text, p_title text, p_actions text[], p_month date default '2027-01-01') returns uuid language sql as $$
  select public.save_goal(jsonb_strip_nulls(jsonb_build_object('id', '', 'new_id', pg_temp.u(p_new), 'space_id', pg_temp.u('a0'), 'month', p_month, 'pillar', 'health',
    'title', p_title, 'why', '', 'target_value', 20, 'target_unit', 'walks',
    'actions', (select jsonb_agg(jsonb_build_object('id', '', 'title', a, 'schedule', 'daily', 'anchor', 'any_time', 'must', false)) from unnest(p_actions) a)))) $$;
create function pg_temp.has(p text) returns text language sql as $$
  select coalesce(string_agg(g.title || ': ' || (select string_agg(t.title, ', ' order by t.title) from public.tasks t where t.goal_id = g.id), ' + '
           order by g.title, (select string_agg(t.title, ', ' order by t.title) from public.tasks t where t.goal_id = g.id)), '-')   -- two goals can share a title
    from public.goals g where g.owner_id = pg_temp.u(p) $$;

select set_config('wmt.test_now', '2027-01-10 12:00+01', true);
insert into auth.users (id, email) select pg_temp.u(k), 'own' || k || '@example.test' from unnest(array['1', 'c1', 'c2']) k;
insert into public.spaces (id, slug, name) values (pg_temp.u('a0'), 'own-ids', 'Own ids');
insert into public.space_settings (space_id) values (pg_temp.u('a0')) on conflict do nothing;
insert into public.memberships (space_id, user_id, role)
select pg_temp.u('a0'), pg_temp.u(k), (case k when '1' then 'owner' else 'member' end)::public.space_role from unnest(array['1', 'c1', 'c2']) k;
insert into public.buddy_families (id, space_id, name) values (pg_temp.u('f0'), pg_temp.u('a0'), 'Own ids family');
insert into public.buddy_family_members (family_id, user_id, space_id, joined_on) select pg_temp.u('f0'), pg_temp.u(k), pg_temp.u('a0'), '2027-01-01' from unnest(array['c1', 'c2']) k;
insert into public.files (id, space_id, owner_id, kind, r2_key, mime, size_bytes, duration_seconds) values (pg_temp.u('e1'), pg_temp.u('a0'), pg_temp.u('c1'), 'post_voice_note', 'own-ids/e1', 'audio/webm', 1000, 20);

select pg_temp.act_as('c1');
select is(pg_temp.goal('91', 'Walk', array['Walk']), pg_temp.u('91'), 'a new goal takes the app''s own id');
select is(pg_temp.goal('91', 'Walk', array['Walk']), pg_temp.u('91'), 'sent again, it is the same one');
select is(pg_temp.has('c1'), 'Walk: Walk', 'with its action once');
select pg_temp.goal('91', 'Walk daily', array['Walk far', 'Stretch']);
select is(pg_temp.has('c1'), 'Walk daily: Stretch, Walk far', 'a word changed between the two taps is what is kept, and still one goal');
select is((select min(effective_from) from public.tasks where owner_id = pg_temp.u('c1')), date '2027-01-11', 'and it starts tomorrow, as any new goal');
select pg_temp.goal('92', 'Walk daily', array['Walk far']);
select is((select count(*)::int from public.goals where owner_id = pg_temp.u('c1')), 2, 'the same words with another id is another goal: they asked for it');
select set_config('wmt.test_now', '2027-01-11 08:00+01', true);
select is(pg_temp.goal('91', 'walk daily ', array['Rest']), pg_temp.u('91'), 'the next day its actions have started');
select is(pg_temp.has('c1'), 'Walk daily: Stretch, Walk far + Walk daily: Walk far', 'so nothing changes: no way round the month-end window');
select isnt(pg_temp.goal('91', 'Rest', array['Rest']), pg_temp.u('91'), 'but another goal typed over it is a new goal');
select is(pg_temp.has('c1'), 'Rest: Rest + Walk daily: Stretch, Walk far + Walk daily: Walk far', 'and is kept');
update public.goals set dropped_from = '2027-01-12' where id = pg_temp.u('92');
select is(pg_temp.goal('92', 'Walk daily', array['Walk far']), pg_temp.u('92'), 'one they have dropped doesn''t come back');
select ok((select dropped_from is not null from public.goals where id = pg_temp.u('92')), 'it stays dropped');
select pg_temp.act_as('c2');
select throws_ok($$ select pg_temp.goal('91', 'Mine now', array['Take']) $$, '23505', null, 'someone else''s id is refused');
select lives_ok($$ select public.save_goal(jsonb_build_object('id', '', 'space_id', pg_temp.u('a0'), 'month', '2027-01-01', 'pillar', 'faith', 'title', 'Read', 'target_value', 5, 'target_unit', 'pages',
  'actions', jsonb_build_array(jsonb_build_object('title', 'Read', 'schedule', 'daily')))) $$, 'an older app, which sends no id, still saves');

select pg_temp.act_as('c1');
select is(public.post_family_message(pg_temp.u('a0'), 'Salaam', pg_temp.u('71')), pg_temp.u('71'), 'a message takes the app''s own id');
select is(public.post_family_message(pg_temp.u('a0'), 'Salaam', pg_temp.u('71')), pg_temp.u('71'), 'sent again, it is the same one');
select public.post_family_message(pg_temp.u('a0'), 'Salaam', pg_temp.u('72')), public.post_family_message(pg_temp.u('a0'), 'Salaam');
select is((select count(*)::int from public.family_posts where author_id = pg_temp.u('c1')), 3, 'the same words another time, or from an older app, are sent');
insert into public.family_posts (space_id, family_id, author_id, kind, body) select pg_temp.u('a0'), pg_temp.u('f0'), pg_temp.u('c1'), 'text', 'n' || n from generate_series(4, 60) n;
select throws_ok($$ select public.post_family_message(pg_temp.u('a0'), 'One more', pg_temp.u('73')) $$, 'P0001', 'too_many', 'the hourly limit still holds');
select lives_ok($$ select public.post_family_message(pg_temp.u('a0'), 'Salaam', pg_temp.u('71')) $$, 'but never for one that already went');
delete from public.family_posts where body like 'n%';
select is(public.post_family_voice(pg_temp.u('a0'), pg_temp.u('e1')), public.post_family_voice(pg_temp.u('a0'), pg_temp.u('e1')), 'the same recording sent again is one voice note');
select is((select count(*)::int from public.family_posts where voice_file_id = pg_temp.u('e1')), 1, 'only one');
select pg_temp.act_as('c2');
select throws_ok($$ select public.post_family_message(pg_temp.u('a0'), 'Taken', pg_temp.u('71')) $$, '23505', null, 'someone else''s message id is refused');
select ok(not has_function_privilege('anon', 'public.post_family_message(uuid,text,uuid)', 'execute'), 'nobody signed out can post');
select * from finish();
rollback;
