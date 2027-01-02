-- NOTIF-4/5 (#27, Muheez, 18 Dec): a belt or medal sends one celebration, and a direct reply on her rant or du'a
-- tells her, grouped into one notification per post an hour. Both wait out quiet hours, can be turned off in the
-- notification settings and count toward the daily cap on non-urgent notifications.
--
--   Space N  Lagos (UTC+1), default quiet hours 23:30 to 05:00
--   n1 Hafsa: earns belts and medals, writes a rant and a du'a
--   n2 Aisha, n3 Bilal, n4 Maryam: reply, react and post
--
-- Fixtures that need this PR's objects (the medals flag, the settings) are set in DO blocks that skip what's
-- missing, so the run before the fix reports failing checks instead of stopping.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;

select plan(25);
-- The restore test runs this on a copy of a live group too, where medals may be on: this test starts with them off. Rolls back.
update public.platform_flags set enabled = false where key = 'medals';

insert into auth.users (id, email)
select ('7e450000-0000-4000-8000-00000000000' || n)::uuid, 'notif45-' || n || '@example.test' from generate_series(1, 4) n;
update public.profiles set first_name = v.name
  from (values ('1', 'Hafsa'), ('2', 'Aisha'), ('3', 'Bilal'), ('4', 'Maryam')) v(n, name)
 where id = ('7e450000-0000-4000-8000-00000000000' || v.n)::uuid;
insert into public.spaces (id, slug, name) values ('7e450000-0000-4000-8000-0000000000aa', 'notif45', 'NOTIF-4/5');
insert into public.space_settings (space_id, default_time_zone, use_member_time_zone)
values ('7e450000-0000-4000-8000-0000000000aa', 'Africa/Lagos', false);
insert into public.memberships (space_id, user_id, role)
select '7e450000-0000-4000-8000-0000000000aa', ('7e450000-0000-4000-8000-00000000000' || n)::uuid,
       (case n when 1 then 'owner' else 'member' end)::public.space_role
  from generate_series(1, 4) n;

create function pg_temp.u(n int) returns uuid language sql as $$ select ('7e450000-0000-4000-8000-00000000000' || n)::uuid $$;
create function pg_temp.sp() returns uuid language sql as $$ select '7e450000-0000-4000-8000-0000000000aa'::uuid $$;
create function pg_temp.at(p text) returns void language sql as $$ select set_config('wmt.test_now', p, true) $$;
create function pg_temp.notes(p_like text) returns setof public.notifications language sql as $$
  select * from public.notifications where user_id = pg_temp.u(1) and dedupe_key like p_like order by created_at, dedupe_key
$$;
create function pg_temp.cert(p_kind text, p_subject text, p_title text, p_detail text default null, p_at timestamptz default null)
returns uuid language sql as $$
  select private.issue_certificate(pg_temp.sp(), pg_temp.u(1), p_kind, p_subject, p_title, p_detail, p_at)
$$;
-- A post by Hafsa, and a reply on it by member n.
create function pg_temp.post(p_id int, p_kind text, p_author int default 1) returns uuid language sql as $$
  insert into public.community_posts (id, space_id, author_id, kind, body, anonymous)
  values (('7e450000-0000-4000-8000-0000000001' || lpad(p_id::text, 2, '0'))::uuid, pg_temp.sp(), pg_temp.u(p_author),
          p_kind, 'A post for NOTIF-5', p_kind in ('rant', 'dua'))
  returning id
$$;
create function pg_temp.reply(p_post int, p_by int) returns void language sql as $$
  insert into public.community_replies (id, post_id, author_id, body)
  values (gen_random_uuid(), ('7e450000-0000-4000-8000-0000000001' || lpad(p_post::text, 2, '0'))::uuid, pg_temp.u(p_by), 'With you')
$$;
create function pg_temp.post_id(p int) returns text language sql as $$ select '7e450000-0000-4000-8000-0000000001' || lpad(p::text, 2, '0') $$;
create function pg_temp.setting(p_topic text, p_on boolean) returns void language plpgsql as $$
begin
  execute 'insert into public.notification_settings (user_id, topic, enabled) values ($1, $2, $3)
           on conflict (user_id, topic) do update set enabled = excluded.enabled' using pg_temp.u(1), p_topic, p_on;
exception when undefined_table or undefined_column then null;
end $$;
-- Medals on for every Space: the platform switch (a Space can then turn its own off).
create function pg_temp.medals(p_on boolean) returns void language sql as $$
  update public.platform_flags set enabled = p_on where key = 'medals'
$$;

-- NOTIF-4: belts and medals --------------------------------------------------------------------------------------
select pg_temp.at('2027-03-10 11:00+00');   -- noon in Lagos
select pg_temp.cert('belt', 'yellow', 'Yellow belt', 'Reached with 1,000 XP');

select is((select title from pg_temp.notes('belt:%')), 'You''ve earned your Yellow belt 🎉',
  'NOTIF-4: a new belt sends one celebration with the belt''s name');
select is((select url || ' ' || urgent from pg_temp.notes('belt:%')), '/today false',
  'NOTIF-4: it opens Today, where the belt''s sheet waits, and it is not urgent');
select is((select send_after from pg_temp.notes('belt:%')), '2027-03-10 11:00+00'::timestamptz,
  'NOTIF-4: outside quiet hours it goes out straight away');

select pg_temp.cert('belt', 'yellow', 'Yellow belt', 'Reached with 1,000 XP');
select is((select count(*)::int from pg_temp.notes('belt:%')), 1, 'NOTIF-4: the same belt never celebrates twice');

select pg_temp.cert('streak', '30', '30 days in a row', 'Every day on track, 30 days running');
select is((select count(*)::int from pg_temp.notes('medal:%')), 0,
  'NOTIF-4: while medals are off (the medals flag, like VITE_MEDALS), a medal sends nothing');

select pg_temp.medals(true);
select pg_temp.cert('streak', '100', '100 days in a row', 'Every day on track, 100 days running');
select is((select title from pg_temp.notes('medal:streak:100')), 'New medal: 100-day streak',
  'NOTIF-4: with medals on, a medal sends "New medal: 100-day streak"');
select is((select url from pg_temp.notes('medal:streak:100')),
  '/you/medals/' || (select id from public.certificates where user_id = pg_temp.u(1) and kind = 'streak' and subject = '100'),
  'NOTIF-4: it opens that medal');
select pg_temp.cert('quran', 'juz-amma', 'Juz Amma memorised');
select is((select title from pg_temp.notes('medal:quran:%')), 'New medal: Juz Amma memorised',
  'NOTIF-4: any other certificate is a medal, named by its title');

select pg_temp.cert('belt', 'green', 'Green belt', 'Reached with 4,000 XP');
select is((select string_agg(title, ' | ') from public.notifications
            where user_id = pg_temp.u(1) and (dedupe_key like '%:green')), 'You''ve earned your Green belt 🎉',
  'NOTIF-4: with medals on, a belt is still one celebration, never a second "New medal"');

select pg_temp.cert('belt', 'blue', 'Blue belt', 'Reached in WMT before the new app');
select pg_temp.cert('streak', '365', '365 days in a row', 'Every day on track', '2027-03-01 12:00+00');
select is((select count(*)::int from public.notifications
            where user_id = pg_temp.u(1) and (dedupe_key like '%:blue' or dedupe_key like '%:365')), 0,
  'NOTIF-4: a belt carried from the old app, or a backdated certificate, sends nothing');

select pg_temp.at('2027-03-10 22:45+00');   -- 23:45 in Lagos, inside quiet hours
select pg_temp.cert('season', 'ramadan-1448', 'Ramadan 1448 season');
select is((select send_after from pg_temp.notes('medal:season:%')), '2027-03-11 04:00+00'::timestamptz,
  'NOTIF-4: during quiet hours it waits until 05:00 Lagos');

select pg_temp.at('2027-03-11 11:00+00');
select pg_temp.setting('belt', false);
select pg_temp.cert('belt', 'brown', 'Brown belt', 'Reached with 18,000 XP');
select is((select count(*)::int from pg_temp.notes('belt:belt:brown')), 0,
  'NOTIF-4: with belt notifications turned off in her settings, nothing is queued');
select pg_temp.setting('medal', false);
select pg_temp.cert('course', 'tajweed', 'Tajweed course');
select is((select count(*)::int from pg_temp.notes('medal:course:%')), 0,
  'NOTIF-4: medal notifications turn off on their own');

-- NOTIF-5: direct replies ----------------------------------------------------------------------------------------
select pg_temp.at('2027-03-12 10:00+00');
select pg_temp.post(1, 'rant');
select pg_temp.post(2, 'dua');
select pg_temp.reply(1, 2);

select is((select title from pg_temp.notes('reply:%')), 'Aisha replied to your rant',
  'NOTIF-5: a reply on her rant tells her who replied');
select is((select url || ' ' || urgent from pg_temp.notes('reply:%')), '/community/post/' || pg_temp.post_id(1) || ' false',
  'NOTIF-5: it opens the post, and it is not urgent');

select pg_temp.at('2027-03-12 10:20+00');
select pg_temp.reply(1, 2);
select pg_temp.reply(1, 3);
select pg_temp.at('2027-03-12 10:50+00');
select pg_temp.reply(1, 4);
select is((select count(*)::int || ' ' || min(title) from pg_temp.notes('reply:' || pg_temp.post_id(1) || ':%')),
  '1 Aisha and 2 others replied to your rant',
  'NOTIF-5: replies to one post within the hour are one notification, counting people, not replies');

select pg_temp.reply(2, 3);
select is((select title from pg_temp.notes('reply:' || pg_temp.post_id(2) || ':%')), 'Bilal replied to your du''a',
  'NOTIF-5: a reply on her du''a says du''a');

insert into public.community_reactions (post_id, user_id, reaction_day)
values (pg_temp.post_id(1)::uuid, pg_temp.u(3), '2027-03-12');
select pg_temp.post(3, 'rant', 2);
select pg_temp.post(4, 'wins');
select pg_temp.reply(4, 2);
select pg_temp.reply(1, 1);
select is((select count(*)::int from public.notifications where user_id = pg_temp.u(1) and dedupe_key like 'reply:%'), 2,
  'NOTIF-5: reactions, new posts, replies on a wins post and her own replies send nothing');

-- Once it has gone out, more replies within the hour wait; an hour after, a new one goes.
update public.notifications set push_status = 'sent', sent_at = '2027-03-12 10:55+00'
 where user_id = pg_temp.u(1) and dedupe_key like 'reply:' || pg_temp.post_id(1) || ':%';
select pg_temp.at('2027-03-12 10:58+00');
select pg_temp.reply(1, 3);
select is((select count(*)::int from pg_temp.notes('reply:' || pg_temp.post_id(1) || ':%')), 1,
  'NOTIF-5: a reply within the hour after it went out sends nothing more');
select pg_temp.at('2027-03-12 11:05+00');
select pg_temp.reply(1, 3);
select is((select string_agg(title, ' | ' order by dedupe_key) from pg_temp.notes('reply:' || pg_temp.post_id(1) || ':%')),
  'Aisha and 2 others replied to your rant | Bilal replied to your rant',
  'NOTIF-5: after the hour, the next reply is a new notification');

select pg_temp.at('2027-03-12 22:45+00');   -- 23:45 in Lagos
select pg_temp.post(5, 'rant');
select pg_temp.reply(5, 4);
select is((select send_after from pg_temp.notes('reply:' || pg_temp.post_id(5) || ':%')), '2027-03-13 04:00+00'::timestamptz,
  'NOTIF-5: during quiet hours it waits until 05:00 Lagos');
select pg_temp.at('2027-03-13 01:30+00');   -- 02:30, still held
select pg_temp.reply(5, 2);
select is((select count(*)::int || ' ' || min(title) from pg_temp.notes('reply:' || pg_temp.post_id(5) || ':%')),
  '1 Maryam and 1 other replied to your rant',
  'NOTIF-5: replies while it waits out quiet hours join it, so she gets one at 05:00, not one an hour');

insert into public.community_preferences (space_id, user_id, author_id, muted)
values (pg_temp.sp(), pg_temp.u(1), pg_temp.u(3), true);
select pg_temp.at('2027-03-13 12:00+00');
select pg_temp.post(6, 'rant');
select pg_temp.reply(6, 3);
select is((select count(*)::int from pg_temp.notes('reply:' || pg_temp.post_id(6) || ':%')), 0,
  'NOTIF-5: nothing for a reply from someone she has muted');

select pg_temp.setting('reply', false);
select pg_temp.reply(6, 2);
select is((select count(*)::int from pg_temp.notes('reply:' || pg_temp.post_id(6) || ':%')), 0,
  'NOTIF-5: with reply notifications turned off in her settings, nothing is queued');

-- The cap: NOTIF-4/5 count toward the 3 non-urgent notifications a member a day --------------------------------
select pg_temp.setting('belt', true);
insert into public.push_subscriptions (user_id, endpoint, p256dh, auth)
values (pg_temp.u(1), 'https://push.example.test/notif45', 'synthetic-key', 'synthetic-auth');
-- The claim takes only this test's notification: the staging restore dry run also has staging's own rows.
update public.notifications set push_status = 'off' where push_status in ('queued', 'sending');
insert into public.notifications (space_id, user_id, kind, title, body, dedupe_key, urgent, send_after, push_status, sent_at)
select pg_temp.sp(), pg_temp.u(1), 'system', 'Cap fixture', 'Sent earlier today', 'notif45-cap-' || n, false,
       ('2027-03-14 0' || (6 + n) || ':00+00')::timestamptz, 'sent', ('2027-03-14 0' || (6 + n) || ':00+00')::timestamptz
  from generate_series(1, 3) n;
select pg_temp.at('2027-03-14 11:00+00');
select pg_temp.cert('belt', 'black', 'Black belt', 'Reached with 36,000 XP');
create temp table notif45_claimed as select * from public.claim_notification_batch(50);
select is((select push_status from pg_temp.notes('belt:belt:black')), 'capped',
  'NOTIF-4/5 and the cap: after 3 non-urgent notifications today, her belt celebration is capped');

select * from finish();
rollback;
