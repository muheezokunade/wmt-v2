-- HOURLY-LIMIT: 20 posts, 60 comments and 60 family messages an hour for each member. 1 owner, 2 admin, 3 moderator, 4 and 5 members in
-- one family; 4 is in a second group too.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;
select plan(18);
create function pg_temp.u(n integer) returns uuid language sql as $$ select ('43de0000-0000-4000-8000-0000000000' || lpad(n::text, 2, '0'))::uuid $$;
insert into auth.users (id, email) select pg_temp.u(n), 'limit-' || n || '@example.test' from generate_series(1, 6) n;
insert into public.spaces (id, slug, name) values (pg_temp.u(90), 'limit-a', 'A'), (pg_temp.u(91), 'limit-b', 'B');
insert into public.space_settings (space_id, module_community) values (pg_temp.u(90), true), (pg_temp.u(91), true) on conflict (space_id) do update set module_community = true;
insert into public.memberships (space_id, user_id, role)
select pg_temp.u(90), pg_temp.u(n), (array['owner', 'admin', 'moderator', 'member', 'member'])[n]::public.space_role from generate_series(1, 5) n;
insert into public.memberships (space_id, user_id, role) values (pg_temp.u(91), pg_temp.u(6), 'owner'), (pg_temp.u(91), pg_temp.u(4), 'member');
insert into public.buddy_families (id, space_id, name) values (pg_temp.u(80), pg_temp.u(90), 'Sabr');
insert into public.buddy_family_members (space_id, family_id, user_id, joined_on) select pg_temp.u(90), pg_temp.u(80), pg_temp.u(n), current_date - 9 from generate_series(3, 5) n;
create function pg_temp.be(n integer, p_aal text default 'aal1') returns void language plpgsql as $$
begin
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', pg_temp.u(n), 'role', 'authenticated', 'aal', p_aal)::text, true);
  set local role authenticated;
end $$;
create function pg_temp.id(n integer) returns uuid language sql as $$ select ('43de0000-0000-4000-9000-000000000' || lpad(n::text, 3, '0'))::uuid $$;
create function pg_temp.post(n integer, p_space integer default 90) returns void language sql as $$ select public.create_community_post(pg_temp.u(p_space), pg_temp.id(n), 'wins', 'Post ' || n, false, false, null) $$;
create function pg_temp.comment(n integer) returns void language sql as $$ select public.reply_community_post(pg_temp.id(1), pg_temp.id(n), null, 'Comment ' || n) $$;
grant execute on all functions in schema pg_temp to authenticated;

select pg_temp.be(4);
select lives_ok($$ select pg_temp.post(n) from generate_series(1, 20) n $$, 'twenty posts in an hour');
select throws_ok($$ select pg_temp.post(21) $$, 'P0001', 'too_many', 'the next is refused');
select lives_ok($$ select pg_temp.post(20) $$, 'sending the twentieth again is not: it was already saved');
select pg_temp.be(5);
select lives_ok($$ select public.create_community_post(pg_temp.u(90), pg_temp.id(200), 'rant', 'A rant', false, false, null) $$, 'someone else isn''t held back');
select pg_temp.be(4);
select throws_ok($$ select public.repost_community_post(pg_temp.id(200)) $$, 'P0001', 'too_many', 'a repost counts as a post');
select lives_ok($$ select pg_temp.post(300, 91) $$, 'another group has its own count');
select lives_ok($$ select pg_temp.comment(n) from generate_series(401, 460) n $$, 'sixty comments, though they can''t post');
select throws_ok($$ select pg_temp.comment(461) $$, 'P0001', 'too_many', 'the next is refused');
select lives_ok($$ select pg_temp.comment(460) $$, 'sending the sixtieth again is not');
select lives_ok($$ select public.post_family_message(pg_temp.u(90), 'Message ' || n) from generate_series(1, 60) n $$, 'sixty family messages');
select throws_ok($$ select public.post_family_message(pg_temp.u(90), 'One more') $$, 'P0001', 'too_many', 'the next is refused');
reset role;
insert into public.files (id, space_id, owner_id, kind, r2_key, mime, size_bytes, duration_seconds) values (pg_temp.u(30), pg_temp.u(90), pg_temp.u(4), 'post_voice_note', 'limit/30', 'audio/webm', 10, 9);
select pg_temp.be(4);
select throws_ok($$ select public.post_family_voice(pg_temp.u(90), pg_temp.u(30), '') $$, 'P0001', 'too_many', 'a voice note counts as a message');
reset role;
update public.community_posts set created_at = now() - interval '61 minutes' where id = pg_temp.id(1);
select pg_temp.be(4);
select lives_ok($$ select pg_temp.post(21) $$, 'an hour after the first, there is room for one');
select throws_ok($$ select pg_temp.post(22) $$, 'P0001', 'too_many', 'and only one');
-- No limit for who runs the group, with or without the second sign-in step.
select pg_temp.be(2);
select lives_ok($$ select pg_temp.post(n) from generate_series(501, 525) n $$, 'an admin has no limit');
select pg_temp.be(3);
select lives_ok($$ select public.post_family_message(pg_temp.u(90), 'Message ' || n) from generate_series(1, 65) n $$, 'nor has a moderator');
select pg_temp.be(1);
select lives_ok($$ select pg_temp.post(n) from generate_series(601, 625) n $$, 'nor the owner');
-- Nobody signed in: posts moved in, and the weekly question.
reset role;
select set_config('request.jwt.claims', '', true);
select lives_ok($$ insert into public.community_posts (id, space_id, author_id, kind, body, anonymous) select gen_random_uuid(), pg_temp.u(90), pg_temp.u(5), 'wins', 'Moved ' || n, false from generate_series(1, 30) n $$, 'posts moved in don''t count');
select * from finish();
rollback;
