-- FOCUS-CHALLENGES (part 2 of Focus): Qur'an challenges alone, with a buddy and with a family. Made-up people in their
-- own group, from Thursday 7 January 2027, in UTC. Rolls back.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;
select plan(60);

create function pg_temp.u(p text) returns uuid language sql immutable as $$ select md5('focus-challenges:' || p)::uuid $$;
create function pg_temp.act_as(p text) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', pg_temp.u(p), 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
end $$;
create function pg_temp.at(p timestamptz) returns void language sql as $$ select set_config('wmt.test_now', p::text, true) is null $$;
-- The reference is for functions only, so the ayah numbers the test needs are copied first, as the test runner.
create temp table ayah_n as select surah, ayah, n, page from private.quran_ayahs;
grant select on ayah_n to authenticated;
create function pg_temp.n(p_surah int, p_ayah int) returns int language sql as $$ select n from ayah_n where surah = p_surah and ayah = p_ayah $$;
create function pg_temp.sa(p_n int) returns text language sql as $$ select surah || ':' || ayah from ayah_n where n = p_n $$;
create function pg_temp.challenge(p_slug text) returns uuid language sql as $$ select id from public.quran_challenges where slug = p_slug $$;
create function pg_temp.mine() returns jsonb language sql as $$ select public.my_quran_challenges(pg_temp.u('a0')) -> 'mine' -> 0 $$;
-- As the test runner: the others in a challenge can't select its row, only the functions can.
create function pg_temp.reading(p_owner text) returns uuid language sql security definer as $$
  select r.id from public.quran_readings r where r.started_by = pg_temp.u(p_owner) and r.kind = 'challenge'
   order by exists (select 1 from public.quran_reading_people p where p.reading_id = r.id and p.user_id = r.started_by and p.left_on is null) desc,
            r.created_at desc limit 1 $$;
create function pg_temp.span(p_reading uuid) returns text language sql security definer as $$
  select (select page from ayah_n where n = r.from_ayah) || '-' || (select page from ayah_n where n = r.to_ayah) || '|' || (r.from_ayah = (select min(n) from ayah_n where page = 100))
    from public.quran_readings r where r.id = p_reading $$;
grant execute on all functions in schema pg_temp to authenticated;

-- e1 Amina, e2 Bilal and e3 Yusuf (buddies), e4 Khadija, e7 Aisha and e8 Umar: the Falah family. e5 and e6 are in
-- no family, and e6 has no buddy.
insert into auth.users (id, email)
select pg_temp.u('e' || i), 'fc-' || i || '@example.test' from generate_series(1, 10) i;
update public.profiles set first_name = x.name
  from (values ('e1', 'Amina'), ('e2', 'Bilal'), ('e3', 'Yusuf'), ('e4', 'Khadija'), ('e5', 'Hamza'), ('e6', 'Zainab'), ('e7', 'Aisha'), ('e8', 'Umar'),
               ('e9', 'Maryam'), ('e10', 'Idris')) x(k, name)
 where id = pg_temp.u(x.k);
insert into public.spaces (id, slug, name) values (pg_temp.u('a0'), 'focus-challenges-test', 'Focus challenges test');
insert into public.space_settings (space_id, default_time_zone, use_member_time_zone) values (pg_temp.u('a0'), 'UTC', false)
  on conflict (space_id) do update set default_time_zone = 'UTC', use_member_time_zone = false;
