begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;
select plan(18);

insert into auth.users (id,email) values
  ('00000000-0000-0000-0000-000000000041','author@example.test'),
  ('00000000-0000-0000-0000-000000000042','mod@example.test'),
  ('00000000-0000-0000-0000-000000000043','outsider@example.test');
insert into public.spaces (id,slug,name) values
  ('00000000-0000-0000-0000-000000000051','feed-test','Feed test');
insert into public.space_settings(space_id,default_time_zone,use_member_time_zone) values ('00000000-0000-0000-0000-000000000051','UTC',false);
insert into public.memberships(space_id,user_id,role) values
  ('00000000-0000-0000-0000-000000000051','00000000-0000-0000-0000-000000000041','member'),
  ('00000000-0000-0000-0000-000000000051','00000000-0000-0000-0000-000000000042','moderator');
insert into public.files(id,space_id,owner_id,kind,mime,size_bytes,duration_seconds) values
 ('00000000-0000-0000-0000-000000000071','00000000-0000-0000-0000-000000000051','00000000-0000-0000-0000-000000000041','post_image','image/jpeg',200,null),
 ('00000000-0000-0000-0000-000000000072','00000000-0000-0000-0000-000000000051','00000000-0000-0000-0000-000000000042','community_voice_note','audio/webm',200,2),
 ('00000000-0000-0000-0000-000000000073','00000000-0000-0000-0000-000000000051','00000000-0000-0000-0000-000000000041','post_voice_note','audio/webm',200,2);
select set_config('wmt.test_now','2026-12-04T08:00:00Z',true);
select set_config('request.jwt.claims','{"sub":"00000000-0000-0000-0000-000000000041","role":"authenticated"}',true);
set local role authenticated;
select public.create_community_post('00000000-0000-0000-0000-000000000051','00000000-0000-0000-0000-000000000061','rant','Private name',true,false,'00000000-0000-0000-0000-000000000071');
select public.create_community_post('00000000-0000-0000-0000-000000000051','00000000-0000-0000-0000-000000000062','dua','Pray for me',true,false);
select public.create_community_post('00000000-0000-0000-0000-000000000051','00000000-0000-0000-0000-000000000063','deeds','Check on a neighbour',false,false);
select public.reply_community_post('00000000-0000-0000-0000-000000000061','00000000-0000-0000-0000-000000000064',null,'Thank you');
select throws_ok($$ select public.create_community_post('00000000-0000-0000-0000-000000000051','00000000-0000-0000-0000-000000000065','rant','Wrong owner',true,false,'00000000-0000-0000-0000-000000000072') $$,
 '42501','attachment_unavailable','A poster cannot attach someone else’s voice note');
select throws_ok($$ select public.create_community_post('00000000-0000-0000-0000-000000000051','00000000-0000-0000-0000-000000000066','rant','Family audio',true,false,'00000000-0000-0000-0000-000000000073') $$,
 '42501','attachment_unavailable','A family recording cannot be attached to an anonymous Rant');
select is(public.community_post('00000000-0000-0000-0000-000000000061')->'post'->>'attachment','post_image','A viewer sees an attachment type');
select ok(not (public.community_post('00000000-0000-0000-0000-000000000061')->'post' ? 'file_id'),'The feed projection does not expose a files row ID');
select throws_ok($$ select public.community_review_queue('00000000-0000-0000-0000-000000000051') $$,
 '42501','moderator_required','Members cannot open the moderation queue');
select is(public.community_post('00000000-0000-0000-0000-000000000061')->'replies'->0->>'author','Anonymous','The original author does not reveal their name in a reply');
select is((public.community_feed('00000000-0000-0000-0000-000000000051','rant',1,null)->'posts'->0)->>'author',
 null,'Author name is absent from anonymous feed cards');

select set_config('request.jwt.claims','{"sub":"00000000-0000-0000-0000-000000000043","role":"authenticated"}',true);
select throws_ok($$ select public.community_post('00000000-0000-0000-0000-000000000061') $$,
 '42501','post_unavailable','A permalink cannot be opened from another Space');
select is(public.community_media('00000000-0000-0000-0000-000000000061'), null::jsonb, 'An outsider cannot request the attachment');
select set_config('request.jwt.claims','{"sub":"00000000-0000-0000-0000-000000000042","role":"authenticated"}',true);
select is(public.community_media('00000000-0000-0000-0000-000000000061')->>'mime','image/jpeg','A member can load bytes for a visible post');
select ok(not (public.community_media('00000000-0000-0000-0000-000000000061') ? 'owner_id'),'The Worker projection does not identify the anonymous file owner');
select public.report_community_post('00000000-0000-0000-0000-000000000061','Possible personal details');
select is(public.community_review_queue('00000000-0000-0000-0000-000000000051')->0->'reasons'->>0,
 'Possible personal details','A report reaches the moderator queue');
select is(public.community_review_queue('00000000-0000-0000-0000-000000000051')->0->>'author_id',
 '00000000-0000-0000-0000-000000000041','Moderators can identify the author of a reported anonymous post');
select public.moderate_community_post('00000000-0000-0000-0000-000000000061',true);
select throws_ok($$ select public.community_post('00000000-0000-0000-0000-000000000061') $$,
 '42501','post_unavailable','A hidden post is inaccessible from its permalink');
select is(public.community_media('00000000-0000-0000-0000-000000000061'), null::jsonb, 'The attachment stops serving when a post is hidden');

select public.react_community_post('00000000-0000-0000-0000-000000000062',true);
select public.react_community_post('00000000-0000-0000-0000-000000000062',true);
select set_config('wmt.test_now','2026-12-05T08:00:00Z',true);
select public.react_community_post('00000000-0000-0000-0000-000000000062',true);
select is(public.community_post('00000000-0000-0000-0000-000000000062')->'post'->>'reaction_count',
 '2','One person can pray again on a later day, but not count twice on the same day');
select public.react_community_post('00000000-0000-0000-0000-000000000063',true);
select public.react_community_post('00000000-0000-0000-0000-000000000063',true);
reset role;
select is((select count(*) from public.tasks where one_off and title='Check on a neighbour'),1::bigint,'A Good deed creates exactly one Today action');
select is((select count(*) from private.tasks_on('00000000-0000-0000-0000-000000000051','00000000-0000-0000-0000-000000000042','2026-12-06') where one_off),
 0::bigint,'The one-off action does not carry into tomorrow');

select * from finish();
rollback;
