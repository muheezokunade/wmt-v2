-- HIDE-ALL: hiding everything one person posted in the last 24 hours. 1 owner, 2 admin, 3 moderator, 4 posts too much, 5 somebody else,
-- 6 is the owner of another group, where 4 is a member too.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;
select plan(35);

create function pg_temp.u(n integer) returns uuid language sql as $$ select ('42de0000-0000-4000-8000-0000000000' || lpad(n::text, 2, '0'))::uuid $$;
insert into auth.users (id, email) select pg_temp.u(n), 'hideall-' || n || '@example.test' from generate_series(1, 6) n;
update public.profiles set first_name = 'All' || right(id::text, 1) where id in (select pg_temp.u(n) from generate_series(1, 6) n);
insert into public.spaces (id, slug, name) values (pg_temp.u(90), 'hideall-a', 'Hide A'), (pg_temp.u(91), 'hideall-b', 'Hide B');
insert into public.space_settings (space_id, module_community) values (pg_temp.u(90), true), (pg_temp.u(91), true)
  on conflict (space_id) do update set module_community = true;
insert into public.memberships (space_id, user_id, role)
select pg_temp.u(90), pg_temp.u(n), (array['owner', 'admin', 'moderator', 'member', 'member'])[n]::public.space_role from generate_series(1, 5) n;
insert into public.memberships (space_id, user_id, role) values (pg_temp.u(91), pg_temp.u(6), 'owner'), (pg_temp.u(91), pg_temp.u(4), 'member');
insert into public.buddy_families (id, space_id, name) values (pg_temp.u(80), pg_temp.u(90), 'Sabr');
insert into public.buddy_family_members (space_id, family_id, user_id, joined_on) values (pg_temp.u(90), pg_temp.u(80), pg_temp.u(4), current_date - 9);
insert into public.community_posts (id, space_id, author_id, kind, body, family_id, anonymous, created_at, hidden_at) values
  (pg_temp.u(10), pg_temp.u(90), pg_temp.u(4), 'wins', 'Today', null, false, now() - interval '1 hour', null),
  (pg_temp.u(11), pg_temp.u(90), pg_temp.u(4), 'rant', 'Today, anonymous', null, true, now() - interval '23 hours', null),
  (pg_temp.u(12), pg_temp.u(90), pg_temp.u(4), 'wins', 'Today, for the family', pg_temp.u(80), false, now(), null),
  (pg_temp.u(13), pg_temp.u(90), pg_temp.u(4), 'wins', 'Two days ago', null, false, now() - interval '2 days', null),
  (pg_temp.u(14), pg_temp.u(90), pg_temp.u(4), 'wins', 'Hidden before', null, false, now() - interval '2 hours', now() - interval '1 hour'),
  (pg_temp.u(15), pg_temp.u(90), pg_temp.u(5), 'wins', 'Somebody else', null, false, now(), null),
  (pg_temp.u(16), pg_temp.u(91), pg_temp.u(4), 'wins', 'In another group', null, false, now(), null);
insert into public.community_replies (id, post_id, author_id, body, created_at) values
  (pg_temp.u(20), pg_temp.u(15), pg_temp.u(4), 'A comment today', now()),
  (pg_temp.u(21), pg_temp.u(15), pg_temp.u(4), 'An old comment', now() - interval '3 days'),
  (pg_temp.u(22), pg_temp.u(15), pg_temp.u(5), 'Somebody else''s comment', now()),
  (pg_temp.u(23), pg_temp.u(16), pg_temp.u(4), 'In another group', now());
insert into public.community_replies (id, post_id, author_id, body) select pg_temp.u(n), pg_temp.u(15), pg_temp.u(4), 'Comment ' || n from generate_series(24, 30) n;
insert into public.family_posts (id, space_id, family_id, author_id, kind, body) values (pg_temp.u(40), pg_temp.u(90), pg_temp.u(80), pg_temp.u(4), 'text', 'Family chat');
insert into public.community_reports (post_id, reporter_id, reason, reviewed_at) values (pg_temp.u(10), pg_temp.u(5), 'Unkind', null), (pg_temp.u(11), pg_temp.u(5), 'Kept before', now() - interval '1 hour');

create function pg_temp.be(n integer, p_aal text default 'aal2') returns void language plpgsql as $$
begin
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', pg_temp.u(n), 'role', 'authenticated', 'aal', p_aal)::text, true);
  set local role authenticated;
