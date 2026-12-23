-- UNDO-TELLS-BUDDY (#830, 23 Dec): undoing a missed day cancels the buddy's voice note for it, and the buddy is told, once,
-- and only if the note was still owed. Lagos, lock 11pm (22:00Z), notes due 9am the next day (08:00Z).
-- Pairs: A and B, C and D, E and F, G and H, I and J. O and P are admins; P's buddy is K. Synthetic; rolls back.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;
select plan(24);

create function pg_temp.u(p text) returns uuid language sql immutable as $$ select md5('undo-tells-' || p)::uuid $$;
insert into auth.users (id, email) select pg_temp.u(x), 'tells-' || x || '@example.test' from unnest(array['a','b','c','d','e','f','g','h','i','j','k','o','p']) x;
update public.profiles set time_zone = 'Africa/Lagos', first_name = initcap(split_part(email, '@', 1))
  from auth.users au where au.id = profiles.id and au.email like 'tells-%';
insert into public.spaces (id, slug, name) values (pg_temp.u('space'), 'undo-tells', 'UNDO-TELLS, disposable');
insert into public.space_settings (space_id) values (pg_temp.u('space'));
insert into public.memberships (space_id, user_id, role, created_at)
select pg_temp.u('space'), pg_temp.u(x), (case when x in ('o','p') then 'admin' else 'member' end)::public.space_role, '2027-03-01 06:00+00'
  from unnest(array['a','b','c','d','e','f','g','h','i','j','k','o','p']) x;
insert into public.buddy_families (id, space_id, name) values (pg_temp.u('family'), pg_temp.u('space'), 'Tells');
insert into public.buddy_pairs (space_id, family_id, member_a, member_b, kind, started_on)
select pg_temp.u('space'), pg_temp.u('family'), least(pg_temp.u(x), pg_temp.u(y)), greatest(pg_temp.u(x), pg_temp.u(y)), 'buddy', '2027-03-01'
  from (values ('a','b'), ('c','d'), ('e','f'), ('g','h'), ('i','j'), ('k','p')) v(x, y);
insert into public.goals (id, space_id, owner_id, month, pillar, title, target_value, target_unit)
select pg_temp.u('goal-' || x), pg_temp.u('space'), pg_temp.u(x), '2027-03-01', 'faith', 'Goal', 30, 'days' from unnest(array['a','b','c','d','e','f','g','h','i','j','k','p']) x;
insert into public.tasks (id, space_id, owner_id, goal_id, title, effective_from)
select pg_temp.u('task-' || x), pg_temp.u('space'), pg_temp.u(x), pg_temp.u('goal-' || x), 'Read', '2027-03-10' from unnest(array['a','b','c','d','e','f','g','h','i','j','k','p']) x;

create function pg_temp.at(p_ts text) returns void language sql as $$ select set_config('wmt.test_now', p_ts, true) $$;
create function pg_temp.act_as(p text) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', pg_temp.u(p), 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
end $$;
create function pg_temp.done(p text, p_day text) returns void language sql as $$
  insert into public.task_days (space_id, task_id, owner_id, day, done, ticked_at, mutation_id)
  values (pg_temp.u('space'), pg_temp.u('task-' || p), pg_temp.u(p), p_day::date, true, (p_day || ' 07:00+00')::timestamptz, gen_random_uuid()) $$;
create function pg_temp.closes(p_day text, variadic p_who text[]) returns text language plpgsql as $$
declare x text; v text := '';
begin
  perform pg_temp.at(p_day || ' 22:01+00');
  foreach x in array p_who loop v := v || x || ' ' || private.close_member_day(pg_temp.u('space'), pg_temp.u(x), p_day::date) || ' '; end loop;
  return btrim(v);
end $$;
create function pg_temp.undo(p text, p_day text) returns jsonb language sql as $$
  select public.undo_missed_day(pg_temp.u('space'), pg_temp.u(p), p_day::date, 'The app was down and ticks did not save.') $$;
-- What this update sends, and nothing else.
create function pg_temp.told(p text) returns text language sql security definer as $$
  select string_agg(title || ' / ' || body, ' | ' order by created_at, body) from public.notifications where user_id = pg_temp.u(p) and dedupe_key like 'miss-undone-note:%' $$;
create function pg_temp.note(p text) returns text language sql security definer as $$
  select string_agg(to_char(day, 'DD') || ' ' || status, ', ' order by day) from public.miss_items where owner_id = pg_temp.u(p) and kind = 'buddy_note' $$;

-- 10 March: A, C, E, G and K miss; their buddies don't, except H, who misses the same day as G. I misses, and J sends nothing.
select pg_temp.at('2027-03-10 08:00+00');
select pg_temp.done(x, '2027-03-10') from unnest(array['b','d','f','j','p']) x;
select is(pg_temp.closes('2027-03-10', 'a','b','c','d','e','f','g','h','i','j','k','p'),
  'a missed b perfect c missed d perfect e missed f perfect g missed h missed i missed j perfect k missed p perfect', 'setup: who misses the 10th');
select is(pg_temp.note('b') || ' · ' || pg_temp.note('h'), '10 open · 10 open', 'setup: each buddy owes a voice note');

-- D sent theirs, and it waits for an admin. F's was cleared by an admin, and F was told so then.
update public.miss_items set status = 'submitted', submitted_at = '2027-03-11 06:00+00' where owner_id = pg_temp.u('d') and kind = 'buddy_note';
select pg_temp.at('2027-03-11 06:30+00');
select pg_temp.act_as('o');
select is(public.clear_missed_items(pg_temp.u('space'), pg_temp.u('e'), '2027-03-10', array(select id from public.miss_items where owner_id = pg_temp.u('f') and kind = 'buddy_note')) ->> 'cleared', '1',
  'setup: an admin clears F''s note');
reset role;
select is((select title || ' / ' || body from public.notifications where user_id = pg_temp.u('f') and dedupe_key like 'miss-cleared:%'),
  'Voice note cleared for Wed 10 Mar / You no longer owe it. It was for your buddy''s missed day.', 'UTB-13: Clear tells a buddy the same, never that they owe nothing for that day');

-- 9:30am in Lagos: the note is late, and the buddy has been told that ticking is paused.
select pg_temp.at('2027-03-11 08:30+00');
select pg_temp.act_as('o');
select is((select jsonb_array_length(pg_temp.undo('a', '2027-03-10') -> 'undone')), 1, 'setup: an admin undoes A''s 10th');
select is((select jsonb_array_length(pg_temp.undo(x, '2027-03-10') -> 'undone')), 1, 'setup: and ' || upper(x) || '''s') from unnest(array['c','e','g']) x;
reset role;
select is(pg_temp.note('b'), '10 void', 'setup: B''s note is cancelled');
select is(pg_temp.told('b'), 'Voice note cleared for Wed 10 Mar / You no longer owe it. It was for your buddy''s missed day.', 'UTB-1: B still owed it, so B is told, and what for');
select is((select kind || ' ' || url || ' ' || urgent from public.notifications where user_id = pg_temp.u('b') and dedupe_key like 'miss-undone-note:%'), 'system /today false',
  'UTB-2: an ordinary notice, not an urgent one');
select is(pg_temp.told('a'), null, 'UTB-3: A gets the notice they always got, and not this one');
select is(pg_temp.told('d'), null, 'UTB-4: D had already sent it');
select is(pg_temp.told('f'), null, 'UTB-5: F was told when it was cleared, and isn''t told again');

-- Clear still tells the member what it always did.
select pg_temp.act_as('o');
select public.clear_missed_items(pg_temp.u('space'), pg_temp.u('k'), '2027-03-10', array(select id from public.miss_items where owner_id = pg_temp.u('k')));
reset role;
select is((select title || ' / ' || body from public.notifications where user_id = pg_temp.u('k') and dedupe_key like 'miss-cleared:%'),
  'Cleared by an admin / You no longer owe anything for the missed day on Wed 10 Mar.', 'UTB-14: the member''s own notice from Clear is as it was');

-- H missed the same day. Undoing G's leaves H's own day as it was, so the notice may not say H owes nothing for that day.
select is((select count(*)::int from public.miss_items where owner_id = pg_temp.u('h') and member_id = pg_temp.u('h') and day = '2027-03-10' and status = 'open'), 1,
  'UTB-6: H still owes for their own 10th');
select is(pg_temp.told('h'), 'Voice note cleared for Wed 10 Mar / You no longer owe it. It was for your buddy''s missed day.', 'UTB-7: and the notice speaks only of the buddy''s');

-- Nobody sends anything for I, so I and J miss the 11th and 12th too. All of it comes undone together, at night.
select is(pg_temp.closes('2027-03-11', 'i', 'j') || ' ' || pg_temp.closes('2027-03-12', 'i', 'j'), 'i missed j missed i missed j missed', 'setup: I''s 10th blocks both of them for two days');
-- As a day closed before 20270222610000 can be: I's 12th asked J for a note of its own.
insert into public.miss_items (space_id, owner_id, member_id, day, kind, due_at, min_seconds) values (pg_temp.u('space'), pg_temp.u('j'), pg_temp.u('i'), '2027-03-12', 'buddy_note', '2027-03-13 08:00+00', 120);
select pg_temp.at('2027-03-12 23:30+00');
select pg_temp.act_as('o');
select is((select jsonb_array_length(pg_temp.undo('i', '2027-03-10') -> 'undone')), 5, 'setup: five days come undone');
reset role;
select is(pg_temp.told('j'), '2 voice notes cleared / You no longer owe them. They were for missed days from Wed 10 Mar.', 'UTB-8: one notice for J, with both notes in it');
select ok((select send_after > '2027-03-12 23:30+00' from public.notifications where user_id = pg_temp.u('j') and dedupe_key like 'miss-undone-note:%'), 'UTB-9: it waits for the morning');
select is(pg_temp.told('i'), 'Voice note cleared for Thu 11 Mar / You no longer owe it. It was for your buddy''s missed day.', 'UTB-10: I owed one for J''s 11th, which came undone with it');

-- A note of someone else's, owed for the same days, is nobody's business here.
select is(pg_temp.note('p'), '10 open', 'UTB-11: P''s note for K stands');
select is(pg_temp.told('p'), null, 'UTB-12: and P is told nothing');

select * from finish();
rollback;
