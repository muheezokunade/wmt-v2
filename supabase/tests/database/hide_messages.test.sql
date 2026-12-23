-- HIDE: taking down a comment or a family message. 1 admin, 2 moderator, 3 writes the bad ones, 4 is in the same family,
-- 5 is in another family, 6 is the owner of another group.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;
select plan(58);

create function pg_temp.u(n integer) returns uuid language sql as $$ select ('41de0000-0000-4000-8000-0000000000' || lpad(n::text, 2, '0'))::uuid $$;
insert into auth.users (id, email) select pg_temp.u(n), 'hide-' || n || '@example.test' from generate_series(1, 6) n;
update public.profiles set first_name = 'Hide' || right(id::text, 1) where id in (select pg_temp.u(n) from generate_series(1, 6) n);
insert into public.spaces (id, slug, name) values (pg_temp.u(90), 'hide-a', 'Hide A'), (pg_temp.u(91), 'hide-b', 'Hide B');
insert into public.space_settings (space_id, module_community) values (pg_temp.u(90), true), (pg_temp.u(91), true)
  on conflict (space_id) do update set module_community = true;
insert into public.memberships (space_id, user_id, role)
select pg_temp.u(90), pg_temp.u(n), (array['admin', 'moderator', 'member', 'member', 'member'])[n]::public.space_role from generate_series(1, 5) n;
insert into public.memberships (space_id, user_id, role) values (pg_temp.u(91), pg_temp.u(6), 'owner');
insert into public.buddy_families (id, space_id, name) values (pg_temp.u(80), pg_temp.u(90), 'Sabr'), (pg_temp.u(81), pg_temp.u(90), 'Nur');
insert into public.buddy_family_members (space_id, family_id, user_id, joined_on) values
  (pg_temp.u(90), pg_temp.u(80), pg_temp.u(3), current_date - 9), (pg_temp.u(90), pg_temp.u(80), pg_temp.u(4), current_date - 9),
  (pg_temp.u(90), pg_temp.u(81), pg_temp.u(5), current_date - 9);
insert into public.community_posts (id, space_id, author_id, kind, body, family_id, anonymous) values
  (pg_temp.u(10), pg_temp.u(90), pg_temp.u(4), 'wins', 'A good post', null, false),
  (pg_temp.u(11), pg_temp.u(90), pg_temp.u(3), 'rant', 'A bad post', null, true),
  (pg_temp.u(12), pg_temp.u(90), pg_temp.u(3), 'wins', 'Only for the family', pg_temp.u(80), false);
insert into public.community_replies (id, post_id, author_id, parent_id, body, created_at) values
  (pg_temp.u(20), pg_temp.u(10), pg_temp.u(3), null, 'A bad comment', now() - interval '3 minutes'),
  (pg_temp.u(21), pg_temp.u(10), pg_temp.u(5), pg_temp.u(20), 'A reply to it', now() - interval '2 minutes'),
  (pg_temp.u(22), pg_temp.u(10), pg_temp.u(3), null, 'Another bad comment', now() - interval '1 minute');
insert into public.files (id, space_id, owner_id, kind, r2_key, mime, size_bytes, duration_seconds)
values (pg_temp.u(30), pg_temp.u(90), pg_temp.u(3), 'post_voice_note', 'hide/30', 'audio/webm', 10, 9);
insert into public.family_posts (id, space_id, family_id, author_id, kind, body, voice_file_id) values
  (pg_temp.u(40), pg_temp.u(90), pg_temp.u(80), pg_temp.u(3), 'text', 'A bad message', pg_temp.u(30)),
  (pg_temp.u(41), pg_temp.u(90), pg_temp.u(80), pg_temp.u(4), 'text', 'A good message', null);

create function pg_temp.be(n integer, p_aal text default 'aal2') returns void language plpgsql as $$
begin
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', pg_temp.u(n), 'role', 'authenticated', 'aal', p_aal)::text, true);
  set local role authenticated;
end $$;
create function pg_temp.comments() returns text language sql as $$
  select string_agg(coalesce(r ->> 'author', '-') || ':' || coalesce(r ->> 'body', '-') || case when (r ->> 'hidden')::boolean then '*' else '' end, ', ' order by n)
    from jsonb_array_elements(public.community_post(pg_temp.u(10)) -> 'replies') with ordinality x(r, n) $$;
