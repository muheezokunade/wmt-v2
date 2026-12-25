-- DELETE-MY-POST (810000): a member deletes their own post and their own comment; nobody else can, and the answer never
-- tells them who wrote it. Made-up people only; rolls back.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;
select plan(36);

create function pg_temp.u(p text) returns uuid language sql immutable as $$ select md5('delete-my-post:' || p)::uuid $$;
create function pg_temp.as_(p text) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', pg_temp.u(p), 'role', 'authenticated', 'aal', 'aal2')::text, true);
  execute 'set local role authenticated';
end $$;
create function pg_temp.err(p_sql text) returns text language plpgsql as $$
begin execute p_sql; return 'ok'; exception when others then return sqlstate || ' ' || sqlerrm; end $$;

-- a1 the author, b1 another member, c1 an admin, d1 in another group, e1 a paused member.
insert into auth.users (id, email) select pg_temp.u(x), 'dm-' || x || '@example.test' from unnest(array['a1','b1','c1','d1','e1']) x;
insert into public.spaces (id, slug, name) values (pg_temp.u('s1'), 'dm-one', 'Made-up one'), (pg_temp.u('s2'), 'dm-two', 'Made-up two');
insert into public.space_settings (space_id) values (pg_temp.u('s1')), (pg_temp.u('s2'));
insert into public.memberships (space_id, user_id, role) values
  (pg_temp.u('s1'), pg_temp.u('a1'), 'member'), (pg_temp.u('s1'), pg_temp.u('b1'), 'member'), (pg_temp.u('s1'), pg_temp.u('c1'), 'admin'),
  (pg_temp.u('s2'), pg_temp.u('d1'), 'member'), (pg_temp.u('s1'), pg_temp.u('e1'), 'member');
insert into public.pauses (space_id, user_id, start_day, end_day) values (pg_temp.u('s1'), pg_temp.u('e1'), current_date - 1, current_date + 5);
-- Four photos on one post, a voice note on another.
insert into public.files (id, space_id, owner_id, kind, mime, size_bytes, duration_seconds)
select pg_temp.u('f' || n), pg_temp.u('s1'), pg_temp.u('a1'), 'post_image', 'image/jpeg', 200, null from generate_series(1, 4) n;
insert into public.files (id, space_id, owner_id, kind, mime, size_bytes, duration_seconds)
values (pg_temp.u('f5'), pg_temp.u('s1'), pg_temp.u('a1'), 'post_voice_note', 'audio/webm', 200, 3);
-- p1 an unnamed rant with four photos; p2 a rant with a voice note; p3 reported, not decided; p4 hidden by an admin;
-- p5 b1's post (a1 comments on it); p6 e1's (paused) win; p7 a win to be deleted twice.
insert into public.community_posts (id, space_id, author_id, kind, body, anonymous, file_id, extra_file_ids, hidden_at) values
  (pg_temp.u('p1'), pg_temp.u('s1'), pg_temp.u('a1'), 'rant', 'A made-up rant', true, pg_temp.u('f1'), array[pg_temp.u('f2'), pg_temp.u('f3'), pg_temp.u('f4')], null),
  (pg_temp.u('p2'), pg_temp.u('s1'), pg_temp.u('a1'), 'rant', 'A made-up rant with a voice note', false, pg_temp.u('f5'), '{}', null),
  (pg_temp.u('p3'), pg_temp.u('s1'), pg_temp.u('a1'), 'rant', 'Reported', true, null, '{}', null),
  (pg_temp.u('p4'), pg_temp.u('s1'), pg_temp.u('a1'), 'rant', 'Hidden', false, null, '{}', now()),
  (pg_temp.u('p5'), pg_temp.u('s1'), pg_temp.u('b1'), 'wins', 'Someone else''s', false, null, '{}', null),
  (pg_temp.u('p6'), pg_temp.u('s1'), pg_temp.u('e1'), 'wins', 'Paused member''s', false, null, '{}', null),
  (pg_temp.u('p7'), pg_temp.u('s1'), pg_temp.u('a1'), 'wins', 'Twice', false, null, '{}', null);
