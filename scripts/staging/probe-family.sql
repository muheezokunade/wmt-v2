-- TEMPORARY (removed before review): why /community/family crashes for the WMT owner on staging.
-- Shapes and counts only: no names, messages or emails.
\set ON_ERROR_STOP on
begin;
select m.user_id as owner_id, m.space_id from public.memberships m join public.spaces s on s.id = m.space_id and s.slug = 'wmt'
 where m.role = 'owner' and m.status = 'active' limit 1 \gset
select set_config('request.jwt.claims', json_build_object('sub', :'owner_id', 'role', 'authenticated')::text, true) as c \gset
set local role authenticated;
\echo '1. active family rows for the owner (useMyFamily uses maybeSingle)'
select count(*) as rows, count(distinct family_id) as families from public.buddy_family_members
 where space_id = :'space_id' and user_id = :'owner_id' and left_on is null;
select family_id as fid from public.buddy_family_members where space_id = :'space_id' and user_id = :'owner_id' and left_on is null limit 1 \gset
\echo '2. the family'
select (archived_at is not null) as archived, length(name) as name_len from public.buddy_families where id = :'fid';
select count(*) as members, count(p.id) as with_profile, count(p.first_name) as with_first_name
  from public.buddy_family_members fm left join public.profiles p on p.id = fm.user_id where fm.family_id = :'fid' and fm.left_on is null;
select kind, count(*) as pairs, count(*) filter (where member_a = :'owner_id' or member_b = :'owner_id') as mine
  from public.buddy_pairs where family_id = :'fid' and ended_on is null group by kind;
\echo '3. family_space'
select jsonb_typeof(j) as t, jsonb_typeof(j -> 'members') as members_t, jsonb_array_length(coalesce(j -> 'members', '[]')) as n,
       jsonb_typeof(j -> 'week_pct') as week_t, j -> 'week_pct' as week_pct
  from (select public.family_space(:'space_id') as j) x;
select jsonb_typeof(m -> 'pct') as pct_t, jsonb_typeof(m -> 'quiet_days') as quiet_t, jsonb_typeof(m -> 'first_name') as name_t, count(*)
  from jsonb_array_elements((select public.family_space(:'space_id')) -> 'members') m group by 1, 2, 3;
\echo '4. the thread'
select p.kind, count(*) as posts, count(*) filter (where p.body is null) as null_body, count(p.voice_file_id) as voice,
       count(f.id) as voice_visible, count(*) filter (where p.author_id is null) as no_author, min(p.created_at)::date, max(p.created_at)::date
  from public.family_posts p left join public.files f on f.id = p.voice_file_id where p.family_id = :'fid' group by p.kind;
select count(*) filter (where f.duration_seconds is null) as voice_no_duration from public.family_posts p join public.files f on f.id = p.voice_file_id
 where p.family_id = :'fid';
rollback;