create function pg_temp.queue() returns text language sql as $$
  select coalesce(string_agg((r ->> 'what') || ':' || (r ->> 'body') || coalesce(':' || (r ->> 'family'), ''), ', ' order by r ->> 'what'), 'nothing') from jsonb_array_elements(public.community_review_queue(pg_temp.u(90))) r $$;
create function pg_temp.hidden() returns text language sql as $$
  select coalesce(string_agg((r ->> 'what') || ':' || (r ->> 'body') || ':' || (r ->> 'can_show'), ', ' order by r ->> 'what', r ->> 'body'), 'nothing') from jsonb_array_elements(public.hidden_messages(pg_temp.u(90))) r $$;
grant execute on all functions in schema pg_temp to authenticated;

-- A comment ---------------------------------------------------------------------------------------------------------
select pg_temp.be(4);
select throws_ok($$ select public.moderate_message('comment', pg_temp.u(20), 'hide') $$, '42501', 'moderator_required', 'a member can''t hide a comment');
select is((public.community_post(pg_temp.u(10)) -> 'post' ->> 'can_hide')::boolean, false, 'and isn''t offered it');
select pg_temp.be(6);
select throws_ok($$ select public.moderate_message('comment', pg_temp.u(20), 'hide') $$, '42501', 'moderator_required', 'nor can the owner of another group');
select pg_temp.be(1, 'aal1');
select throws_ok($$ select public.moderate_message('comment', pg_temp.u(20), 'hide') $$, '42501', 'moderator_required', 'nor an admin without the second sign-in step');
select pg_temp.be(2);
select is((public.community_post(pg_temp.u(10)) -> 'post' ->> 'can_hide')::boolean, true, 'a moderator is offered it');
select lives_ok($$ select public.moderate_message('comment', pg_temp.u(20), 'hide'), public.moderate_message('comment', pg_temp.u(22), 'hide') $$, 'and can hide a comment');
select pg_temp.be(5);
select is(pg_temp.comments(), '-:-*, Hide5:A reply to it', 'others don''t see it, and whoever replied keeps their reply');
select is(public.community_post(pg_temp.u(10)) -> 'post' ->> 'reply_count', '1', 'nor is it counted');
select is(public.community_post(pg_temp.u(10)) -> 'post' -> 'newest_reply' ->> 'body', 'A reply to it', 'nor is it the newest one');
select pg_temp.be(3);
select is(pg_temp.comments(), 'Hide3:A bad comment*, Hide5:A reply to it, Hide3:Another bad comment*', 'whoever wrote it still sees it, marked as hidden');
select pg_temp.be(1);
select is(pg_temp.hidden(), 'comment:A bad comment:true, comment:Another bad comment:true', 'an admin sees what was hidden');
select public.moderate_message('comment', pg_temp.u(20), 'show');
select pg_temp.be(5);
select is(pg_temp.comments(), 'Hide3:A bad comment, Hide5:A reply to it', 'and can put it back');

-- A post ------------------------------------------------------------------------------------------------------------
select public.report_community_post(pg_temp.u(11), 'Not kind');
select pg_temp.be(2);
select is(pg_temp.queue(), 'post:A bad post', 'a reported post waits');
select public.moderate_message('post', pg_temp.u(11), 'hide');
select is(pg_temp.queue(), 'nothing', 'until it is hidden');
select throws_ok($$ select public.community_post(pg_temp.u(11)) $$, '42501', 'post_unavailable', 'then it can''t be opened');
select pg_temp.be(3);
select is(public.community_post(pg_temp.u(11)) -> 'post' ->> 'hidden', 'true', 'except by whoever wrote it, who is told');
select is((select count(*)::integer from jsonb_array_elements(public.community_feed(pg_temp.u(90), 'rant', 1, null) -> 'posts')), 1, 'and finds it in the feed');
select pg_temp.be(4);
select is((select count(*)::integer from jsonb_array_elements(public.community_feed(pg_temp.u(90), 'rant', 1, null) -> 'posts')), 0, 'where nobody else does');
select pg_temp.be(2);
select public.moderate_message('post', pg_temp.u(11), 'show');
select is(pg_temp.queue(), 'post:A bad post', 'put back, its report waits again');
select public.moderate_community_post(pg_temp.u(11), false);
select is(pg_temp.queue(), 'nothing', 'and Keep post still settles it, from an app that is still open');