end $$;
create function pg_temp.recent() returns text language sql as $$
  select (q ->> 'posts') || ' ' || (q ->> 'comments') || coalesce((select string_agg('; ' || (x ->> 'posts') || ' ' || (x ->> 'comments'), '') from jsonb_array_elements(q -> 'sets') x), '') from public.recent_posts(pg_temp.u(90), pg_temp.u(4)) q $$;
create function pg_temp.set_id() returns uuid language sql as $$ select (public.recent_posts(pg_temp.u(90), pg_temp.u(4)) -> 'sets' -> 0 ->> 'id')::uuid $$;
grant execute on all functions in schema pg_temp to authenticated;
-- What is hidden, read past the rules.
create function pg_temp.hidden() returns text language sql security definer as $$
  select coalesce(string_agg(right(id::text, 2), ' ' order by id), 'nothing') from (select id from public.community_posts where hidden_at is not null union all select id from public.community_replies where hidden_at is not null) x
    where id::text like '42de%' $$;

-- Who ---------------------------------------------------------------------------------------------------------------
select pg_temp.be(4);
select throws_ok($$ select public.recent_posts(pg_temp.u(90), pg_temp.u(5)) $$, '42501', 'not_allowed', 'a member can''t count somebody''s posts');
select throws_ok($$ select public.hide_recent_posts(pg_temp.u(90), pg_temp.u(5)) $$, '42501', 'not_allowed', 'or hide them');
select pg_temp.be(3);
select throws_ok($$ select public.hide_recent_posts(pg_temp.u(90), pg_temp.u(4)) $$, '42501', 'not_allowed', 'nor can a moderator');
select throws_ok($$ select public.recent_posts(pg_temp.u(90), pg_temp.u(4)) $$, '42501', 'not_allowed', 'or count them');
select pg_temp.be(6);
select throws_ok($$ select public.hide_recent_posts(pg_temp.u(90), pg_temp.u(4)) $$, '42501', 'not_allowed', 'nor the owner of another group');
select pg_temp.be(2, 'aal1');
select throws_ok($$ select public.hide_recent_posts(pg_temp.u(90), pg_temp.u(4)) $$, '42501', 'not_allowed', 'nor an admin without the second sign-in step');
select pg_temp.be(2);
select throws_ok($$ select public.hide_recent_posts(pg_temp.u(90), pg_temp.u(2)) $$, '42501', 'yourself', 'nobody does it to themselves');

-- One anonymous post says nothing about who wrote it ----------------------------------------------------------------------
reset role;
insert into public.community_posts (id, space_id, author_id, kind, body, anonymous) values (pg_temp.u(50), pg_temp.u(90), pg_temp.u(3), 'rant', 'Who wrote this?', true);
select pg_temp.be(1);
select is(public.recent_posts(pg_temp.u(90), pg_temp.u(3)), '{"posts": 0, "comments": 0, "sets": []}'::jsonb, 'someone who wrote one anonymous post');
select is(public.recent_posts(pg_temp.u(90), pg_temp.u(2)), public.recent_posts(pg_temp.u(90), pg_temp.u(3)), 'looks the same as someone who wrote nothing');
select throws_ok($$ select public.hide_recent_posts(pg_temp.u(90), pg_temp.u(3)) $$, '22023', 'too_few', 'trying to hide it is refused');
select throws_ok($$ select public.hide_recent_posts(pg_temp.u(90), pg_temp.u(2)) $$, '22023', 'too_few', 'in the same words as for nothing at all');
reset role;
insert into public.community_replies (id, post_id, author_id, body) select gen_random_uuid(), pg_temp.u(15), pg_temp.u(3), 'Named ' || n from generate_series(1, 8) n;
select pg_temp.be(1);
select is(public.recent_posts(pg_temp.u(90), pg_temp.u(3)) - 'sets', '{"posts": 0, "comments": 0}'::jsonb, 'nine still say nothing');
reset role;
insert into public.community_replies (id, post_id, author_id, body) values (gen_random_uuid(), pg_temp.u(15), pg_temp.u(3), 'Named 9');
select pg_temp.be(1);
select is(public.recent_posts(pg_temp.u(90), pg_temp.u(3)) - 'sets', '{"posts": 1, "comments": 9}'::jsonb, 'ten do');
select throws_ok($$ select private.flood(pg_temp.u(90), pg_temp.u(3)) $$, '42501', null, 'and the count behind it can''t be asked directly');
select pg_temp.be(2);

