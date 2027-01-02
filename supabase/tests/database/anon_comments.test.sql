-- ANON-COMMENTS: a comment without a name, and every place its writer could be given away.
-- 1 owner, 2 admin, 3 moderator, 4 Zubaydah (comments without her name), 5 wrote the posts, 6 another member, 7 in another group.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;
select plan(83);

create function pg_temp.u(n integer) returns uuid language sql immutable as $$ select ('a0c00000-0000-4000-8000-0000000000' || lpad(n::text, 2, '0'))::uuid $$;
insert into auth.users (id, email) select pg_temp.u(n), 'anon-comments-' || n || '@example.test' from generate_series(1, 7) n;
update public.profiles set first_name = (array['Olu', 'Ada', 'Modu', 'Zubaydah', 'Writer', 'Reader', 'Outside'])[right(id::text, 1)::int]
 where id in (select pg_temp.u(n) from generate_series(1, 7) n);
insert into public.spaces (id, slug, name) values (pg_temp.u(90), 'anon-comments-a', 'Anon A'), (pg_temp.u(91), 'anon-comments-b', 'Anon B');
insert into public.space_settings (space_id, module_community) values (pg_temp.u(90), true), (pg_temp.u(91), true)
  on conflict (space_id) do update set module_community = true;
insert into public.memberships (space_id, user_id, role)
select pg_temp.u(90), pg_temp.u(n), (array['owner', 'admin', 'moderator', 'member', 'member', 'member'])[n]::public.space_role from generate_series(1, 6) n;
insert into public.memberships (space_id, user_id, role) values (pg_temp.u(91), pg_temp.u(7), 'member');
insert into public.buddy_families (id, space_id, name) values (pg_temp.u(80), pg_temp.u(90), 'Sabr');
insert into public.buddy_family_members (space_id, family_id, user_id, joined_on) values (pg_temp.u(90), pg_temp.u(80), pg_temp.u(4), current_date - 9);
-- 10 a rant by name, 11 a rant without, 12 a win, 13 a rant muting is tried on, 14 a du'a.
insert into public.community_posts (id, space_id, author_id, kind, body, anonymous) values
  (pg_temp.u(10), pg_temp.u(90), pg_temp.u(5), 'rant', 'A rant by name', false),
  (pg_temp.u(11), pg_temp.u(90), pg_temp.u(5), 'rant', 'A rant without', true),
  (pg_temp.u(12), pg_temp.u(90), pg_temp.u(5), 'wins', 'A win', false),
  (pg_temp.u(13), pg_temp.u(90), pg_temp.u(5), 'rant', 'Another rant', false),
  (pg_temp.u(14), pg_temp.u(90), pg_temp.u(5), 'dua', 'A du''a', false);

create function pg_temp.be(n integer) returns void language plpgsql as $$
begin
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', pg_temp.u(n), 'role', 'authenticated', 'aal', 'aal2')::text, true);
  set local role authenticated;
end $$;
create function pg_temp.at(p text) returns void language sql as $$ select set_config('wmt.test_now', p, true) $$;
create function pg_temp.say(p_post integer, p_id integer, p_body text, p_nameless boolean, p_parent integer default null) returns void language sql as $$
  select public.reply_community_post(p_post => pg_temp.u(p_post), p_id => pg_temp.u(p_id), p_parent => pg_temp.u(p_parent), p_body => p_body, p_anonymous => p_nameless) $$;
create function pg_temp.comment(p_post integer, p_id integer) returns jsonb language sql as $$
  select r from jsonb_array_elements(public.community_post(pg_temp.u(p_post)) -> 'replies') r where r ->> 'id' = pg_temp.u(p_id)::text $$;
-- Everything this reader can be given about the posts and comments, in one text.
create function pg_temp.all_i_see() returns text language plpgsql as $$
declare v text := '';
begin
  v := v || (select string_agg(public.community_post(pg_temp.u(n))::text, ' ') from generate_series(10, 14) n);
  v := v || coalesce(public.community_feed(pg_temp.u(90), 'all', 1, pg_temp.u(99))::text, '');
  v := v || coalesce(public.my_saved_posts(pg_temp.u(90))::text, '');
  v := v || coalesce((select jsonb_agg(to_jsonb(n))::text from public.notifications n), '');
  v := v || coalesce((select jsonb_agg(to_jsonb(l))::text from public.audit_log l where l.space_id = pg_temp.u(90)), '');
  begin v := v || public.hidden_messages(pg_temp.u(90))::text; exception when insufficient_privilege then null; end;
  begin v := v || public.community_review_queue(pg_temp.u(90))::text; exception when insufficient_privilege then null; end;
  return v;