-- A family message --------------------------------------------------------------------------------------------------
select throws_ok($$ select public.moderate_message('family', pg_temp.u(40), 'hide') $$, '42501', 'moderator_required', 'a moderator can''t hide a family message nobody reported');
select throws_ok($$ select public.moderate_message('post', pg_temp.u(12), 'hide') $$, '42501', 'moderator_required', 'nor a post only that family sees');
select throws_ok($$ select public.moderate_community_post(pg_temp.u(12), true) $$, '42501', 'moderator_required', 'by either way in');
select is((select count(*)::integer from public.family_posts), 0, 'nor read the family''s chat');
select throws_ok($$ select public.report_family_message(pg_temp.u(40), 'I want to see it') $$, '42501', 'message_unavailable', 'nor report it themself');
select pg_temp.be(5);
select throws_ok($$ select public.report_family_message(pg_temp.u(40), 'Not mine') $$, '42501', 'message_unavailable', 'nor can someone in another family');
select pg_temp.be(3);
select throws_ok($$ select public.report_family_message(pg_temp.u(40), 'Mine') $$, '42501', 'message_unavailable', 'nobody reports their own');
select pg_temp.be(4);
select lives_ok($$ select public.report_family_message(pg_temp.u(40), 'Unkind words') $$, 'someone in the family can report it');
select throws_ok($$ select * from public.family_reports $$, '42501', null, 'nobody reads the reports themselves');
select pg_temp.be(2);
select is(pg_temp.queue(), 'family:A bad message:Sabr', 'then the moderator sees that one message');
select is((select count(*)::integer from public.family_posts), 0, 'and still not the chat');
select is((select count(*)::integer from public.files where id = pg_temp.u(30)), 1, 'they can hear its voice note');
select lives_ok($$ select public.moderate_message('family', pg_temp.u(40), 'hide') $$, 'and hide it');
select is((select count(*)::integer from public.files where id = pg_temp.u(30)), 0, 'after which the note is closed to them again');
select pg_temp.be(4);
select is((select string_agg(body, ', ') from public.family_posts), 'A good message', 'the family no longer sees it');
select is((select count(*)::integer from public.files where id = pg_temp.u(30)), 0, 'or hears it');
select pg_temp.be(3);
select is((select string_agg(body || case when hidden_at is null then '' else '*' end, ', ' order by body) from public.family_posts), 'A bad message*, A good message', 'whoever wrote it does, marked as hidden');
select pg_temp.be(1);
select lives_ok($$ select public.moderate_message('family', pg_temp.u(41), 'hide') $$, 'an admin needs no report');
select pg_temp.be(2);
select is(pg_temp.hidden(), 'comment:Another bad comment:true, family:A bad message:true', 'a moderator''s list has only the family message somebody reported');

