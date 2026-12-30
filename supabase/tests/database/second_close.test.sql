-- SECOND-CLOSE (#1064): closing the same day again never empties what was saved, and never shows more people words the
-- member wasn't looking at. Made-up members; own rows only.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;
select plan(26);

select set_config('wmt.test_now', '2027-03-10 19:00+00', true);
insert into auth.users (id, email) values
  ('c1064000-0000-4000-8000-0000000000e1', 'c1064-w@example.test'), ('c1064000-0000-4000-8000-0000000000e2', 'c1064-f@example.test');
insert into public.spaces (id, slug, name) values ('c1064000-0000-4000-8000-0000000000a1', 'c1064', 'Second close');
insert into public.memberships (space_id, user_id) values
  ('c1064000-0000-4000-8000-0000000000a1', 'c1064000-0000-4000-8000-0000000000e1'),
  ('c1064000-0000-4000-8000-0000000000a1', 'c1064000-0000-4000-8000-0000000000e2');
insert into public.files (id, space_id, owner_id, kind, mime, size_bytes, duration_seconds)
select ('c1064000-0000-4000-8000-0000000000c' || n)::uuid, 'c1064000-0000-4000-8000-0000000000a1', 'c1064000-0000-4000-8000-0000000000e1',
       'journal_note', 'audio/webm', 1000, 20 from generate_series(1, 2) n;
select set_config('request.jwt.claims', '{"sub":"c1064000-0000-4000-8000-0000000000e1","role":"authenticated"}', true);

-- A save on 10 March from the app: version n of the entry, and whatever else it says.
create function pg_temp.save(n int, extra jsonb) returns void language sql as $$
  select public.save_journal_entry(p => jsonb_build_object('space_id', 'c1064000-0000-4000-8000-0000000000a1', 'day', '2027-03-10',
    'client_id', 'c1064000-0000-4000-8000-00000000000' || n, 'mood', null, 'gratitude', '', 'reflection', '', 'voice_file_id', null,
    'prompt', 'Prompt ' || n, 'share_with', '[]'::jsonb) || extra)
$$;
create function pg_temp.row() returns text language sql as $$
  select concat_ws('|', coalesce(mood::text, '-'), coalesce(gratitude, '-'), coalesce(reflection, '-'), coalesce(right(voice_file_id::text, 2), '-'),
                   prompt, array_to_string(share_with, '+'), share_with_family) from public.journal_entries
   where user_id = 'c1064000-0000-4000-8000-0000000000e1' and day = '2027-03-10'
$$;
create function pg_temp.id(n int) returns text language sql as $$ select 'c1064000-0000-4000-8000-00000000000' || n $$;
-- The entry as first saved, by version 1.
create function pg_temp.fresh() returns void language sql as $$
  delete from public.journal_entries where user_id = 'c1064000-0000-4000-8000-0000000000e1';
  select pg_temp.save(1, '{"mood":4,"gratitude":"Rain","reflection":"Private words","voice_file_id":"c1064000-0000-4000-8000-0000000000c1","changed":["mood","gratitude","reflection","voice_file_id"]}');
$$;

select pg_temp.fresh();
select is(pg_temp.row(), '4|Rain|Private words|c1|Prompt 1||f', 'the first close saves everything');

-- The app from before this (no "changed").
select pg_temp.save(2, '{"mood":2}');
select is(pg_temp.row(), '2|Rain|Private words|c1|Prompt 1||f', 'an older app, one answer: the others stay, with their question');
select pg_temp.fresh();
select pg_temp.save(2, '{"gratitude":"Sleep"}');
select is(pg_temp.row(), '4|Sleep|Private words|c1|Prompt 1||f', 'an older app: a new gratitude goes in');
select pg_temp.save(3, '{"reflection":"Later","share_with":["family"]}');
select is(pg_temp.row(), '4|Sleep|Later|c1|Prompt 3||f', 'an older app: a new reflection brings its question, and the family isn''t added');
select pg_temp.save(3, '{}');
select is(pg_temp.row(), '4|Sleep|Later|c1|Prompt 3||f', 'an older app: the same id again, blank, empties nothing');

-- The new app, with the saved entry in front of the member.
select pg_temp.fresh();
select pg_temp.save(2, jsonb_build_object('gratitude', 'Rain, and sleep', 'mood', 4, 'reflection', 'Private words', 'changed', '["gratitude"]'::jsonb, 'seen', jsonb_build_array(pg_temp.id(1))));
select is(pg_temp.row(), '4|Rain, and sleep|Private words|c1|Prompt 1||f', 'seen: one answer changed');
select pg_temp.save(3, jsonb_build_object('mood', 4, 'reflection', 'Private words', 'changed', '["gratitude"]'::jsonb, 'seen', jsonb_build_array(pg_temp.id(2))));
select is(pg_temp.row(), '4|-|Private words|c1|Prompt 1||f', 'seen: a gratitude cleared on purpose is cleared');
select pg_temp.save(4, jsonb_build_object('mood', 4, 'changed', '["reflection"]'::jsonb, 'seen', jsonb_build_array(pg_temp.id(3))));
select is(pg_temp.row(), '4|-|-|c1|Prompt 1||f', 'seen: a reflection cleared on purpose is cleared; the voice note stays');
select pg_temp.save(5, jsonb_build_object('changed', '["mood","gratitude"]'::jsonb, 'gratitude', 'Bread', 'seen', jsonb_build_array(pg_temp.id(4))));
select is(pg_temp.row(), '-|Bread|-|c1|Prompt 1||f', 'seen: a mood taken off is taken off');
select pg_temp.fresh();
select pg_temp.save(2, jsonb_build_object('changed', '[]'::jsonb, 'seen', jsonb_build_array(pg_temp.id(1)), 'share_with', '["family","buddy"]'::jsonb));
select is(pg_temp.row(), '4|Rain|Private words|c1|Prompt 1|buddy+family|t', 'seen: they can share it with more people');
select pg_temp.save(3, jsonb_build_object('changed', '[]'::jsonb, 'seen', jsonb_build_array(pg_temp.id(2)), 'share_with', '["buddy"]'::jsonb));
select is(pg_temp.row(), '4|Rain|Private words|c1|Prompt 1|buddy|f', 'seen: and with fewer');

-- The new app with no connection: the form couldn't show what was saved.
select pg_temp.fresh();
select pg_temp.save(2, '{"mood":1,"changed":["mood"],"seen":[],"share_with":["family"]}');
select is(pg_temp.row(), '1|Rain|Private words|c1|Prompt 1||f', 'not seen: nothing is emptied, and private words aren''t shown to the family');
select pg_temp.save(3, '{"reflection":"Tonight","changed":["reflection"],"share_with":["family"]}');
select is(pg_temp.row(), '1|Rain|Tonight|c1|Prompt 3||f', 'not seen, and no "seen" at all: the same');
select pg_temp.save(4, '{"changed":["gratitude","mood","reflection"],"seen":[]}');
select is(pg_temp.row(), '1|Rain|Tonight|c1|Prompt 3||f', 'not seen: typed and rubbed out isn''t cleared on purpose');
select pg_temp.fresh();
select pg_temp.save(2, jsonb_build_object('changed', '[]'::jsonb, 'seen', jsonb_build_array(pg_temp.id(1)), 'share_with', '["family","mentor"]'::jsonb));
select pg_temp.save(3, '{"mood":1,"changed":["mood"],"seen":[],"share_with":["mentor","buddy"]}');
select is(pg_temp.row(), '1|Rain|Private words|c1|Prompt 1|mentor|f', 'not seen: only the people in both see it');

-- Two phones, one person. Both forms showed version 1; the first phone saves version 2, then the second one closes.
select pg_temp.fresh();
select pg_temp.save(2, jsonb_build_object('gratitude', 'From phone one', 'reflection', 'Very private', 'changed', '["gratitude","reflection"]'::jsonb, 'seen', jsonb_build_array(pg_temp.id(1))));
select pg_temp.save(3, jsonb_build_object('mood', 5, 'gratitude', 'Rain', 'reflection', 'Private words', 'changed', '["mood"]'::jsonb, 'seen', jsonb_build_array(pg_temp.id(1)), 'share_with', '["family"]'::jsonb));
select is(pg_temp.row(), '5|From phone one|Very private|c1|Prompt 2||f', 'two phones: older words in the second form don''t go over the first phone''s, and its sharing doesn''t open them');
select pg_temp.save(4, jsonb_build_object('mood', 5, 'changed', '["gratitude"]'::jsonb, 'seen', jsonb_build_array(pg_temp.id(1))));
select is(pg_temp.row(), '5|From phone one|Very private|c1|Prompt 2||f', 'two phones: clearing an older gratitude doesn''t clear a newer one');
select pg_temp.save(5, jsonb_build_object('gratitude', 'Newest', 'changed', '["gratitude"]'::jsonb, 'seen', jsonb_build_array(pg_temp.id(1))));
select is(pg_temp.row(), '5|Newest|Very private|c1|Prompt 2||f', 'two phones: what they typed last goes in');

-- The answer to a save was lost, and it's sent again, then changed.
select pg_temp.fresh();
select pg_temp.fresh();
select pg_temp.save(1, '{"mood":4,"gratitude":"","reflection":"Private words","changed":["mood","gratitude","reflection","voice_file_id"],"share_with":["family"]}');
select is(pg_temp.row(), '4|-|Private words|c1|Prompt 1|family|t', 'the same entry sent again, changed meanwhile: it''s their own, so it goes in as written');

-- Voice notes.
select pg_temp.fresh();
select pg_temp.save(2, jsonb_build_object('voice_file_id', 'c1064000-0000-4000-8000-0000000000c2', 'changed', '["voice_file_id"]'::jsonb, 'seen', jsonb_build_array(pg_temp.id(1))));
select is(pg_temp.row(), '4|Rain|Private words|c2|Prompt 2||f', 'a new note replaces the saved one');
select pg_temp.save(3, jsonb_build_object('voice_file_id', 'c1064000-0000-4000-8000-0000000000c1', 'changed', '["mood"]'::jsonb, 'mood', 3, 'seen', jsonb_build_array(pg_temp.id(1))));
select is(pg_temp.row(), '3|Rain|Private words|c2|Prompt 2||f', 'an older note the form was showing doesn''t come back over it');
select lives_ok($$ select pg_temp.save(4, '{"voice_file_id":"c1064000-0000-4000-8000-0000000000ff","mood":2,"changed":["mood"]}') $$,
  'a saved note that has gone since, sent back unchanged, refuses nothing');
select throws_ok($$ select pg_temp.save(5, '{"voice_file_id":"c1064000-0000-4000-8000-0000000000ff","changed":["voice_file_id"]}') $$,
  'P0001', 'wrong_file', 'a new note that isn''t theirs is still refused');

-- The rest of the function is as it was.
select is((select count(*)::int from pg_proc where proname = 'save_journal_entry'), 1, 'one function');
select ok(has_function_privilege('authenticated', 'public.save_journal_entry(jsonb)', 'execute')
  and not has_function_privilege('anon', 'public.save_journal_entry(jsonb)', 'execute'), 'signed-in members only');
select is((select count(*)::int from public.xp_ledger where user_id = 'c1064000-0000-4000-8000-0000000000e1' and key = 'close:2027-03-10'), 1,
  'and a day closed many times earns its XP once');

select * from finish();
rollback;
