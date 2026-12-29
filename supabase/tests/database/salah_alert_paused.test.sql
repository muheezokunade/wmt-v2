-- SALAH-ALERT-PAUSED (20270222997810): paused ticking keeps the salah alert, without "Tick it". Made-up members only.
--   e1 can tick. e2's fee is overdue. e3 owes a voice note. e4 pays at noon. e5 is paused from the afternoon.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;
select plan(14);

create function pg_temp.u(n int) returns uuid language sql as $$ select ('5a2a0000-0000-4000-8000-0000000000e' || n)::uuid $$;
create function pg_temp.s() returns uuid language sql as $$ select '5a2a0000-0000-4000-8000-0000000000a1'::uuid $$;
create function pg_temp.at(p_ts text) returns void language sql as $$ select set_config('wmt.test_now', p_ts, true) $$;

select pg_temp.at('2027-03-10 08:00+00');
insert into auth.users (id, email) select pg_temp.u(n), 'salah-paused-' || n || '@example.test' from generate_series(1, 5) n;
insert into public.spaces (id, slug, name) values (pg_temp.s(), 'salah-paused', 'Salah paused');
insert into public.member_plans (id, space_id, name, amount_kobo) values ('5a2a0000-0000-4000-8000-0000000000b1', pg_temp.s(), 'Monthly', 500000);
insert into public.space_settings (space_id, salah_built_in, membership_fee_kobo) values (pg_temp.s(), true, 500000);
insert into public.memberships (space_id, user_id, created_at) select pg_temp.s(), pg_temp.u(n), '2027-01-01' from generate_series(1, 5) n;
update public.profiles set push_enabled = true, time_zone = 'Africa/Lagos', prayer_method = 3, prayer_city = 'Lagos', prayer_country = 'Nigeria'
 where id in (select pg_temp.u(n) from generate_series(1, 5) n);
insert into public.push_subscriptions (user_id, endpoint, p256dh, auth)
select pg_temp.u(n), 'https://push.example.test/salah-paused-' || n, 'synthetic-key', 'synthetic-auth' from generate_series(1, 5) n;
delete from public.subscriptions where space_id = pg_temp.s();
insert into public.subscriptions (space_id, user_id, plan_id, status, grace_ends_at)
select pg_temp.s(), pg_temp.u(n), '5a2a0000-0000-4000-8000-0000000000b1', 'past_due',
       case when n = 5 then '2027-03-11 14:00+00'::timestamptz else '2027-03-10 22:00+00' end from unnest(array[2, 4, 5]) n;
insert into public.miss_items (space_id, owner_id, member_id, day, kind, due_at, min_seconds)
values (pg_temp.s(), pg_temp.u(3), pg_temp.u(3), '2027-03-09', 'reflection_note', '2027-03-10 08:00+00', 300);
update public.platform_flags set enabled = true where key = 'salah_alerts';

-- Thursday 11 March 2027, half past midnight in Lagos.
select pg_temp.at('2027-03-10 23:30+00');
select private.queue_salah_alerts(pg_temp.s(), pg_temp.u(1), private.rules_now());   -- asks for the place's times
select public.save_prayer_days(jsonb_build_array(jsonb_build_object('place_key', 'lagos|nigeria|3', 'day', '2027-03-11', 'tz', 'Africa/Lagos',
  'fajr', '05:45', 'dhuhr', '12:58', 'asr', '16:10', 'maghrib', '18:50', 'isha', '20:00')));
select is((select sum(private.queue_salah_alerts(pg_temp.s(), pg_temp.u(n), private.rules_now()))::int from generate_series(1, 5) n), 25,
  'paused or not, everyone gets the five');
insert into public.notifications (space_id, user_id, kind, title, body, dedupe_key, urgent, send_after)
values (pg_temp.s(), pg_temp.u(2), 'system', 'Other', 'Fixture', 'sap-other', false, '2027-03-11 04:45+00');

create temp table claimed as select null::text as at, c.* from public.claim_notification_batch(3) c limit 0;
create function pg_temp.claim(p_ts text) returns void language plpgsql as $$
begin
  perform set_config('wmt.test_now', p_ts, true);
  insert into claimed select p_ts, c.* from public.claim_notification_batch(50) c;
  update public.notifications set push_status = 'sent', sent_at = private.rules_now() where push_status = 'sending';
end $$;
create function pg_temp.said(n int, p_ts text) returns text language sql as $$
  select string_agg(title || ' | ' || body, ' // ') from claimed where user_id = pg_temp.u(n) and at = p_ts and kind = 'salah'
$$;

select pg_temp.claim('2027-03-11 04:45+00');   -- Fajr
select is(pg_temp.said(1, '2027-03-11 04:45+00'), 'Fajr · 5:45am | It’s time to pray. Tick it when you’ve prayed.', 'someone who can tick: as before');
select is(pg_temp.said(2, '2027-03-11 04:45+00'), 'Fajr · 5:45am | It’s time to pray.', 'fee overdue: the same alert, without "Tick it"');
select is(pg_temp.said(3, '2027-03-11 04:45+00'), 'Fajr · 5:45am | It’s time to pray.', 'a voice note overdue: the same');
select is(pg_temp.said(5, '2027-03-11 04:45+00'), 'Fajr · 5:45am | It’s time to pray. Tick it when you’ve prayed.', 'their deadline is this afternoon: they can still tick');
select is((select body from claimed where title = 'Other'), 'Fixture', 'no other notice changes');
select is((select body from public.notifications where user_id = pg_temp.u(2) and dedupe_key = 'salah:2027-03-11:fajr'), 'It’s time to pray.',
  'the row keeps the words that were sent');

update public.subscriptions set status = 'active', grace_ends_at = null where user_id = pg_temp.u(4);   -- paid at noon
select pg_temp.claim('2027-03-11 15:10+00');   -- Asr
select is(pg_temp.said(4, '2027-03-11 15:10+00'), 'Asr · 4:10pm | It’s time to pray. Tick it when you’ve prayed.', 'paid at noon: asked to tick again from Asr');
select is(pg_temp.said(5, '2027-03-11 15:10+00'), 'Asr · 4:10pm | It’s time to pray.', 'paused after the alerts were queued: not asked to tick');
select is((select count(*)::int from claimed where at = '2027-03-11 15:10+00' and kind = 'salah'), 5, 'one each');

-- The rule is the tick's own.
create function pg_temp.tick(n int) returns text language plpgsql as $$
declare v_task uuid := (select t.id from private.tasks_on(pg_temp.s(), pg_temp.u(n), '2027-03-11') t where t.builtin = 'asr');
begin
  perform set_config('request.jwt.claims', json_build_object('sub', pg_temp.u(n), 'role', 'authenticated', 'aal', 'aal2')::text, true);
  perform public.set_task_done(v_task, '2027-03-11', true, gen_random_uuid(), private.rules_now(), private.rules_now());
  return 'ticked';
exception when others then return sqlerrm;
end $$;
select is(pg_temp.tick(1), 'ticked', 'asked to tick: the tick goes in');
select is(pg_temp.tick(2), 'ticking_blocked', 'not asked: the tick would be refused');
select is(pg_temp.tick(3), 'ticking_blocked', 'the same for a voice note');
select is(pg_temp.tick(4), 'ticked', 'paid: the tick goes in');

select * from finish();
rollback;