insert into public.memberships (space_id, user_id, created_at)
select pg_temp.u('a0'), pg_temp.u('e' || i), '2027-01-01' from generate_series(1, 10) i;
insert into public.buddy_families (id, space_id, name) values (pg_temp.u('f1'), pg_temp.u('a0'), 'Falah');
insert into public.buddy_family_members (space_id, family_id, user_id, joined_on)
select pg_temp.u('a0'), pg_temp.u('f1'), pg_temp.u(k), '2027-01-01' from unnest(array['e1', 'e2', 'e3', 'e4', 'e7', 'e8']) k;
insert into public.buddy_pairs (space_id, family_id, member_a, member_b, kind, started_on)
select pg_temp.u('a0'), pg_temp.u('f1'), least(pg_temp.u('e2'), pg_temp.u('e3')), greatest(pg_temp.u('e2'), pg_temp.u('e3')), 'buddy', '2027-01-01';
-- e9 Maryam and e10 Idris: buddies in a family of their own.
insert into public.buddy_families (id, space_id, name) values (pg_temp.u('f2'), pg_temp.u('a0'), 'Nur');
insert into public.buddy_family_members (space_id, family_id, user_id, joined_on)
select pg_temp.u('a0'), pg_temp.u('f2'), pg_temp.u(k), '2027-01-01' from unnest(array['e9', 'e10']) k;
insert into public.buddy_pairs (space_id, family_id, member_a, member_b, kind, started_on)
select pg_temp.u('a0'), pg_temp.u('f2'), least(pg_temp.u('e9'), pg_temp.u('e10')), greatest(pg_temp.u('e9'), pg_temp.u('e10')), 'buddy', '2027-01-01';
insert into public.quran_profiles (space_id, user_id, reader_page) values (pg_temp.u('a0'), pg_temp.u('e5'), 100);

-- The days by the Mushaf's pages ------------------------------------------------------------------------------------
select is((select string_agg(pg_temp.sa(from_ayah) || '-' || pg_temp.sa(to_ayah), ' ' order by part)
             from private.challenge_parts(pg_temp.n(2, 1), pg_temp.n(2, 286), 7)),
  '2:1-2:57 2:58-2:101 2:102-2:145 2:146-2:186 2:187-2:224 2:225-2:256 2:257-2:286',
  'FC-1: Al-Baqarah in 7 days by the Mushaf''s pages, each day ending at the end of an ayah, as in the pictures');
select ok((select max(pages) - min(pages) <= 1 from private.challenge_parts(pg_temp.n(2, 1), pg_temp.n(2, 286), 7)),
  'FC-2: every day within a page of the others');
select is((select count(*)::int || '|' || min(from_ayah) || '|' || max(to_ayah) from private.challenge_parts(pg_temp.n(78, 1), pg_temp.n(114, 6), 30)),
  '30|' || pg_temp.n(78, 1) || '|' || pg_temp.n(114, 6), 'FC-3: Juz Amma in 30 days covers it all, with nothing left out');

-- Thursday 7 January, 8pm ---------------------------------------------------------------------------------------------
select pg_temp.at('2027-01-07T20:00:00Z');
select pg_temp.act_as('e1');
select is((select string_agg(x ->> 'slug', ',') from jsonb_array_elements(public.my_quran_challenges(pg_temp.u('a0')) -> 'choices') x),
  'al-baqarah,al-mulk-nightly,juz-amma,a-page-a-day', 'FC-4: the four challenges to choose from, as rows');
select is((select (x ->> 'pages') || '|' || coalesce(x ->> 'line', '') from jsonb_array_elements(public.my_quran_challenges(pg_temp.u('a0')) -> 'choices') x where x ->> 'slug' = 'al-baqarah'),
  '48|', 'FC-5: Al-Baqarah is 48 pages, and the app says its line from them');
select is((select (j ->> 'buddy') || '|' || coalesce(j ->> 'family', '') from (select public.my_quran_challenges(pg_temp.u('a0')) j) x), null,
  'FC-6: Amina has no buddy, so "With your buddy" isn''t offered');
select lives_ok($$ select public.start_quran_challenge(pg_temp.u('a0'), pg_temp.challenge('al-baqarah'), 'alone') $$, 'FC-7: Amina starts Al-Baqarah alone');
select is((select (j ->> 'starts_on') || '|' || (j ->> 'day_no') || '|' || pg_temp.sa((j -> 'today' ->> 'from')::int) || '-' || pg_temp.sa((j -> 'today' ->> 'to')::int)
             from (select pg_temp.mine() j) x), '2027-01-07|1|2:1-2:57', 'FC-8: alone, it starts today: Day 1 of 7, ayat 1 to 57');
select throws_ok($$ select public.start_quran_challenge(pg_temp.u('a0'), pg_temp.challenge('juz-amma'), 'alone') $$, 'P0001', 'challenge_running',
  'FC-9: one at a time');
select throws_ok($$ select public.start_quran_challenge(pg_temp.u('a0'), pg_temp.challenge('juz-amma'), 'buddy') $$, 'P0001', 'challenge_running',
  'FC-10: (still one at a time, before asking about a buddy)');

