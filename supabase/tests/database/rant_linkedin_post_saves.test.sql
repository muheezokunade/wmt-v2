-- RANT-LINKEDIN (#27, Reviewer 20 Dec): saved posts (own rows only, through toggle_post_save), the feed's 'all' filter,
-- and the card's new fields: belt and family name for named posts only, the newest reply, with an anonymous author's
-- own reply shown as "Anonymous". Synthetic data only; rolls back.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;
select plan(17);

insert into auth.users (id, email) values
  ('7a1e0000-0000-4000-8000-0000000000a1', 'rl-amina@example.test'),
  ('7a1e0000-0000-4000-8000-0000000000b1', 'rl-bilal@example.test'),
  ('7a1e0000-0000-4000-8000-0000000000c1', 'rl-outsider@example.test');
update public.profiles set first_name = 'Amina' where id = '7a1e0000-0000-4000-8000-0000000000a1';
update public.profiles set first_name = 'Bilal' where id = '7a1e0000-0000-4000-8000-0000000000b1';
insert into public.spaces (id, slug, name) values
  ('7a1e0000-0000-4000-8000-000000000001', 'rant-linkedin', 'RANT-LINKEDIN, disposable'),
  ('7a1e0000-0000-4000-8000-000000000002', 'rant-linkedin-other', 'Other, disposable');
insert into public.space_settings (space_id, default_time_zone, use_member_time_zone) values
  ('7a1e0000-0000-4000-8000-000000000001', 'UTC', false), ('7a1e0000-0000-4000-8000-000000000002', 'UTC', false);
insert into public.memberships (space_id, user_id, role) values
  ('7a1e0000-0000-4000-8000-000000000001', '7a1e0000-0000-4000-8000-0000000000a1', 'member'),
  ('7a1e0000-0000-4000-8000-000000000001', '7a1e0000-0000-4000-8000-0000000000b1', 'member'),
  ('7a1e0000-0000-4000-8000-000000000002', '7a1e0000-0000-4000-8000-0000000000c1', 'member');
insert into public.member_belts (space_id, user_id, belt, rank, xp_at) values
  ('7a1e0000-0000-4000-8000-000000000001', '7a1e0000-0000-4000-8000-0000000000a1', 'white', 0, 0),
  ('7a1e0000-0000-4000-8000-000000000001', '7a1e0000-0000-4000-8000-0000000000a1', 'yellow', 1, 1000);
insert into public.buddy_families (id, space_id, name) values ('7a1e0000-0000-4000-8000-000000000003', '7a1e0000-0000-4000-8000-000000000001', 'Al-Noor');
insert into public.buddy_family_members (space_id, family_id, user_id, joined_on) values
  ('7a1e0000-0000-4000-8000-000000000001', '7a1e0000-0000-4000-8000-000000000003', '7a1e0000-0000-4000-8000-0000000000a1', '2026-12-01');

create function pg_temp.act_as(p_user uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
end $$;

select set_config('wmt.test_now', '2026-12-20T08:00:00Z', true);
select pg_temp.act_as('7a1e0000-0000-4000-8000-0000000000a1');
-- A named win, then an anonymous rant (replied to by its own author), by Amina.
select public.create_community_post('7a1e0000-0000-4000-8000-000000000001', '7a1e0000-0000-4000-8000-000000000011', 'wins', 'Finished the Seerah', false, false);
select public.create_community_post('7a1e0000-0000-4000-8000-000000000001', '7a1e0000-0000-4000-8000-000000000012', 'rant', 'A hard week', true, false);
select public.reply_community_post('7a1e0000-0000-4000-8000-000000000012', '7a1e0000-0000-4000-8000-000000000013', null, 'Thank you all');
reset role;

select pg_temp.act_as('7a1e0000-0000-4000-8000-0000000000b1');
select public.reply_community_post('7a1e0000-0000-4000-8000-000000000011', '7a1e0000-0000-4000-8000-000000000014', null, 'MashaAllah!');

-- 'all' returns every kind; one kind still returns only that kind.
select is(jsonb_array_length(public.community_feed('7a1e0000-0000-4000-8000-000000000001', 'all', 1, null) -> 'posts'), 2,
  'RANT-LINKEDIN: the feed''s "all" holds the rant and the win');
select is(jsonb_array_length(public.community_feed('7a1e0000-0000-4000-8000-000000000001', 'wins', 1, null) -> 'posts'), 1,
  'RANT-LINKEDIN: one kind still means that kind only');

-- The card's new fields.
create temporary table rl_cards on commit drop as
  select c as card from jsonb_array_elements(public.community_feed('7a1e0000-0000-4000-8000-000000000001', 'all', 1, null) -> 'posts') c;
select is((select card ->> 'belt' from rl_cards where card ->> 'kind' = 'wins'), 'yellow', 'RANT-LINKEDIN: a named post shows its author''s top belt');
select is((select card ->> 'family_name' from rl_cards where card ->> 'kind' = 'wins'), 'Al-Noor', 'RANT-LINKEDIN: and their family');
select is((select card -> 'newest_reply' ->> 'author' || ': ' || (card -> 'newest_reply' ->> 'body') from rl_cards where card ->> 'kind' = 'wins'),
  'Bilal: MashaAllah!', 'RANT-LINKEDIN: the newest reply, with its author''s first name');
select ok((select card -> 'belt' = 'null'::jsonb and card -> 'family_name' = 'null'::jsonb from rl_cards where card ->> 'kind' = 'rant'),
  'RANT-LINKEDIN: an anonymous post carries no belt and no family name');
select is((select card -> 'newest_reply' ->> 'author' from rl_cards where card ->> 'kind' = 'rant'), 'Anonymous',
  'RANT-LINKEDIN: the anonymous author''s own reply shows as Anonymous');
select is((select card ->> 'saved' from rl_cards where card ->> 'kind' = 'wins'), 'false', 'RANT-LINKEDIN: not saved yet');

-- Saving.
select is(public.toggle_post_save('7a1e0000-0000-4000-8000-000000000011'), true, 'RANT-LINKEDIN: toggle saves and says so');
select is(public.community_post('7a1e0000-0000-4000-8000-000000000011') -> 'post' ->> 'saved', 'true', 'RANT-LINKEDIN: the card now says saved');
select is((select count(*)::int from public.post_saves), 1, 'RANT-LINKEDIN: Bilal sees his own save');
select is(jsonb_array_length(public.my_saved_posts('7a1e0000-0000-4000-8000-000000000001')), 1, 'RANT-LINKEDIN: it is in his saved posts');
select is(public.toggle_post_save('7a1e0000-0000-4000-8000-000000000011'), false, 'RANT-LINKEDIN: toggling again unsaves');
select is(jsonb_array_length(public.my_saved_posts('7a1e0000-0000-4000-8000-000000000001')), 0, 'RANT-LINKEDIN: and it leaves the list');
select public.toggle_post_save('7a1e0000-0000-4000-8000-000000000012');
reset role;

-- Own rows only, and no saving what you can't see.
select pg_temp.act_as('7a1e0000-0000-4000-8000-0000000000a1');
select is((select count(*)::int from public.post_saves), 0, 'RANT-LINKEDIN: Amina can''t see Bilal''s saves');
select throws_ok($$ insert into public.post_saves (user_id, post_id) values ('7a1e0000-0000-4000-8000-0000000000a1', '7a1e0000-0000-4000-8000-000000000011') $$,
  '42501', null, 'RANT-LINKEDIN: no direct writes, only through toggle_post_save');
reset role;
select pg_temp.act_as('7a1e0000-0000-4000-8000-0000000000c1');
select throws_ok($$ select public.toggle_post_save('7a1e0000-0000-4000-8000-000000000011') $$, 'P0002', 'post_not_found',
  'RANT-LINKEDIN: a post from another Space can''t be saved');
reset role;

select * from finish();
rollback;