-- Their own, and the record -----------------------------------------------------------------------------------------
reset role;
update public.memberships set role = 'moderator' where user_id = pg_temp.u(3);
select pg_temp.be(3);
select throws_ok($$ select public.moderate_message('comment', pg_temp.u(22), 'show') $$, '42501', 'own_message', 'a moderator can''t bring back their own hidden comment');
select is(pg_temp.hidden(), 'comment:Another bad comment:false, family:A bad message:false', 'and isn''t offered it');
-- An unkind member ---------------------------------------------------------------------------------------------------
select throws_ok($$ select public.moderate_message('post', pg_temp.u(11), 'keep') $$, '42501', 'own_message', 'a moderator can''t settle a report about their own post');
select throws_ok($$ select public.moderate_community_post(pg_temp.u(11), false) $$, '42501', 'own_message', 'by either way in');
select pg_temp.be(5);
select throws_ok($$ select public.report_family_message(gen_random_uuid(), 'A guess') $$, '42501', 'message_unavailable', 'a guessed id says the same as someone else''s, so it gives nothing away');
select throws_ok($$ select public.moderate_message('family', gen_random_uuid(), 'hide') $$, '42501', 'moderator_required', 'and so does trying to hide one');
select pg_temp.be(4);
select lives_ok($$ select public.report_community_post(pg_temp.u(10), 'Again ' || n) from generate_series(1, 50) n $$, 'one person reporting one post fifty times');
select pg_temp.be(2);
select is((select jsonb_array_length(r -> 'reasons') from jsonb_array_elements(public.community_review_queue(pg_temp.u(90))) r where r ->> 'id' = pg_temp.u(10)::text), 1, 'is one report');
reset role;
insert into public.family_posts (id, space_id, family_id, author_id, kind, body) values (pg_temp.u(42), pg_temp.u(90), pg_temp.u(80), pg_temp.u(3), 'text', 'Straight after');
select pg_temp.be(4);
select public.report_family_message(pg_temp.u(42), 'Then I leave');
reset role;
update public.buddy_family_members set left_on = current_date - 1 where user_id = pg_temp.u(4);
select pg_temp.be(4);
select is((select count(*)::integer from public.family_posts), 0, 'someone who left the family no longer reads it');
select throws_ok($$ select public.report_family_message(pg_temp.u(42), 'From outside') $$, '42501', 'message_unavailable', 'or reports anything in it');
select pg_temp.be(2);
select is(pg_temp.queue(), 'family:Straight after:Sabr, post:A good post', 'but what they reported still waits');
select public.moderate_message('family', pg_temp.u(42), 'hide');
select pg_temp.be(3);
select public.moderate_message('post', pg_temp.u(11), 'hide');
reset role;
update public.memberships set role = 'member' where user_id = pg_temp.u(3);
select pg_temp.be(3);
select lives_ok($$ select public.repost_community_post(pg_temp.u(11)) $$, 'reposting your own hidden post');
select pg_temp.be(5);
select is((select count(*)::integer from jsonb_array_elements(public.community_feed(pg_temp.u(90), 'rant', 1, null) -> 'posts')), 0, 'doesn''t bring it back for anyone');
reset role;
insert into public.community_posts (id, space_id, author_id, kind, body, anonymous)
select ('41de0000-0000-4000-8000-0000000001' || lpad(n::text, 2, '0'))::uuid, pg_temp.u(90), pg_temp.u(3), 'wins', 'Many ' || n, false from generate_series(1, 60) n;
select pg_temp.be(5);
select public.report_community_post('41de0000-0000-4000-8000-000000000101', 'The one that matters');
reset role;
update public.community_reports set reported_at = now() - interval '1 hour' where reason = 'The one that matters';
select pg_temp.be(4);
select public.report_community_post(('41de0000-0000-4000-8000-0000000001' || lpad(n::text, 2, '0'))::uuid, 'Spite') from generate_series(2, 60) n;
select pg_temp.be(2);
select is((select jsonb_array_length(q) || ' ' || (q::text like '%The one that matters%') from public.community_review_queue(pg_temp.u(90)) q), '50 true', 'one person reporting 59 things can''t bury someone else''s report');
select public.moderate_message('post', '41de0000-0000-4000-8000-000000000101', 'keep');
select pg_temp.be(5);
select throws_ok($$ select public.report_community_post('41de0000-0000-4000-8000-000000000101', 'Again') $$, '22023', 'already_reviewed', 'reporting again what somebody kept says so');
reset role;
insert into public.family_reports (message_id, reporter_id, reason, reviewed_at) values (pg_temp.u(41), pg_temp.u(5), 'Before', now());
update public.family_posts set hidden_at = null, family_id = pg_temp.u(81) where id = pg_temp.u(41);
select pg_temp.be(5);
select throws_ok($$ select public.report_family_message(pg_temp.u(41), 'Again') $$, '22023', 'already_reviewed', 'a family message too');
reset role;
select is((select string_agg(distinct a.action, ', ' order by a.action) from public.audit_log a where a.space_id = pg_temp.u(90) and a.action ~ '^(community|family)\.'),
  'community.comment_hidden, community.comment_shown, community.post_hidden, community.post_shown, community.report_reviewed, family.message_hidden', 'each step says who, what and when');
select is((select count(*)::integer from public.community_replies where post_id = pg_temp.u(10)) + (select count(*)::integer from public.family_posts where space_id = pg_temp.u(90)), 6, 'and nothing was deleted');
select ok(not has_function_privilege('anon', 'public.moderate_message(text,uuid,text)', 'execute') and not has_function_privilege('anon', 'public.hidden_messages(uuid)', 'execute')
  and not has_function_privilege('anon', 'public.report_family_message(uuid,text)', 'execute') and not has_function_privilege('authenticated', 'private.may_hide(uuid,uuid,boolean)', 'execute'), 'a visitor can call none of it');
select * from finish();
rollback;