create temp table before as select public.my_quran_progress(pg_temp.u('a0')) as p;
grant select on before to authenticated;
select lives_ok($$ select public.mark_quran_challenge(pg_temp.u('a0'), pg_temp.reading('e1'), pg_temp.n(2, 20)) $$, 'FC-11: she reads to ayah 20');
select is((pg_temp.mine() -> 'today' ->> 'upto')::int, pg_temp.n(2, 20), 'FC-12: "Continue at ayah 21"');
select is((select other_pages || '|' || pages from public.quran_reading_days where user_id = pg_temp.u('e1') and day = '2027-01-07'),
  (select count(distinct page) from ayah_n where surah = 2 and ayah <= 20) || '|0', 'FC-13: its pages count apart from her khatm''s');
select lives_ok($$ select public.mark_quran_challenge(pg_temp.u('a0'), pg_temp.reading('e1'), pg_temp.n(2, 57)) $$, 'FC-14: she finishes today''s part');
select is((select other_pages from public.quran_reading_days where user_id = pg_temp.u('e1') and day = '2027-01-07'),
  (select count(distinct page)::int from ayah_n where surah = 2 and ayah <= 57), 'FC-15: each page counted once (the page she was on isn''t counted twice)');
select is(public.my_quran_progress(pg_temp.u('a0')), (select p from before), 'FC-16: a challenge doesn''t move her khatm place or her month''s pages (c434)');
select is((select (j -> 'timeline' -> 0 ->> 'state') || '|' || pg_temp.sa((j -> 'today' ->> 'from')::int) from (select pg_temp.mine() j) x), 'done|2:58',
  'FC-17: today is ticked in her days, and the next part waits');
select lives_ok($$ select public.mark_quran_challenge(pg_temp.u('a0'), pg_temp.reading('e1'), pg_temp.n(2, 10)) $$, 'FC-18: an older mark from another phone');
select is((pg_temp.mine() ->> 'upto')::int, pg_temp.n(2, 57), 'FC-19: never goes backwards');
select throws_ok($$ select public.mark_quran_challenge(pg_temp.u('a0'), pg_temp.reading('e1'), pg_temp.n(3, 1)) $$, '22023', 'invalid_ayah',
  'FC-20: only an ayah of that challenge');

select pg_temp.act_as('e5');
select throws_ok($$ select public.mark_quran_challenge(pg_temp.u('a0'), pg_temp.reading('e1'), pg_temp.n(2, 80)) $$, '42501', 'not_your_reading',
  'FC-21: someone else can''t mark it');
select is((select count(*)::int from public.quran_readings where started_by = pg_temp.u('e1')) + (select count(*)::int from public.quran_reading_people where user_id = pg_temp.u('e1')),
  0, 'FC-22: or see it');
select lives_ok($$ select public.start_quran_challenge(pg_temp.u('a0'), pg_temp.challenge('a-page-a-day'), 'alone') $$, 'FC-23: Hamza starts A page a day');
select is(pg_temp.span(pg_temp.reading('e5')), '100-129|true', 'FC-24: from the page he is at in the reader, one page a day for 30 days');
select pg_temp.act_as('e6');
select throws_ok($$ select public.start_quran_challenge(pg_temp.u('a0'), pg_temp.challenge('juz-amma'), 'buddy') $$, 'P0001', 'no_buddy', 'FC-25: no buddy, no buddy challenge');
select throws_ok($$ select public.start_quran_challenge(pg_temp.u('a0'), pg_temp.challenge('juz-amma'), 'family') $$, 'P0001', 'no_family', 'FC-26: no family, no family challenge');

-- An excused day waits for her, and only she sees it ------------------------------------------------------------------
reset role;
insert into public.excused_periods (user_id, starts_on, ends_on) values (pg_temp.u('e1'), '2027-01-08', '2027-01-09');
select pg_temp.at('2027-01-09T20:00:00Z');
select pg_temp.act_as('e1');
select is((select string_agg((t ->> 'day') || ':' || coalesce(t ->> 'n', '-') || ':' || (t ->> 'state'), ' ') || '|' || (j ->> 'day_no') || '|' || (j ->> 'ends_on')
             from (select pg_temp.mine() j) x, jsonb_array_elements(j -> 'timeline') t group by j),
  '2027-01-07:1:done 2027-01-08:-:waited 2027-01-09:2:today 2027-01-10:3:later|2|2027-01-14',
  'FC-27: Friday waited for her: it has no number, today is Day 2, and she finishes a day later');

