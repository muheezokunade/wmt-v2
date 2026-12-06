-- G-10 / NDPR: "Download my data" includes the member's own activity history, and never another member's rows.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;
select plan(6);

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000005a1', 'activity-owner@example.test'),
  ('00000000-0000-0000-0000-0000000005a2', 'activity-member@example.test');
insert into public.spaces (id, slug, name) values ('00000000-0000-0000-0000-0000000005b1', 'activity-fixture', 'Activity fixture');
insert into public.space_settings (space_id) values ('00000000-0000-0000-0000-0000000005b1');
insert into public.memberships (space_id, user_id, role) values
  ('00000000-0000-0000-0000-0000000005b1', '00000000-0000-0000-0000-0000000005a1', 'owner'),
  ('00000000-0000-0000-0000-0000000005b1', '00000000-0000-0000-0000-0000000005a2', 'member');

create temp table fixture_members as
  select space_id, user_id, row_number() over (order by user_id) as n
  from public.memberships where space_id = '00000000-0000-0000-0000-0000000005b1';
grant select on fixture_members to authenticated;

insert into public.day_results (space_id, user_id, day, status, tasks_total, tasks_done, pct)
  select space_id, user_id, date '2026-11-02', 'perfect', 3, 3, 100 from fixture_members;
insert into public.coin_ledger (space_id, user_id, amount, reason, key)
  select space_id, user_id, 2, 'day', 'day:2026-11-02' from fixture_members;
insert into public.xp_ledger (space_id, user_id, amount, reason, key)
  select space_id, user_id, 10, 'day', 'day:2026-11-02' from fixture_members;
insert into public.member_belts (space_id, user_id, belt, rank, xp_at)
  select space_id, user_id, 'yellow', 1, 1000 from fixture_members on conflict do nothing;
insert into public.certificates (space_id, user_id, kind, subject, title, code)
  select space_id, user_id, 'streak', '30', '30-day streak', 'WMT-ACTV-' || (array['AB', 'CD'])[n] from fixture_members;
insert into public.leave_days (space_id, user_id, day)
  select space_id, user_id, date '2026-11-20' from fixture_members;
insert into public.month_reviews (space_id, user_id, month, worked)
  select space_id, user_id, date '2026-11-01', 'Private review ' || n from fixture_members;
insert into public.pardon_requests (space_id, member_id, day, requested_by)
  select space_id, user_id, date '2026-11-03', user_id from fixture_members;
-- Each votes on the other's pardon.
insert into public.pardon_votes (request_id, space_id, reviewer_id, yes)
  select r.id, r.space_id, m.user_id, true
  from public.pardon_requests r join fixture_members m on m.space_id = r.space_id and m.user_id <> r.member_id;

create function pg_temp.export_as(p_user text) returns jsonb language plpgsql as $$
declare v jsonb;
begin
  perform set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated')::text, true);
  set local role authenticated;
  v := public.export_my_data();
  reset role;
  return v;
end $$;
select set_config('export.member', pg_temp.export_as('00000000-0000-0000-0000-0000000005a2')::text, true);
select set_config('export.owner', pg_temp.export_as('00000000-0000-0000-0000-0000000005a1')::text, true);

-- (table, the column that names whose row it is)
create temp table own_columns (tbl text, col text);
insert into own_columns values
  ('task_days', 'owner_id'), ('day_results', 'user_id'), ('miss_items', 'owner_id'), ('member_stats', 'user_id'),
  ('coin_ledger', 'user_id'), ('xp_ledger', 'user_id'), ('member_belts', 'user_id'), ('certificates', 'user_id'),
  ('leave_days', 'user_id'), ('pauses', 'user_id'), ('pardon_requests', 'member_id'), ('pardon_votes', 'reviewer_id'),
  ('comeback_plans', 'user_id'), ('support_plans', 'user_id'), ('month_reviews', 'user_id'), ('notifications', 'user_id'),
  ('covenant_acceptances', 'user_id'), ('onboarding', 'user_id'), ('membership_exits', 'user_id'),
  ('family_posts', 'author_id'), ('family_nudges', 'from_id'), ('community_posts', 'author_id'),
  ('community_replies', 'author_id'), ('community_reactions', 'user_id'), ('community_preferences', 'user_id'),
  ('quran_circle_members', 'user_id'), ('quran_attendance', 'user_id'), ('quran_recitations', 'member_id'),
  ('quran_peer_notes', 'sender_id'), ('extension_requests', 'user_id');

select is_empty($$
  select tbl from unnest(array['day_results', 'coin_ledger', 'xp_ledger', 'member_stats', 'member_belts', 'certificates',
    'leave_days', 'month_reviews', 'pardon_requests', 'pardon_votes', 'task_days', 'notifications']) as t(tbl)
  where jsonb_typeof(current_setting('export.member')::jsonb -> tbl) is distinct from 'array'
$$, 'the export has a section for each kind of activity');

select is_empty($$
  select tbl from unnest(array['day_results', 'coin_ledger', 'xp_ledger', 'member_stats', 'member_belts', 'certificates',
    'leave_days', 'month_reviews', 'pardon_requests', 'pardon_votes']) as t(tbl)
  where jsonb_array_length(current_setting('export.member')::jsonb -> tbl) < 1
$$, 'a member''s day results, coins, XP, belts, certificates, leave and pardons are in their export');

select is_empty($$
  select o.tbl, item ->> o.col from own_columns o
  cross join lateral jsonb_array_elements(coalesce(current_setting('export.member')::jsonb -> o.tbl, '[]')) as item
  where item ->> o.col is distinct from '00000000-0000-0000-0000-0000000005a2'
$$, 'a member''s export holds none of another member''s activity rows');

select is_empty($$
  select o.tbl, item ->> o.col from own_columns o
  cross join lateral jsonb_array_elements(coalesce(current_setting('export.owner')::jsonb -> o.tbl, '[]')) as item
  where item ->> o.col is distinct from '00000000-0000-0000-0000-0000000005a1'
$$, 'not even the Space owner''s export holds a member''s activity rows');

select is(current_setting('export.member')::jsonb -> 'month_reviews' -> 0 ->> 'worked', 'Private review 2',
  'the member gets their own month review text');

select is(
  (select count(*)::int from jsonb_array_elements(current_setting('export.member')::jsonb -> 'pardon_votes') v
   where v ->> 'request_id' = (select id::text from public.pardon_requests where member_id = '00000000-0000-0000-0000-0000000005a1')),
  1, 'votes the member cast are theirs to download; the owner''s pardon itself is not');

select * from finish();
rollback;