end $$;
create function pg_temp.given_away() returns boolean language sql as $$
  select x like '%Zubaydah%' or x like '%' || pg_temp.u(4) || '%' or x like '%Sabr%' from pg_temp.all_i_see() x $$;
-- Read past the rules.
create function pg_temp.row_of(p_id integer) returns text language sql security definer as $$
  select anonymous || ' ' || body from public.community_replies where id = pg_temp.u(p_id) $$;
create function pg_temp.told(p_post integer) returns text language sql security definer as $$
  select coalesce(string_agg(title, ' | ' order by title), 'nothing') from public.notifications
   where user_id = pg_temp.u(5) and url = '/community/post/' || pg_temp.u(p_post) $$;
grant execute on all functions in schema pg_temp to authenticated;

-- The function -------------------------------------------------------------------------------------------------------
select is((select count(*)::int from pg_proc where proname = 'reply_community_post'), 1, 'there is one reply_community_post, never two to choose from');
select ok(not has_function_privilege('anon', 'public.reply_community_post(uuid, uuid, uuid, text, boolean)', 'execute'), 'nobody signed out can comment');
select ok(not has_table_privilege('authenticated', 'public.community_replies', 'select')
  and not has_any_column_privilege('authenticated', 'public.community_replies', 'select')
  and not has_any_column_privilege('anon', 'public.community_replies', 'select'), 'and no one reads the comments'' table directly');

-- What she writes ----------------------------------------------------------------------------------------------------
select pg_temp.at('2027-03-12 10:00+00');
select pg_temp.be(4);
select pg_temp.say(10, 20, 'Without my name', true);
select pg_temp.say(12, 21, 'On a win, without my name', true);
select pg_temp.say(14, 22, 'Ameen, without my name', true);
select is(pg_temp.row_of(20), 'true Without my name', 'it is kept as one without a name');
select is(pg_temp.comment(10, 20), jsonb_build_object('id', pg_temp.u(20), 'parent_id', null, 'hidden', false, 'me', true, 'author', 'Anonymous', 'body', 'Without my name'),
  'she sees it as everyone does, and that it is hers');

-- Who reads it -------------------------------------------------------------------------------------------------------
create function pg_temp.seen() returns jsonb language sql as $$
  select jsonb_build_object('id', pg_temp.u(20), 'parent_id', null, 'hidden', false, 'me', false, 'author', 'Anonymous', 'body', 'Without my name') $$;
grant execute on function pg_temp.seen() to authenticated;
select pg_temp.be(6); select is(pg_temp.comment(10, 20), pg_temp.seen(), 'another member gets the words, "Anonymous" and nothing else');
select is(pg_temp.given_away(), false, 'nothing that member can read names her');
select pg_temp.be(5); select is(pg_temp.comment(10, 20), pg_temp.seen(), 'the post''s author gets the same');
select is(pg_temp.given_away(), false, 'nothing the author can read names her, notifications too');
select pg_temp.be(3); select is(pg_temp.comment(10, 20), pg_temp.seen(), 'so does a moderator');
select is(pg_temp.given_away(), false, 'nothing a moderator can read names her');
select pg_temp.be(2); select is(pg_temp.comment(10, 20), pg_temp.seen(), 'so does an admin');
select is(pg_temp.given_away(), false, 'nothing an admin can read names her');
select pg_temp.be(1); select is(pg_temp.comment(10, 20), pg_temp.seen(), 'so does the owner');
select is(pg_temp.given_away(), false, 'nothing the owner can read names her, the log too');
select is(public.community_post(pg_temp.u(12)) -> 'post' -> 'newest_reply', '{"author": "Anonymous", "body": "On a win, without my name"}'::jsonb,
  'on the card, the newest comment has no name either');
select pg_temp.be(7);
select throws_ok($$ select public.community_post(pg_temp.u(10)) $$, '42501', 'post_unavailable', 'someone in another group gets nothing');

-- An app from before -------------------------------------------------------------------------------------------------
select pg_temp.be(6);
select lives_ok($$ select public.reply_community_post(p_post => pg_temp.u(10), p_id => pg_temp.u(23), p_parent => pg_temp.u(20), p_body => 'From an older app') $$,
  'an app from before still comments');
