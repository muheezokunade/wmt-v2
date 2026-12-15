-- F-18 group 4: rewards (XP and belts) and the historical import, from the request to the rows.
-- Rewards earn XP, not coins (coins come only from day and buddy awards, group 1), so the ledger
-- here is xp_ledger and the projection member_stats.xp and member_belts. The import's resume case
-- (a member already moved, with v2 activity) is f18_history_resume.test.sql and, for a later
-- cutover, F18-06 (#404). Locking needs two real sessions: f18_coin_paths_local.sh g4.
-- Synthetic data only; rolls back.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;

select plan(22);

insert into auth.users (id, email) values
  ('f1840000-0000-4000-8000-0000000000a1', 'f18-g4-a@example.test'),
  ('f1840000-0000-4000-8000-0000000000b1', 'f18-g4-b@example.test');
update public.profiles set time_zone = 'UTC' where id::text like 'f1840000-%';
insert into public.spaces (id, slug, name) values ('f1840000-0000-4000-8000-000000000001', 'f18-g4', 'F18 group 4, disposable');
insert into public.space_settings (space_id, miss_reflection_note, miss_buddy_note, blocked_day_is_missed)
values ('f1840000-0000-4000-8000-000000000001', false, false, false)
on conflict (space_id) do update set miss_reflection_note = false, miss_buddy_note = false, blocked_day_is_missed = false;
insert into public.memberships (space_id, user_id, created_at)
select 'f1840000-0000-4000-8000-000000000001', id, '2030-01-01' from auth.users where id::text like 'f1840000-%';

create function pg_temp.as_user(p_user text) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
end $$;
create function pg_temp.xp(p_user text) returns integer language sql as $$
  select coalesce((select xp from public.member_stats where space_id = 'f1840000-0000-4000-8000-000000000001' and user_id = p_user::uuid), 0) $$;
create function pg_temp.journal(p_day text) returns void language plpgsql as $$
begin
  perform public.save_journal_entry(jsonb_build_object('space_id', 'f1840000-0000-4000-8000-000000000001', 'day', p_day,
    'mood', 4, 'gratitude', 'F18 synthetic', 'client_id', gen_random_uuid()));
end $$;
create function pg_temp.try_insert_xp(p_user text) returns integer language plpgsql as $$
declare n integer;
begin
  insert into public.xp_ledger (space_id, user_id, amount, reason, key) values ('f1840000-0000-4000-8000-000000000001', p_user::uuid, 5000, 'self', 'self');
  get diagnostics n = row_count; return n;
exception when insufficient_privilege then return 0;
end $$;
create function pg_temp.try_set_xp(p_user text) returns integer language plpgsql as $$
declare n integer;
begin
  update public.member_stats set xp = 50000 where user_id = p_user::uuid; get diagnostics n = row_count; return n;
exception when insufficient_privilege then return 0;
end $$;
grant execute on all functions in schema pg_temp to authenticated;

-- ---- Rewards: authorisation
select ok(not has_function_privilege('authenticated', 'private.award_xp(uuid,uuid,text,text,date)', 'execute')
      and not has_function_privilege('anon', 'public.save_journal_entry(jsonb)', 'execute'),
  'F18-G4 auth: members can''t award XP directly; signed-out callers can''t journal');
select pg_temp.as_user('f1840000-0000-4000-8000-0000000000a1');
select is(pg_temp.try_insert_xp('f1840000-0000-4000-8000-0000000000a1'), 0, 'F18-G4 auth: a member can''t write an XP row for herself');
select is(pg_temp.try_set_xp('f1840000-0000-4000-8000-0000000000a1'), 0, 'F18-G4 auth: a member can''t change her XP');
reset role;

-- ---- Rewards: a journal entry earns close_day XP (5), once per day; the request is A's own.
select set_config('wmt.test_now', '2030-01-10 20:00+00', true) is null;
select pg_temp.as_user('f1840000-0000-4000-8000-0000000000a1');
select pg_temp.journal('2030-01-10');
reset role;
select is(pg_temp.xp('f1840000-0000-4000-8000-0000000000a1'), 5, 'F18-G4 reward: A''s journal earns her 5 XP');
select is(pg_temp.xp('f1840000-0000-4000-8000-0000000000b1'), 0, 'F18-G4 auth: and nobody else any');
select pg_temp.as_user('f1840000-0000-4000-8000-0000000000a1');
select pg_temp.journal('2030-01-10');
select pg_temp.journal('2030-01-10');
reset role;
select is(pg_temp.xp('f1840000-0000-4000-8000-0000000000a1'), 5, 'F18-G4 repeats: editing the same day''s journal twice earns nothing more');
select is((select count(*)::int from public.xp_ledger where user_id = 'f1840000-0000-4000-8000-0000000000a1' and key = 'close:2030-01-10'), 1,
  'F18-G4 repeats: one row, keyed close:<day>');

-- ---- Rewards: the daily cap on the small awards (30 XP a day), however many arrive.
select private.award_xp('f1840000-0000-4000-8000-000000000001', 'f1840000-0000-4000-8000-0000000000a1', 'quiet_check', 'f18-quiet-' || n, '2030-01-10')
  from generate_series(1, 5) n;
select is((select sum(amount)::int from public.xp_ledger where user_id = 'f1840000-0000-4000-8000-0000000000a1' and day = '2030-01-10'
             and private.reward_capped(space_id, reason)), 30, 'F18-G4 reward: five capped awards in a day stop at the 30 XP cap');
select is(pg_temp.xp('f1840000-0000-4000-8000-0000000000a1'), 30, 'F18-G4 reward: her XP is 30');

-- ---- Rewards: something overdue blocks the small awards (but not the day engine's).
insert into public.miss_items (space_id, owner_id, member_id, day, kind, due_at, min_seconds)
values ('f1840000-0000-4000-8000-000000000001', 'f1840000-0000-4000-8000-0000000000b1', 'f1840000-0000-4000-8000-0000000000b1',
        '2030-01-09', 'reflection_note', '2030-01-10 09:00+00', 300);
select is(private.award_xp('f1840000-0000-4000-8000-000000000001', 'f1840000-0000-4000-8000-0000000000b1', 'quiet_check', 'f18-quiet-b', '2030-01-10'), 0,
  'F18-G4 reward: B has an overdue item, so her quiet check earns nothing');

-- ---- Belts: crossing 1,000 XP gives Yellow; a later correction never takes it away (Dec-45).
insert into public.xp_ledger (space_id, user_id, amount, reason, key, day)
values ('f1840000-0000-4000-8000-000000000001', 'f1840000-0000-4000-8000-0000000000a1', 980, 'goal_hit', 'f18-big', '2030-01-11');
select is((select string_agg(belt::text, ',' order by rank) from public.member_belts where user_id = 'f1840000-0000-4000-8000-0000000000a1'),
  'white,yellow', 'F18-G4 belt: at 1,010 XP she holds Yellow');
insert into public.xp_ledger (space_id, user_id, amount, reason, key, day)
values ('f1840000-0000-4000-8000-000000000001', 'f1840000-0000-4000-8000-0000000000a1', -100, 'goal_hit (corrected)', 'f18-big:c1', '2030-01-11');
select is((select count(*)::int from public.member_belts where user_id = 'f1840000-0000-4000-8000-0000000000a1' and belt = 'yellow'), 1,
  'F18-G4 belt: an XP correction below the line keeps the belt');

-- ---- Rewards: audit and reconstruction
select is((select count(*)::int from public.audit_log where space_id = 'f1840000-0000-4000-8000-000000000001'), 0,
  'F18-G4 audit: XP awards and belts write no audit row; their record is the keyed xp_ledger row and member_belts.reached_at');
select is((select count(*)::int from public.member_stats m where m.space_id = 'f1840000-0000-4000-8000-000000000001'
            and m.xp <> (select coalesce(sum(amount), 0) from public.xp_ledger x where x.space_id = m.space_id and x.user_id = m.user_id)), 0,
  'F18-G4 reconstruction: every XP total equals its ledger sum');
select is((select count(*)::int from public.xp_ledger x where x.space_id = 'f1840000-0000-4000-8000-000000000001' and x.key like 'close:%'
            and not exists (select 1 from public.journal_entries j where j.space_id = x.space_id and j.user_id = x.user_id
                             and 'close:' || j.day = x.key)), 0,
  'F18-G4 reconstruction: every journal XP row traces to its journal entry');
select is((select count(*)::int from public.member_belts b join private.belt_lines() l(belt, rank, xp_line) on l.belt = b.belt
            where b.space_id = 'f1840000-0000-4000-8000-000000000001'
              and (b.xp_at < l.xp_line
                   or b.xp_at > (select coalesce(sum(amount) filter (where amount > 0), 0) from public.xp_ledger x
                                  where x.space_id = b.space_id and x.user_id = b.user_id))), 0,
  'F18-G4 reconstruction: every belt was reached at or above its line, and at no more XP than the ledger ever credited');
select throws_ok($$ update public.xp_ledger set amount = 5000 where key = 'f18-big' $$, null, null,
  'F18-G4 reconstruction: XP rows can''t be edited (append-only)');

-- ---- The historical import: authorisation
select ok(not exists (select 1 from pg_proc p where p.pronamespace = 'migration'::regnamespace
                       and (has_function_privilege('anon', p.oid, 'execute') or has_function_privilege('authenticated', p.oid, 'execute')
                            or has_function_privilege('service_role', p.oid, 'execute'))),
  'F18-G4 auth: no migration function can be called by a member, a signed-out caller, or the service key');
select ok(not has_schema_privilege('authenticated', 'migration', 'usage') and not has_schema_privilege('service_role', 'migration', 'usage'),
  'F18-G4 auth: the migration schema itself is closed to them');
select ok(not has_function_privilege('authenticated', 'public.import_legacy_money(uuid,uuid,uuid,jsonb)', 'execute'),
  'F18-G4 auth: the old money-tracker import is service-only (and it moves budget-tracker rows, not ledger money)');

-- ---- The historical import: every old coin transaction once, traceable, and the totals compare.
insert into auth.users (id, email) values ('f1840000-0000-4000-8000-000000000061', 'f18-g4-moved@example.test');
insert into migration.old_users (id, email, is_active) values ('f1840000-0000-4000-8000-000000000062', 'f18-g4-moved@example.test', true);
insert into migration.old_user_profiles (user_id, display_name, gender) values ('f1840000-0000-4000-8000-000000000062', 'Synthetic F18', 'female');
insert into migration.old_coin_transactions (id, user_id, amount, reason, ref_date) values
  ('f1840000-0000-4000-8000-000000000071', 'f1840000-0000-4000-8000-000000000062', 30, 'synthetic old award', '2026-11-01'),
  ('f1840000-0000-4000-8000-000000000072', 'f1840000-0000-4000-8000-000000000062', -12, 'synthetic old spend', '2026-11-02');
select set_config('wmt.test_now', '2026-11-04 09:00+00', true) is null;
select migration.run('f18-g4-moved@example.test') is not null;
select migration.run_history('f18-g4-moved@example.test', '2026-11-03') is not null;
select migration.run_history('f18-g4-moved@example.test', '2026-11-03') is not null;
select is((select string_agg(amount::text || '=' || key, ',' order by amount desc) from public.coin_ledger
            where user_id = 'f1840000-0000-4000-8000-000000000061' and key like 'legacy:%'),
  '30=legacy:f1840000-0000-4000-8000-000000000071,-12=legacy:f1840000-0000-4000-8000-000000000072',
  'F18-G4 import: each old coin transaction lands once (twice run), keyed by its old id');
select is((select coins from public.member_stats where user_id = 'f1840000-0000-4000-8000-000000000061'), 18,
  'F18-G4 import: her balance is the old app''s (30 - 12 = 18)');

select * from finish();
rollback;