-- With a buddy ----------------------------------------------------------------------------------------------------------
select pg_temp.act_as('e2');
select lives_ok($$ select public.start_quran_challenge(pg_temp.u('a0'), pg_temp.challenge('al-baqarah'), 'buddy') $$, 'FC-28: Bilal starts Al-Baqarah with Yusuf');
reset role;
select is((select title || '|' || topic || '|' || url from public.notifications where user_id = pg_temp.u('e3') and dedupe_key = 'quran-challenge:' || pg_temp.reading('e2')),
  'Bilal invited you to a Qur''an challenge|buddy|/grow/quran/challenges/' || pg_temp.reading('e2'), 'FC-29: Yusuf is invited, under "Your buddy and family"');
select pg_temp.act_as('e2');
select is((select string_agg(k, ',' order by k) || '|' || (pg_temp.mine() ->> 'can_salaam') from jsonb_object_keys(pg_temp.mine() -> 'people' -> 0) k), 'id,invited,name|false',
  'FC-29b: until Yusuf says yes, Bilal sees "Invited", and no Say salaam (nobody is reading with him yet)');
select pg_temp.act_as('e3');
select is((select (x ->> 'from_name') || '|' || (x ->> 'starts_on') from jsonb_array_elements(public.my_quran_challenges(pg_temp.u('a0')) -> 'invitations') x),
  'Bilal|2027-01-11', 'FC-30: he sees it, starting on the coming Monday');
select lives_ok($$ select public.answer_quran_challenge(pg_temp.u('a0'), pg_temp.reading('e2'), true) $$, 'FC-31: and says yes');

select pg_temp.at('2027-01-11T20:00:00Z');
select is((select string_agg(k, ',' order by k) from jsonb_object_keys(pg_temp.mine() -> 'people' -> 0) k), 'id,name',
  'FC-32: before Bilal has read, Yusuf sees only his name: nothing in the status''s place');
select pg_temp.act_as('e2');
select public.mark_quran_challenge(pg_temp.u('a0'), pg_temp.reading('e2'), pg_temp.n(2, 57)) is not null;
select pg_temp.act_as('e3');
select is((pg_temp.mine() -> 'people' -> 0 ->> 'finished_today')::boolean, true, 'FC-33: once he has, "Bilal finished today"');
select is(public.say_quran_salaam(pg_temp.u('a0'), pg_temp.reading('e2')), 'sent', 'FC-34: Yusuf says salaam');
select is(public.say_quran_salaam(pg_temp.u('a0'), pg_temp.reading('e2')), 'already', 'FC-35: once a day');
select pg_temp.act_as('e1');
select throws_ok($$ select public.say_quran_salaam(pg_temp.u('a0'), pg_temp.reading('e2')) $$, '42501', 'not_your_reading', 'FC-36: only those in it');
reset role;
select is((select count(*)::int from public.xp_ledger where user_id = pg_temp.u('e3')), 0, 'FC-37: a salaam earns nothing');
insert into public.excused_periods (user_id, starts_on, ends_on) values (pg_temp.u('e2'), '2027-01-12', '2027-01-13');
select pg_temp.at('2027-01-12T20:00:00Z');
select pg_temp.act_as('e3');
select is((select string_agg(k, ',' order by k) from jsonb_object_keys(pg_temp.mine() -> 'people' -> 0) k), 'id,name',
  'FC-38: on Bilal''s excused day Yusuf sees only his name, as on any day: nothing tells him');

-- With a family: who has finished, never who hasn't --------------------------------------------------------------------
select pg_temp.act_as('e4');
select lives_ok($$ select public.start_quran_challenge(pg_temp.u('a0'), pg_temp.challenge('juz-amma'), 'family') $$, 'FC-39: Khadija starts Juz Amma with Falah');
reset role;
select is((select string_agg(pr.first_name, ',' order by pr.first_name) from public.quran_reading_people p join public.profiles pr on pr.id = p.user_id
            where p.reading_id = pg_temp.reading('e4') and p.joined_on is null), 'Aisha,Amina,Bilal,Umar,Yusuf', 'FC-40: everyone in the family is invited');