select is(pg_temp.comment(10, 23) ->> 'author', 'Reader', 'by name, as it always has');
select is(pg_temp.comment(10, 23) ->> 'parent_id', pg_temp.u(20)::text, 'and can answer one without a name');

-- Sent again ---------------------------------------------------------------------------------------------------------
select pg_temp.say(12, 24, 'Sent by name', false);
select pg_temp.say(12, 24, 'Sent by name', true);
select is(pg_temp.row_of(24), 'true Sent by name', 'sent again without a name: the name comes off');
select pg_temp.say(12, 24, 'Sent by name', false);
select is(pg_temp.row_of(24), 'true Sent by name', 'and never goes back on');
select pg_temp.be(4);
select pg_temp.say(10, 23, 'Not mine', true);
select is(pg_temp.row_of(23), 'false From an older app', 'nobody takes the name off somebody else''s');

-- On a rant of its own (15), where the first send had already told the author.
reset role;
insert into public.community_posts (id, space_id, author_id, kind, body, anonymous) values (pg_temp.u(15), pg_temp.u(90), pg_temp.u(5), 'rant', 'One more rant', false);
select pg_temp.be(4);
select pg_temp.say(15, 25, 'Sent by name first', false);
select is(pg_temp.told(15), 'Zubaydah replied to your rant', 'the first send told the author who');
select pg_temp.say(15, 25, 'Sent by name first', true);
select is(pg_temp.told(15), 'Someone replied to your rant', 'sent again without a name, the notification loses it too');
select pg_temp.be(6);
select pg_temp.say(15, 26, 'Another, by name', false);
select is(pg_temp.told(15), 'Reader replied to your rant | Someone replied to your rant', 'and the next by name starts its own');

-- The same path on rants of their own, where what the author is told must not depend on who it was.
reset role;
insert into public.community_posts (id, space_id, author_id, kind, body, anonymous)
select pg_temp.u(n), pg_temp.u(90), pg_temp.u(5), 'rant', 'Rant ' || n, false from generate_series(16, 19) n;
insert into public.community_preferences (space_id, user_id, author_id, muted) values (pg_temp.u(90), pg_temp.u(5), pg_temp.u(6), true);
select pg_temp.be(6);
select pg_temp.say(16, 71, 'From somebody muted', false);
select is(pg_temp.told(16), 'nothing', 'by name from somebody muted: nothing');
select pg_temp.say(16, 71, 'From somebody muted', true);
select is(pg_temp.told(16), 'Someone replied to your rant', 'then without: it tells, as anyone''s does');
reset role;
delete from public.community_preferences where space_id = pg_temp.u(90) and user_id = pg_temp.u(5);
-- Zubaydah has a comment by name there too; Reader has one; then one of hers loses its name.
select pg_temp.be(4); select pg_temp.say(17, 72, 'By name, and it stays', false);
select pg_temp.be(6); select pg_temp.say(17, 73, 'Reader by name', false);
select pg_temp.be(4); select pg_temp.say(17, 74, 'By name by mistake', false); select pg_temp.say(17, 74, 'By name by mistake', true);
select is(pg_temp.told(17), 'Someone replied to your rant | Zubaydah and 1 other replied to your rant', 'the named comments'' own notification stays as it was');
-- Hers was the first and the only one of hers: who is left is named, and she is counted again when she comments by name.
select pg_temp.say(18, 75, 'First, by mistake', false);
select pg_temp.be(6); select pg_temp.say(18, 76, 'Reader by name', false);
select pg_temp.be(4); select pg_temp.say(18, 75, 'First, by mistake', true);
select is(pg_temp.told(18), 'Reader replied to your rant | Someone replied to your rant', 'she leaves the named one, and who is left is named');
select pg_temp.say(18, 77, 'Now by name', false);
select is(pg_temp.told(18), 'Reader and 1 other replied to your rant | Someone replied to your rant', 'and by name afterwards she is counted like anyone');
-- Nobody is told of one's own.
select pg_temp.be(5); select pg_temp.say(19, 78, 'The author', false); select pg_temp.say(19, 78, 'The author', true);
select is(pg_temp.told(19), 'nothing', 'the author''s own, sent again without a name, tells nobody');
select pg_temp.be(4);

