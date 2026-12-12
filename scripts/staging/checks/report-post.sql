\set ON_ERROR_STOP on
begin;
\ir pick-member.sql
alter table check_member rename to check_author;
\set first_name :reporter_first_name
\ir pick-member.sql

select a.user_id as author_id, a.space_id, r.user_id as reporter_id,
       a.user_id <> r.user_id and a.space_id = r.space_id as distinct_members,
       gen_random_uuid() as post_id
from check_author a cross join check_member r \gset
\if :distinct_members
\else
do $$begin raise exception 'Choose two different synthetic staging members in the same Space.'; end$$;
\endif

select 'Staging check only · G-01 · ' || left(:'post_id', 8) as body \gset
select set_config('request.jwt.claims', json_build_object('sub', :'author_id', 'role', 'authenticated')::text, true) is not null as claims_set \gset
set local role authenticated;
select public.create_community_post(:'space_id', :'post_id', 'rant', :'body', true, false);

select set_config('request.jwt.claims', json_build_object('sub', :'reporter_id', 'role', 'authenticated')::text, true) is not null as claims_set \gset
select public.report_community_post(:'post_id', 'Staging moderation check');

reset role;
select exists (select 1 from public.community_reports where post_id = :'post_id'
  and reporter_id = :'reporter_id' and reviewed_at is null) as queued \gset
\if :queued
select 'Reported post: ' || :'body';
select 'Post ID: ' || :'post_id';
commit;
\else
do $$begin raise exception 'The staging post did not get a pending report.'; end$$;
\endif
