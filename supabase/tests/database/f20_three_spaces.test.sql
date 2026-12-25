-- F-20 (#273): three synthetic Spaces with different rules run side by side, and each one's data,
-- settings, scheduled-job results, payment records and permissions stay its own.
--
--   Space A  Lagos (UTC+1)           lock 23:00  standard 80%   NGN
--   Space B  Los Angeles (UTC-8)     lock 22:00  standard 60%   USD
--   Space C  Karachi (UTC+5)         lock 01:00  standard 100%  PKR, community off
--
-- Each Space has an owner (o), an admin (d) and a member (m). Every Space uses its own zone for
-- everyone (use_member_time_zone off), so the Space's rules decide the day. The rules' clock is set
-- with wmt.test_now. Every check looks only at this test's own rows.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;

select plan(19);

insert into auth.users (id, email)
select ('f2000000-0000-4000-8000-0000000000' || s || r)::uuid, 'f20-' || s || r || '@example.test'
  from unnest(array['a', 'b', 'c']) s, unnest(array['1', '2', '3']) r;   -- 1 owner, 2 admin, 3 member

insert into public.spaces (id, slug, name) values
  ('f2000000-0000-4000-8000-00000000000a', 'f20-lagos', 'F20 Lagos'),
  ('f2000000-0000-4000-8000-00000000000b', 'f20-pacific', 'F20 Pacific'),
  ('f2000000-0000-4000-8000-00000000000c', 'f20-karachi', 'F20 Karachi');
insert into public.space_settings (space_id, default_time_zone, use_member_time_zone, lock_time, daily_standard_pct,
                                   miss_reflection_note, miss_buddy_note, blocked_day_is_missed, module_community) values
  ('f2000000-0000-4000-8000-00000000000a', 'Africa/Lagos', false, '23:00', 80, false, false, false, true),
  ('f2000000-0000-4000-8000-00000000000b', 'America/Los_Angeles', false, '22:00', 60, false, false, false, true),
  ('f2000000-0000-4000-8000-00000000000c', 'Asia/Karachi', false, '01:00', 100, false, false, false, false);
insert into public.memberships (space_id, user_id, role, created_at)
select ('f2000000-0000-4000-8000-00000000000' || s)::uuid, ('f2000000-0000-4000-8000-0000000000' || s || r)::uuid,
       (case r when '1' then 'owner' when '2' then 'admin' else 'member' end)::public.space_role, '2027-03-09 12:00+00'
  from unnest(array['a', 'b', 'c']) s, unnest(array['1', '2', '3']) r;

-- Each member: one March goal with three daily actions from the 10th, and a family in their Space.
insert into public.goals (id, space_id, owner_id, month, pillar, title, target_value, target_unit)
select ('f2000000-0000-4000-8000-0000000001' || s || '0')::uuid, ('f2000000-0000-4000-8000-00000000000' || s)::uuid,
       ('f2000000-0000-4000-8000-0000000000' || s || '3')::uuid, '2027-03-01', 'faith', 'Pray on time', 90, 'prayers'
  from unnest(array['a', 'b', 'c']) s;
insert into public.tasks (id, space_id, owner_id, goal_id, title, effective_from)
select ('f2000000-0000-4000-8000-0000000002' || s || n)::uuid, ('f2000000-0000-4000-8000-00000000000' || s)::uuid,
       ('f2000000-0000-4000-8000-0000000000' || s || '3')::uuid, ('f2000000-0000-4000-8000-0000000001' || s || '0')::uuid,
       'Action ' || n, '2027-03-10'
  from unnest(array['a', 'b', 'c']) s, generate_series(1, 3) n;
insert into public.buddy_families (id, space_id, name)
select ('f2000000-0000-4000-8000-0000000003' || s || '0')::uuid, ('f2000000-0000-4000-8000-00000000000' || s)::uuid, 'F20 family ' || s
  from unnest(array['a', 'b', 'c']) s;

-- One payment each, in the Space's own currency.
insert into public.payments (space_id, user_id, reference, amount_kobo, currency)
values ('f2000000-0000-4000-8000-00000000000a', 'f2000000-0000-4000-8000-0000000000a3', 'f20-pay-a', 500000, 'NGN'),
       ('f2000000-0000-4000-8000-00000000000b', 'f2000000-0000-4000-8000-0000000000b3', 'f20-pay-b', 1000, 'USD'),
       ('f2000000-0000-4000-8000-00000000000c', 'f2000000-0000-4000-8000-0000000000c3', 'f20-pay-c', 150000, 'PKR');

create function pg_temp.u(p text) returns uuid language sql as $$ select ('f2000000-0000-4000-8000-0000000000' || p)::uuid $$;
create function pg_temp.sp(p text) returns uuid language sql as $$ select ('f2000000-0000-4000-8000-00000000000' || p)::uuid $$;
create function pg_temp.act_as(p text) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', pg_temp.u(p), 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
end $$;
create function pg_temp.at(p_ts text) returns void language sql as $$ select set_config('wmt.test_now', p_ts, true) $$;
-- F-03 (#294): the day closer is a bounded queue, so one close_due_days() call may not reach these
-- Spaces when other members have a backlog (on the restored staging copy every real member has
-- months of days to close at these 2027 dates). Drain only the three synthetic Spaces, as
-- 10_day_engine does; the scheduled job stays globally bounded.
create function pg_temp.drain_f20_day_closes() returns integer
language plpgsql as $$
declare
  v_at timestamptz := private.rules_now();
  v_space uuid;
  v_report jsonb;
  v_closed integer := 0;
  v_drained boolean;
begin
  foreach v_space in array array[pg_temp.sp('a'), pg_temp.sp('b'), pg_temp.sp('c')] loop
    v_drained := false;
    -- At most one day per member per pass: 60 candidate days plus an empty pass.
    for v_pass in 1..61 loop
      perform private.enqueue_day_closes(v_at, 60, 500, v_space);
      v_report := private.process_day_close_batch(v_at, 500, v_space);
      if (v_report->>'failed')::int <> 0 then
        raise exception 'F-20 fixture Space % failed to close a day', v_space;
      end if;
      if (v_report->>'closed')::int = 0 and (v_report->>'skipped')::int = 0 then
        v_drained := true;
        exit;
      end if;
      v_closed := v_closed + (v_report->>'closed')::int;
    end loop;
    if not v_drained then
      raise exception 'F-20 fixture Space % did not drain within the bounded test loop', v_space;
    end if;
  end loop;
  return v_closed;
end $$;
create function pg_temp.result(p text, p_day text) returns text language sql security definer as $$
  select status::text from public.day_results where user_id = pg_temp.u(p) and day = p_day::date
$$;
-- A family's prompts as (local date, local hour), in its Space's zone.
create function pg_temp.prompts(p text) returns table (day date, hour int) language sql security definer as $$
  select (fp.created_at at time zone ss.default_time_zone)::date, extract(hour from fp.created_at at time zone ss.default_time_zone)::int
    from public.family_posts fp join public.space_settings ss on ss.space_id = fp.space_id
   where fp.family_id = ('f2000000-0000-4000-8000-0000000003' || p || '0')::uuid and fp.kind = 'prompt'
   order by fp.created_at
$$;

-- 1. The day engine: each Space's own zone, lock and standard ------------------------------------
-- 10 March, 12:00 UTC: each member ticks 2 of 3 (67%). It's 13:00 in Lagos, 04:00 in Los Angeles, 17:00 in Karachi.
select pg_temp.at('2027-03-10 12:00+00');
select pg_temp.act_as('a3');
select public.set_task_done(('f2000000-0000-4000-8000-0000000002a' || n)::uuid, '2027-03-10', true, gen_random_uuid()) from generate_series(1, 2) n;
select pg_temp.act_as('b3');
select public.set_task_done(('f2000000-0000-4000-8000-0000000002b' || n)::uuid, '2027-03-10', true, gen_random_uuid()) from generate_series(1, 2) n;
select pg_temp.act_as('c3');
select public.set_task_done(('f2000000-0000-4000-8000-0000000002c' || n)::uuid, '2027-03-10', true, gen_random_uuid()) from generate_series(1, 2) n;
reset role;

select pg_temp.at('2027-03-10 20:30+00');   -- 01:30 on the 11th in Karachi (past its 01:00 lock); 21:30 in Lagos; 12:30 in LA
select pg_temp.drain_f20_day_closes();
select results_eq($$ select pg_temp.result('a3', '2027-03-10'), pg_temp.result('b3', '2027-03-10'), pg_temp.result('c3', '2027-03-10') $$,
  $$ values (null::text, null::text, 'missed'::text) $$,
  'at 20:30 UTC only Karachi''s day has locked, and 67% misses its 100% standard');

select pg_temp.at('2027-03-10 22:05+00');   -- 23:05 in Lagos
select pg_temp.drain_f20_day_closes();
select results_eq($$ select pg_temp.result('a3', '2027-03-10'), pg_temp.result('b3', '2027-03-10') $$,
  $$ values ('missed'::text, null::text) $$, 'at 22:05 UTC Lagos locks (67% misses 80%); Los Angeles is still open');

select pg_temp.at('2027-03-11 06:05+00');   -- 22:05 on the 10th in Los Angeles
select pg_temp.drain_f20_day_closes();
select is(pg_temp.result('b3', '2027-03-10'), 'met', 'at 06:05 UTC on the 11th Los Angeles locks, and 67% meets its 60% standard');

select is((select count(*)::int from public.day_results r join public.memberships m on m.user_id = r.user_id
            where r.user_id in (pg_temp.u('a3'), pg_temp.u('b3'), pg_temp.u('c3')) and m.space_id <> r.space_id), 0,
  'every closed day sits in its member''s own Space');
select is((select count(*)::int from public.coin_ledger l join public.memberships m on m.user_id = l.user_id
            where l.user_id in (pg_temp.u('a3'), pg_temp.u('b3'), pg_temp.u('c3')) and m.space_id <> l.space_id), 0,
  'and so does every coin the day engine gave');

-- 2. Family prompts: Monday and Thursday from 08:00 in each Space's own zone ------------------------
-- Monday 8 March 2027, 07:00 UTC: 08:00 Monday in Lagos, 12:00 Monday in Karachi, but 23:00 SUNDAY in Los Angeles.
select pg_temp.at('2027-03-08 07:00+00');
select private.post_family_prompts();
select results_eq($$ select count(*)::int from pg_temp.prompts('a') union all select count(*)::int from pg_temp.prompts('c') $$,
  $$ values (1), (1) $$, 'Monday 07:00 UTC: the Lagos and Karachi families get their Monday check-in');
select is((select count(*)::int from pg_temp.prompts('b')), 0,
  'the Los Angeles family gets nothing: it is still Sunday night there');

select pg_temp.at('2027-03-08 16:00+00');   -- 08:00 Monday in Los Angeles
select private.post_family_prompts();
select results_eq($$ select day, hour from pg_temp.prompts('b') $$, $$ values ('2027-03-08'::date, 8) $$,
  'at 08:00 Monday in Los Angeles its family gets the Monday check-in');
select results_eq($$ select count(*)::int from pg_temp.prompts('a') union all select count(*)::int from pg_temp.prompts('c') $$,
  $$ values (1), (1) $$, 'and Lagos and Karachi don''t get a second one');

select pg_temp.at('2027-03-09 07:00+00');   -- Tuesday everywhere that matters (Monday 23:00 in LA)
select private.post_family_prompts();
select is((select count(*)::int from public.family_posts where family_id in (select id from public.buddy_families where name like 'F20 family %')
             and kind = 'prompt'), 3, 'nothing is posted on a Tuesday, or on Monday night in Los Angeles');

select results_eq($$ select schedule from cron.job where jobname = 'wmt-family-prompts' $$, $$ values ('0 * * * *'::text) $$,
  'the prompt job runs every hour, so each Space''s 08:00 comes round');

-- 3. Settings and permissions -------------------------------------------------------------------
-- AUD2-07: an owner changes her rules through save_owner_settings (behind its switch), never the table itself.
update public.platform_flags set enabled = true where key = 'owner_settings';
select pg_temp.act_as('b1');
select public.save_owner_settings(pg_temp.sp('b'), '{"lock_time": "21:30"}');
reset role;
select results_eq($$ select space_id, lock_time from public.space_settings
                     where space_id in (pg_temp.sp('a'), pg_temp.sp('b'), pg_temp.sp('c')) order by space_id $$,
  $$ values (pg_temp.sp('a'), '23:00'::time), (pg_temp.sp('b'), '21:30'::time), (pg_temp.sp('c'), '01:00'::time) $$,
  'Space B''s owner changes B''s lock time and nobody else''s');

select pg_temp.act_as('a3');
select results_eq($$ select space_id from public.space_settings where space_id in (pg_temp.sp('a'), pg_temp.sp('b'), pg_temp.sp('c')) $$,
  $$ values (pg_temp.sp('a')) $$, 'a member reads only their own Space''s settings');
select is((select count(*)::int from public.tasks where space_id <> pg_temp.sp('a') and owner_id in (pg_temp.u('b3'), pg_temp.u('c3'))), 0,
  'and no other Space''s actions');
select pg_temp.act_as('a1');
select throws_ok($$ select public.create_family(pg_temp.sp('c'), 'Not yours') $$, '42501', null,
  'Space A''s owner cannot build a family in Space C');
reset role;

-- 4. Payment records ------------------------------------------------------------------------------
-- OWNER-ONLY (800000): payments are the owner's. Space B's owner sees only Space B's; its admin sees none.
select pg_temp.act_as('b1');
select results_eq($$ select reference, currency from public.payments where reference like 'f20-pay-%' $$,
  $$ values ('f20-pay-b'::text, 'USD'::text) $$, 'Space B''s owner sees only Space B''s payment');
select pg_temp.act_as('b2');
select is((select count(*)::int from public.payments where reference like 'f20-pay-%'), 0, 'Space B''s admin sees no payment (OWNER-ONLY)');
select pg_temp.act_as('c3');
select results_eq($$ select reference from public.payments where reference like 'f20-pay-%' $$,
  $$ values ('f20-pay-c'::text) $$, 'Space C''s member sees only their own');
select pg_temp.act_as('a2');
select throws_ok($$ select public.create_family(pg_temp.sp('b'), 'Not yours either') $$, '42501', null,
  'Space A''s admin cannot act in Space B');
reset role;

select * from finish();
rollback;