-- Notifications ------------------------------------------------------------------------------------------------------
select is(pg_temp.told(14), 'Someone replied to your du''a', 'the author is told "Someone"');
select pg_temp.say(13, 30, 'By name first', false);
select is(pg_temp.told(13), 'Zubaydah replied to your rant', 'a comment by name says who');
select pg_temp.say(13, 31, 'Then without', true);
select is(pg_temp.told(13), 'Someone replied to your rant | Zubaydah replied to your rant', 'hers without a name right after is a notification of its own, not silence');
select pg_temp.be(6);
select is(pg_temp.given_away(), true, 'a comment by name does say who: the checks above would have seen her');
select pg_temp.say(13, 32, 'Somebody else, without', true);
select is(pg_temp.told(13), 'Someone replied to your rant | Zubaydah replied to your rant', 'a second one within the hour adds nothing and counts nobody');
select pg_temp.say(13, 33, 'Somebody else, by name', false);
select is(pg_temp.told(13), 'Someone replied to your rant | Zubaydah and 1 other replied to your rant', 'the named count is of named comments only');
reset role;
select is((select string_agg(distinct p.user_id::text, ' ' order by p.user_id::text) from private.reply_notification_people p
  join public.notifications n on n.id = p.notification_id where n.url = '/community/post/' || pg_temp.u(13)), pg_temp.u(4) || ' ' || pg_temp.u(6),
  'the named ones are counted');
select is((select count(*)::int from private.reply_notification_people p join public.notifications n on n.id = p.notification_id
  where n.title like 'Someone%' and n.url = '/community/post/' || pg_temp.u(13)), 0, 'who wrote one without a name is not kept with the notification');
update public.notifications set push_status = 'sent' where user_id = pg_temp.u(5);
select pg_temp.at('2027-03-12 11:30+00');
select pg_temp.be(4);
select pg_temp.say(13, 34, 'An hour later', true);
select is(pg_temp.told(13), 'Someone replied to your rant | Someone replied to your rant | Zubaydah and 1 other replied to your rant', 'after the hour the next one tells again');
reset role;
insert into public.community_preferences (space_id, user_id, author_id, muted) values (pg_temp.u(90), pg_temp.u(5), pg_temp.u(4), true);
select pg_temp.at('2027-03-12 14:00+00');
select pg_temp.be(4);
select pg_temp.say(14, 35, 'By name, muted', false);
select is(pg_temp.told(14), 'Someone replied to your du''a', 'muted: nothing for a comment by name');
select pg_temp.say(14, 36, 'Without, muted', true);
select is(pg_temp.told(14), 'Someone replied to your du''a | Someone replied to your du''a', 'without a name it still tells: silence would say who it was');
select pg_temp.be(5);
select pg_temp.say(10, 37, 'The author, without', true);
select is(pg_temp.told(10) like '%and%', false, 'the author''s own tells nobody');

-- Hiding one ---------------------------------------------------------------------------------------------------------
select pg_temp.be(2);
select lives_ok($$ select public.moderate_message('comment', pg_temp.u(20), 'hide') $$, 'an admin can hide one without a name');
select is((select x - 'hidden_at' from jsonb_array_elements(public.hidden_messages(pg_temp.u(90))) x where x ->> 'id' = pg_temp.u(20)::text),
  jsonb_build_object('what', 'comment', 'id', pg_temp.u(20), 'body', 'Without my name', 'author', null, 'anonymous', true, 'family', null, 'can_show', true),
  'the hidden list says "anonymous" and no name');
select pg_temp.be(6);
select is(pg_temp.comment(10, 20) ->> 'author', null, 'kept in its place for the answer under it, with no name');
select pg_temp.be(1);
select is((select string_agg(action || ' ' || actor_id, ' ') from public.audit_log where target_id = pg_temp.u(20)), 'community.comment_hidden ' || pg_temp.u(2),
  'the log has who hid it, and nobody else');
select pg_temp.be(4);
select is(public.delete_my_community_reply(pg_temp.u(21)), 'deleted', 'she can delete her own');
select pg_temp.be(1);
select is((select actor_id from public.audit_log where target_id = pg_temp.u(21)), null, 'and the log doesn''t say who did');

-- "Hide everything from the last day" --------------------------------------------------------------------------------
reset role;
insert into public.community_replies (id, post_id, author_id, body, anonymous)
select pg_temp.u(n), pg_temp.u(12), pg_temp.u(4), 'Comment ' || n, n >= 50 from generate_series(40, 58) n;
select pg_temp.be(2);
-- Her ten: 40 to 49. By name today too: 30, 35, 72 and 77.
select is((public.recent_posts(pg_temp.u(90), pg_temp.u(4)) ->> 'total')::int, 14, 'its number is of what she put her name to');
select public.hide_recent_posts(pg_temp.u(90), pg_temp.u(4));
reset role;
select is((select count(*)::int from public.community_replies where author_id = pg_temp.u(4) and not anonymous and hidden_at is null), 0, 'it hides those');
select is((select count(*)::int from public.community_replies where author_id = pg_temp.u(4) and anonymous and hidden_at is not null), 1,
  'and no others (one was hidden by hand)');