select pg_temp.act_as('e1');
select public.answer_quran_challenge(pg_temp.u('a0'), pg_temp.reading('e4'), false) is not null;
select pg_temp.act_as('e7');
select public.answer_quran_challenge(pg_temp.u('a0'), pg_temp.reading('e4'), true) is not null;
select pg_temp.act_as('e8');
select public.answer_quran_challenge(pg_temp.u('a0'), pg_temp.reading('e4'), true) is not null;
select pg_temp.act_as('e2');
select throws_ok($$ select public.answer_quran_challenge(pg_temp.u('a0'), pg_temp.reading('e4'), true) $$, 'P0001', 'challenge_running',
  'FC-41: Bilal is still reading Al-Baqarah, so he finishes that first');
select pg_temp.act_as('e4');
select is(public.say_quran_salaam(pg_temp.u('a0'), pg_temp.reading('e4')), 'sent', 'FC-41b: Khadija says salaam to Falah');
reset role;
select is((select string_agg(pr.first_name, ',' order by pr.first_name) from public.notifications n join public.profiles pr on pr.id = n.user_id
            where n.dedupe_key like 'quran-salaam:' || pg_temp.reading('e4') || '%'), 'Aisha,Umar',
  'FC-41c: it goes only to those reading it with her, not to those who haven''t said yes or said no');
-- Bilal leaves the family: his open invitation to Falah's challenge closes.
update public.buddy_family_members set left_on = '2027-01-12' where user_id = pg_temp.u('e2') and family_id = pg_temp.u('f1');
select pg_temp.act_as('e2');
select is(jsonb_array_length(public.my_quran_challenges(pg_temp.u('a0')) -> 'invitations'), 0, 'FC-41d: once Bilal has left Falah, its invitation is gone');
select throws_ok($$ select public.answer_quran_challenge(pg_temp.u('a0'), pg_temp.reading('e4'), true) $$, '42501', 'not_invited', 'FC-41e: and can''t be said yes to');
select pg_temp.at('2027-01-18T20:00:00Z');
select pg_temp.act_as('e7');
select public.mark_quran_challenge(pg_temp.u('a0'), pg_temp.reading('e4'), (pg_temp.mine() -> 'today' ->> 'to')::int) is not null;
select pg_temp.act_as('e4');
select is((select string_agg(x ->> 'name', ',') from jsonb_array_elements(pg_temp.mine() -> 'people') x), 'Aisha',
  'FC-42: Khadija sees Aisha finished today, and nothing about Umar, who hasn''t, or Amina, who said no');

-- Al-Mulk every night: finished after seven nights read ----------------------------------------------------------------
select pg_temp.act_as('e6');
select public.start_quran_challenge(pg_temp.u('a0'), pg_temp.challenge('al-mulk-nightly'), 'alone') is not null;
do $$ begin
  for i in 0 .. 6 loop
    perform pg_temp.at(('2027-01-18T21:00:00Z'::timestamptz + make_interval(days => i)));
    perform public.mark_quran_challenge(pg_temp.u('a0'), pg_temp.reading('e6'), pg_temp.n(67, 30));
  end loop;
end $$;
select is(pg_temp.mine() ->> 'finished_on', '2027-01-24', 'FC-43: Al-Mulk every night is finished on the seventh night read');
select lives_ok($$ select public.start_quran_challenge(pg_temp.u('a0'), pg_temp.challenge('juz-amma'), 'alone') $$, 'FC-44: then she can choose another');

-- A "no" never shows; a pair that ends stops "finished today" and salaam ----------------------------------------------
select pg_temp.act_as('e9');
select lives_ok($$ select public.start_quran_challenge(pg_temp.u('a0'), pg_temp.challenge('al-baqarah'), 'buddy') $$, 'FC-45: Maryam starts Al-Baqarah with Idris');
select pg_temp.act_as('e10');
select public.answer_quran_challenge(pg_temp.u('a0'), pg_temp.reading('e9'), false) is not null;
select pg_temp.act_as('e9');
select is((select string_agg(k, ',' order by k) from jsonb_object_keys(pg_temp.mine() -> 'people' -> 0) k), 'id,invited,name',
  'FC-46: after Idris says no, Maryam still sees "Invited": the same as before, so a no never shows');