insert into public.community_posts (id, space_id, author_id, kind, body, anonymous, repost_of) values (pg_temp.u('r1'), pg_temp.u('s1'), pg_temp.u('b1'), 'rant', 'A repost', false, pg_temp.u('p1'));
-- p8 a1's rant, reposted by b1 (r8); the repost is reported and not decided.
insert into public.community_posts (id, space_id, author_id, kind, body, anonymous, extra_file_ids) values (pg_temp.u('p8'), pg_temp.u('s1'), pg_temp.u('a1'), 'rant', 'Reposted, then reported', true, '{}');
insert into public.community_posts (id, space_id, author_id, kind, body, anonymous, repost_of) values (pg_temp.u('r8'), pg_temp.u('s1'), pg_temp.u('b1'), 'rant', 'A repost of it', false, pg_temp.u('p8'));
insert into public.community_reports (post_id, reporter_id, reason) values (pg_temp.u('r8'), pg_temp.u('e1'), 'A made-up reason on the repost');
insert into public.community_replies (id, post_id, author_id, parent_id, body) values
  (pg_temp.u('c1'), pg_temp.u('p1'), pg_temp.u('b1'), null, 'A comment on the rant'),
  (pg_temp.u('c2'), pg_temp.u('p5'), pg_temp.u('a1'), null, 'a1 on b1''s post'),
  (pg_temp.u('c3'), pg_temp.u('p5'), pg_temp.u('b1'), pg_temp.u('c2'), 'b1 answers a1');
insert into public.post_saves (user_id, post_id) values (pg_temp.u('b1'), pg_temp.u('p1')), (pg_temp.u('b1'), pg_temp.u('p3'));
insert into public.community_reports (post_id, reporter_id, reason) values (pg_temp.u('p3'), pg_temp.u('b1'), 'A made-up reason');
insert into public.notifications (space_id, user_id, kind, title, body, url, dedupe_key)
values (pg_temp.u('s1'), pg_temp.u('a1'), 'system', 'Someone replied', 'Tap to read the reply.', '/community/post/' || pg_temp.u('p1'), 'dm-test-1');

-- Nobody else, and the same answer as for a post that doesn't exist.
select pg_temp.as_('b1');
select is(pg_temp.err(format('select public.delete_my_community_post(%L)', pg_temp.u('p1'))), '42501 not_allowed', 'another member can''t delete an unnamed rant');
select is(pg_temp.err(format('select public.delete_my_community_post(%L)', pg_temp.u('p2'))), '42501 not_allowed', 'nor a named one');
select is(pg_temp.err(format('select public.delete_my_community_post(%L)', pg_temp.u('zz'))), '42501 not_allowed', 'the same answer as for a post that doesn''t exist');
select is(pg_temp.err(format('select public.delete_my_community_reply(%L)', pg_temp.u('c2'))), '42501 not_allowed', 'nor someone else''s comment');
reset role;
select pg_temp.as_('c1');
select is(pg_temp.err(format('select public.delete_my_community_post(%L)', pg_temp.u('p1'))), '42501 not_allowed', 'an admin can''t (they Hide instead)');
reset role;
select pg_temp.as_('d1');
select is(pg_temp.err(format('select public.delete_my_community_post(%L)', pg_temp.u('p1'))), '42501 not_allowed', 'someone in another group can''t');
reset role;
select pg_temp.as_('a1');
select is(pg_temp.err(format('select public.delete_my_community_post(%L)', pg_temp.u('p5'))), '42501 not_allowed', 'the author can''t delete someone else''s post');
reset role;
select is((select count(*)::int from public.community_posts where id in (pg_temp.u('p1'), pg_temp.u('p2'), pg_temp.u('p5'))), 3, 'and nothing was deleted');

-- The unnamed rant with four photos: gone for everyone, with its comment, save, repost and notification; files queued.
select pg_temp.as_('a1');
select is(public.delete_my_community_post(pg_temp.u('p1')), 'deleted', 'the author deletes their unnamed rant');
reset role;
select is((select count(*)::int from public.community_posts where id in (pg_temp.u('p1'), pg_temp.u('r1'))), 0, 'it and the repost of it are gone');
select is((select count(*)::int from public.community_replies where post_id = pg_temp.u('p1')), 0, 'its comments are gone');
select is((select count(*)::int from public.post_saves where post_id = pg_temp.u('p1')), 0, 'it leaves Saved');
select is((select count(*)::int from public.notifications where dedupe_key = 'dm-test-1'), 0, 'the notification that opened it is gone');
select is((select count(*)::int from public.files where id in (pg_temp.u('f1'), pg_temp.u('f2'), pg_temp.u('f3'), pg_temp.u('f4')) and retention_until <= now() and removed_at is not null), 4,
  'all four photos are in the file queue');
select ok((select count(*) from private.delete_expired_files(array[pg_temp.u('f1'), pg_temp.u('f2'), pg_temp.u('f3'), pg_temp.u('f4')])) = 4, 'and the queue really deletes them');