delete from public.community_replies where author_id = pg_temp.u(4) and not anonymous and id <> pg_temp.u(40);
select pg_temp.be(2);
select is((public.recent_posts(pg_temp.u(90), pg_temp.u(4)) ->> 'total')::int, 0, 'nine without a name are no reason to offer it');

-- Her own anonymous post, and her data ------------------------------------------------------------------------------
select pg_temp.be(5);
select pg_temp.say(11, 60, 'From an older app, under my own', false);
select pg_temp.be(6);
select is(pg_temp.comment(11, 60) ->> 'author', 'Anonymous', 'the author of an anonymous post stays anonymous under it, whatever the app sends');
select is(pg_temp.row_of(60), 'true From an older app, under my own', 'and it is kept as one without a name');
select is((select count(*)::int from jsonb_array_elements(public.export_my_data() -> 'community_replies') x where x ->> 'author_id' <> pg_temp.u(6)::text), 0,
  'a member''s download has only their own comments');
select is((select x ->> 'anonymous' from jsonb_array_elements(public.export_my_data() -> 'community_replies') x where x ->> 'id' = pg_temp.u(32)::text), 'true',
  'and says which had no name');

-- The first one left came in the same second as the next notification: sending again still works.
reset role;
delete from public.community_preferences where space_id = pg_temp.u(90);
insert into public.community_posts (id, space_id, author_id, kind, body, anonymous) values (pg_temp.u(68), pg_temp.u(90), pg_temp.u(5), 'rant', 'Same second', false);
select pg_temp.at('2027-03-19 10:00+00');
select pg_temp.be(4); select pg_temp.say(68, 92, 'By mistake', false);
reset role; update public.notifications set push_status = 'queued' where user_id = pg_temp.u(5) and dedupe_key like 'reply:' || pg_temp.u(68) || ':%';
select pg_temp.at('2027-03-19 11:10+00');
select pg_temp.be(6); select pg_temp.say(68, 93, 'Reader', false);
reset role; update public.notifications set push_status = 'sent' where user_id = pg_temp.u(5) and dedupe_key like 'reply:' || pg_temp.u(68) || ':%';
select pg_temp.be(1); select pg_temp.say(68, 94, 'Somebody', false);
select pg_temp.be(4);
select lives_ok($$ select pg_temp.say(68, 92, 'By mistake', true) $$, 'two notifications starting in one second: it can still lose its name');

-- The post's author has left: the name still comes off what they'd find if they came back.
reset role;
select pg_temp.be(6); select pg_temp.say(68, 95, 'Reader, by mistake', false);
reset role; update public.memberships set status = 'removed' where space_id = pg_temp.u(90) and user_id = pg_temp.u(5);
select pg_temp.be(6); select pg_temp.say(68, 93, 'Reader', true); select pg_temp.say(68, 95, 'Reader, by mistake', true);
reset role;
select is((select count(*)::integer from public.notifications n join private.reply_notification_people w on w.notification_id = n.id where n.dedupe_key like 'reply:' || pg_temp.u(68) || ':%' and w.user_id = pg_temp.u(6)), 0,
  'the author has left: a name still comes off');
update public.memberships set status = 'active' where space_id = pg_temp.u(90) and user_id = pg_temp.u(5);