select throws_ok($$ select public.say_quran_salaam(pg_temp.u('a0'), pg_temp.reading('e9')) $$, 'P0001', 'nobody_reading', 'FC-47: and there''s nobody to send a salaam to');
select public.leave_quran_challenge(pg_temp.u('a0'), pg_temp.reading('e9')) is not null;
select public.start_quran_challenge(pg_temp.u('a0'), pg_temp.challenge('al-baqarah'), 'buddy') is not null;
select pg_temp.act_as('e10');
select public.answer_quran_challenge(pg_temp.u('a0'), pg_temp.reading('e9'), true) is not null;
select pg_temp.at('2027-01-25T20:00:00Z');
select public.mark_quran_challenge(pg_temp.u('a0'), pg_temp.reading('e9'), (pg_temp.mine() -> 'today' ->> 'to')::int) is not null;
select pg_temp.act_as('e9');
select is((select (pg_temp.mine() -> 'people' -> 0 ->> 'finished_today') || '|' || (pg_temp.mine() ->> 'can_salaam')), 'true|true', 'FC-48: Idris said yes and finished today');
select public.leave_quran_challenge(pg_temp.u('a0'), pg_temp.reading('e9')) is not null;
select pg_temp.act_as('e10');
select is((select string_agg(k, ',' order by k) from jsonb_object_keys(pg_temp.mine() -> 'people' -> 0) k), 'id,name',
  'FC-49: after Maryam leaves, Idris sees her row like a quiet day: no "left", no gap');
reset role;
-- (Maryam back in it, to look at the pair ending alone: the reading Idris said yes to.)
update public.quran_reading_people set left_on = null where user_id = pg_temp.u('e9')
   and reading_id = (select p.reading_id from public.quran_reading_people p join public.quran_readings r on r.id = p.reading_id
                      where p.user_id = pg_temp.u('e10') and p.joined_on is not null and r.started_by = pg_temp.u('e9'));
update public.buddy_pairs set ended_on = '2027-01-25' where family_id = pg_temp.u('f2');
select pg_temp.act_as('e9');
select is((select string_agg(k, ',' order by k) || '|' || (pg_temp.mine() ->> 'can_salaam') from jsonb_object_keys(pg_temp.mine() -> 'people' -> 0) k), 'id,name|false',
  'FC-50: once the pair has ended, Maryam no longer sees Idris''s "finished today", and can''t send a salaam');
select throws_ok($$ select public.say_quran_salaam(pg_temp.u('a0'), pg_temp.reading('e9')) $$, 'P0001', 'nobody_reading', 'FC-51: the function refuses it too');

-- The one who started it leaves the group: it carries on for the others --------------------------------------------------
reset role;
create temp table before_leave as
select (select count(*) from public.quran_reading_marks where reading_id = pg_temp.reading('e2') and user_id = pg_temp.u('e3')) as marks,
       pg_temp.reading('e2') as id;
grant select on before_leave to authenticated;
delete from public.memberships where space_id = pg_temp.u('a0') and user_id = pg_temp.u('e2');
select ok(exists (select 1 from public.quran_readings where id = (select id from before_leave)), 'FC-52: Bilal left the group, and the reading is still there');
select is((select count(*) from public.quran_reading_marks where reading_id = (select id from before_leave) and user_id = pg_temp.u('e3')), (select marks from before_leave),
  'FC-53: with Yusuf''s marks');
select pg_temp.act_as('e3');
select is((select x ->> 'id' from jsonb_array_elements(public.my_quran_challenges(pg_temp.u('a0')) -> 'mine') x where x ->> 'id' = (select id::text from before_leave)),
  (select id::text from before_leave), 'FC-54: and his days, on his Qur''an page');
reset role;
select ok(not has_table_privilege('anon', 'public.quran_reading_people', 'select') and not has_table_privilege('anon', 'public.quran_challenges', 'select')
          and not has_table_privilege('authenticated', 'public.quran_reading_people', 'insert'), 'FC-55: nothing for anon, and no writing from the app, on the two new tables');

select * from finish();
rollback;