-- Hide --------------------------------------------------------------------------------------------------------------
select is(pg_temp.recent(), '3 8', 'an admin is told how many: not the old ones, one already hidden, or another group''s');
select lives_ok($$ select public.hide_recent_posts(pg_temp.u(90), pg_temp.u(4)) $$, 'and hides them');
select is(pg_temp.hidden(), '10 11 12 14 20 24 25 26 27 28 29 30', 'exactly those, and the one from before stays hidden');
select is(pg_temp.recent(), '0 0; 3 8', 'nothing is left, and the set can be undone');
reset role;
select is((select hidden_at from public.family_posts where id = pg_temp.u(40)), null, 'the family chat is left alone');
select is((select count(*)::integer from public.community_reports where post_id = pg_temp.u(10) and reviewed_at is null), 0, 'its report is settled');
select is((select count(*)::integer from public.audit_log where actor_id = pg_temp.u(2) and action in ('community.post_hidden', 'community.comment_hidden')), 11, 'one audit line for each');
select pg_temp.be(5);
select is((select count(*)::integer from jsonb_array_elements(public.community_feed(pg_temp.u(90), 'wins', 1, null) -> 'posts') p where p ->> 'body' like 'Today%'), 0, 'another member no longer sees them');
select pg_temp.be(4);
select is((select (p ->> 'hidden')::boolean from jsonb_array_elements(public.community_feed(pg_temp.u(90), 'wins', 1, null) -> 'posts') p where p ->> 'body' = 'Today'), true, 'whoever wrote them does, marked hidden');
select throws_ok($$ select public.show_recent_posts(pg_temp.u(90), pg_temp.u(4), gen_random_uuid()) $$, '42501', 'not_allowed', 'and can''t undo it');

-- Undo --------------------------------------------------------------------------------------------------------------
reset role;
-- One was shown and hidden again since, so its time is another.
update public.community_posts set hidden_at = now() + interval '1 second' where id = pg_temp.u(12);
select pg_temp.be(1);
select is(pg_temp.recent(), '0 0; 2 8', 'one hidden again since is no longer part of the set');
create temp table s as select pg_temp.set_id() as id;
select public.show_recent_posts(pg_temp.u(90), pg_temp.u(5), id) from s;
select is(pg_temp.hidden(), '10 11 12 14 20 24 25 26 27 28 29 30', 'the set of one person can''t be undone in another''s name');
select public.show_recent_posts(pg_temp.u(90), pg_temp.u(4), id) from s;
select is(pg_temp.hidden(), '12 14', 'undo brings back that set and nothing else');
select is(pg_temp.recent(), '2 8', 'and they can be hidden again');
reset role;
select is((select string_agg(right(post_id::text, 2), ' ') from public.community_reports where post_id in (pg_temp.u(10), pg_temp.u(11)) and reviewed_at is null), '10', 'the report it settled waits again, and one decided before doesn''t');
select is((select count(*)::integer from public.audit_log where actor_id = pg_temp.u(1) and action in ('community.post_shown', 'community.comment_shown')), 10, 'undoing is logged too');

-- An owner's posts: an admin can hide them, and the owner can't bring back their own.
insert into public.community_posts (id, space_id, author_id, kind, body, anonymous) select gen_random_uuid(), pg_temp.u(90), pg_temp.u(1), 'wins', 'From the owner', false from generate_series(1, 10);
select pg_temp.be(2);
select public.hide_recent_posts(pg_temp.u(90), pg_temp.u(1));
select pg_temp.be(1);
select throws_ok($$ select public.show_recent_posts(pg_temp.u(90), pg_temp.u(1), gen_random_uuid()) $$, '42501', 'yourself', 'nobody brings back their own');

-- 300 at once, and the queue's list --------------------------------------------------------------------------------------
reset role;
insert into public.community_posts (id, space_id, author_id, kind, body, anonymous) select gen_random_uuid(), pg_temp.u(90), pg_temp.u(4), 'wins', 'Flood ' || n, false from generate_series(1, 300) n;
select pg_temp.be(2);
select public.hide_recent_posts(pg_temp.u(90), pg_temp.u(4));
select matches(pg_temp.recent(), '^0 0; .*302 8', '300 more go in one press');
select is((select jsonb_array_length(q) from public.hidden_messages(pg_temp.u(90)) q), 50, 'the queue still lists 50');
select is((select count(*)::integer from jsonb_array_elements(public.hidden_messages(pg_temp.u(90))) x where x ->> 'body' in ('Hidden before', 'Today, for the family')), 2, 'with what was hidden one at a time still on it');
select is((select string_agg(coalesce(x ->> 'author', '-'), ',') from jsonb_array_elements(public.hidden_messages(pg_temp.u(90))) x where (x ->> 'anonymous')::boolean and x ->> 'author' is not null), null, 'and nobody''s name on an anonymous one');
select * from finish();
rollback;