-- The voice note.
select pg_temp.as_('a1');
select is(public.delete_my_community_post(pg_temp.u('p2')), 'deleted', 'a rant with a voice note');
reset role;
select is((select count(*)::int from public.files where id = pg_temp.u('f5') and retention_until <= now()), 1, 'the voice note is queued too');

-- Reported, not decided: gone from every place now, kept for the review, then deleted when it's decided.
select pg_temp.as_('a1');
select is(public.delete_my_community_post(pg_temp.u('p3')), 'kept_for_review', 'a reported post is kept for the review');
reset role;
select pg_temp.as_('b1');
select is(pg_temp.err(format('select public.community_post(%L)', pg_temp.u('p3'))), '42501 post_unavailable', 'nobody can open it any more');
select is((select count(*)::int from public.post_saves where post_id = pg_temp.u('p3')), 0, 'and it left Saved');
reset role;
select is((select body from public.community_posts where id = pg_temp.u('p3')), 'Reported', 'the admins still have it to decide');
update public.community_reports set reviewed_at = now() where post_id = pg_temp.u('p3');
select is((select count(*)::int from public.community_posts where id = pg_temp.u('p3')), 0, 'once decided, it is deleted');

-- Hidden by an admin (decided): deleted at once.
select pg_temp.as_('a1');
select is(public.delete_my_community_post(pg_temp.u('p4')), 'deleted', 'a hidden post is deleted at once');
-- Twice in a row: the second time gets the "doesn't exist" answer.
select is(public.delete_my_community_post(pg_temp.u('p7')), 'deleted', 'the first time');
select is(pg_temp.err(format('select public.delete_my_community_post(%L)', pg_temp.u('p7'))), '42501 not_allowed', 'the second time finds nothing');
-- Their comment on someone else's post: deleted, and the answer to it stays, moved up.
select is(public.delete_my_community_reply(pg_temp.u('c2')), 'deleted', 'the author deletes their comment on someone else''s post');
reset role;
select is((select coalesce(parent_id::text, 'top') from public.community_replies where id = pg_temp.u('c3')), 'top', 'the reply to it stays, moved up');
-- A paused member deletes their own post.
select pg_temp.as_('e1');
select is(public.delete_my_community_post(pg_temp.u('p6')), 'deleted', 'a paused member can delete their own post');
reset role;


-- A report on a repost: the original's deletion waits for it, and nobody can open either meanwhile.
select pg_temp.as_('a1');
select is(public.delete_my_community_post(pg_temp.u('p8')), 'kept_for_review', 'a reported repost keeps the original for the review');
reset role;
select pg_temp.as_('b1');
select is(pg_temp.err(format('select public.community_post(%L)', pg_temp.u('p8'))) || ' / ' || pg_temp.err(format('select public.community_post(%L)', pg_temp.u('r8'))),
  '42501 post_unavailable / 42501 post_unavailable', 'nobody can open the original or the repost');
reset role;
select pg_temp.as_('c1');
select ok((public.community_review_queue(pg_temp.u('s1'))::text) like '%' || pg_temp.u('r8') || '%', 'the admins'' queue still has the reported repost');
select lives_ok(format('select public.moderate_message(''post'', %L, ''hide'')', pg_temp.u('r8')), 'an admin decides it by hiding it');
reset role;
select is((select count(*)::int from public.community_posts where id in (pg_temp.u('p8'), pg_temp.u('r8'))), 0, 'once decided, both are gone');
-- Undo after that decision: says the author deleted it, not a permission error.
select pg_temp.as_('c1');
select is(pg_temp.err(format('select public.moderate_message(''post'', %L, ''show'')', pg_temp.u('r8'))), 'P0002 deleted_by_author', 'Undo afterwards says its author deleted it');
reset role;

-- The log never carries the person: no actor, and no id of the author in the details.
select is((select count(*)::int from public.audit_log where action in ('community_post.deleted_by_author', 'community_post.deleted_with_original', 'community_reply.deleted_by_author') and actor_id is not null), 0,
  'no deletion row in the log has an actor');
select is((select count(*)::int from public.audit_log where action in ('community_post.deleted_by_author', 'community_reply.deleted_by_author')
             and (details::text like '%' || pg_temp.u('a1') || '%' or details::text like '%' || pg_temp.u('e1') || '%')), 0,
  'and no author''s id is in any of their details');

select * from finish();
rollback;