-- Two worlds (Claude 9's check): the same things happen in both, and only who wrote the nameless comment differs, 4 or 6. What
-- the post's author, the owner, an admin, a moderator and another member can read must be the same, letter for letter.
-- Each world is taken back before the next, by the error that carries out what was seen.
reset role;
insert into auth.users (id, email) values (pg_temp.u(8), 'anon-comments-8@example.test');
update public.profiles set first_name = 'Bystander' where id = pg_temp.u(8);
insert into public.memberships (space_id, user_id, role) values (pg_temp.u(90), pg_temp.u(8), 'member');
create function pg_temp.seen_by_all(p_post integer) returns text language plpgsql as $$
declare v text := ''; n integer;
begin
  foreach n in array array[5, 1, 2, 3, 8] loop
    perform pg_temp.be(n);
    v := v || n || ': ' || public.community_post(pg_temp.u(p_post))::text || public.community_feed(pg_temp.u(90), 'all', 1, pg_temp.u(99))::text
      || coalesce((select string_agg(concat_ws('/', x.title, x.body, x.url, x.push_status, x.dedupe_key, x.created_at, x.read_at), ' ' order by x.dedupe_key) from public.notifications x), 'none')
      || coalesce((select string_agg(concat_ws('/', l.action, l.actor_id, l.target_id), ' ' order by l.action, l.target_id) from public.audit_log l where l.space_id = pg_temp.u(90)), 'none');
    if n in (1, 2, 3) then v := v || public.hidden_messages(pg_temp.u(90))::text; end if;
    if n in (1, 2) then v := v || (public.recent_posts(pg_temp.u(90), pg_temp.u(4)) - 'sets')::text || (public.recent_posts(pg_temp.u(90), pg_temp.u(6)) - 'sets')::text; end if;
  end loop;
  return v;
end $$;
create function pg_temp.world(p_case text, p_twice boolean, p_writer integer) returns text language plpgsql as $$
declare v_parent integer;
begin
  reset role;
  perform pg_temp.at('2027-03-20 10:00+00');
  insert into public.community_posts (id, space_id, author_id, kind, body, anonymous) values (pg_temp.u(61), pg_temp.u(90), pg_temp.u(5), case when p_case = 'a du''a' then 'dua' else 'rant' end, 'The post', false);
  if p_case = 'muted' then insert into public.community_preferences (space_id, user_id, author_id, muted) values (pg_temp.u(90), pg_temp.u(5), pg_temp.u(4), true); end if;
  if p_case = 'many in a day' then
    insert into public.community_replies (id, post_id, author_id, body) select pg_temp.u(n), pg_temp.u(12), pg_temp.u(4), 'One of many' from generate_series(80, 91) n;
  end if;
  if p_case in ('by name before', 'an hour between') then perform pg_temp.be(4); perform pg_temp.say(61, 62, 'By name', false); end if;
  if p_case in ('others around it', 'a reply') then perform pg_temp.be(8); perform pg_temp.say(61, 63, 'Bystander here', false); v_parent := case when p_case = 'a reply' then 63 end; end if;
  if p_twice then perform pg_temp.be(p_writer); perform pg_temp.say(61, 64, 'The nameless one', false, v_parent); end if;
  if p_case = 'others around it' then perform pg_temp.be(8); perform pg_temp.say(61, 65, 'Bystander again', false); end if;
  if p_case = 'an hour between' then perform pg_temp.at('2027-03-20 11:30+00'); end if;
  perform pg_temp.be(p_writer); perform pg_temp.say(61, 64, 'The nameless one', true, v_parent);
  if p_case in ('by name after', 'an hour between') then perform pg_temp.be(4); perform pg_temp.say(61, 66, 'By name', false); perform pg_temp.be(8); perform pg_temp.say(61, 67, 'Bystander last', false); end if;
  if p_case = 'hidden' then perform pg_temp.be(2); perform public.moderate_message('comment', pg_temp.u(64), 'hide'); end if;
  if p_case = 'many in a day' then perform pg_temp.be(2); perform public.hide_recent_posts(pg_temp.u(90), pg_temp.u(4)); end if;
  if p_case = 'deleted' then perform public.delete_my_community_reply(pg_temp.u(64)); end if;
  raise exception using errcode = 'P0099', message = pg_temp.seen_by_all(61);
exception when sqlstate 'P0099' then return sqlerrm;
end $$;
grant execute on all functions in schema pg_temp to authenticated;
create function pg_temp.same(p_case text, p_twice boolean) returns boolean language sql as $$
  select regexp_replace(pg_temp.world(p_case, p_twice, 4), '[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-(?!00000000)[0-9a-f]{12}', 'id', 'g')
       = regexp_replace(pg_temp.world(p_case, p_twice, 6), '[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-(?!00000000)[0-9a-f]{12}', 'id', 'g') $$;
select ok(pg_temp.world('by name after', true, 4) like '%The nameless one%Zubaydah and 1 other replied%', 'two worlds: what is compared has the comment and the author''s notifications in it');
select is(pg_temp.same(c, twice), true, 'two worlds, ' || c || case when twice then ', sent by name first' else '' end || ': nobody can tell who')
  from unnest(array['plain', 'by name before', 'by name after', 'others around it', 'an hour between', 'a reply', 'muted', 'many in a day', 'hidden', 'deleted', 'a du''a']) c,
       unnest(array[false, true]) twice;

select * from finish();
rollback;
