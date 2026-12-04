-- D-18 (Dec-40): sharing a journal entry with any of family, buddy, mentor; private by default.
-- u1 writes; f is in her family; b is her buddy (also in the family); m mentors her on a support
-- plan (not in the family); a is an admin; x is another member. Done when: an entry shared with the
-- buddy only is seen by the buddy and nobody else; a private one by nobody else. Own rows only.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;

select plan(15);

select set_config('wmt.test_now', '2027-03-10 19:00+00', true);
insert into auth.users (id, email) values
  ('d1800000-0000-4000-8000-0000000000e1', 'd18-u1@example.test'),
  ('d1800000-0000-4000-8000-0000000000e2', 'd18-f@example.test'),
  ('d1800000-0000-4000-8000-0000000000e3', 'd18-b@example.test'),
  ('d1800000-0000-4000-8000-0000000000e4', 'd18-m@example.test'),
  ('d1800000-0000-4000-8000-0000000000ea', 'd18-a@example.test'),
  ('d1800000-0000-4000-8000-0000000000ef', 'd18-x@example.test');
insert into public.spaces (id, slug, name) values ('d1800000-0000-4000-8000-0000000000a1', 'd18-journal', 'Journal');
insert into public.space_settings (space_id) values ('d1800000-0000-4000-8000-0000000000a1');
insert into public.memberships (space_id, user_id, role)
select 'd1800000-0000-4000-8000-0000000000a1', u, case when u = 'd1800000-0000-4000-8000-0000000000ea'::uuid then 'admin' else 'member' end::public.space_role
  from unnest(array['d1800000-0000-4000-8000-0000000000e1', 'd1800000-0000-4000-8000-0000000000e2', 'd1800000-0000-4000-8000-0000000000e3',
                    'd1800000-0000-4000-8000-0000000000e4', 'd1800000-0000-4000-8000-0000000000ea', 'd1800000-0000-4000-8000-0000000000ef']::uuid[]) u;
insert into public.buddy_families (id, space_id, name) values ('d1800000-0000-4000-8000-0000000000f1', 'd1800000-0000-4000-8000-0000000000a1', 'Sabr');
insert into public.buddy_family_members (space_id, family_id, user_id, joined_on)
select 'd1800000-0000-4000-8000-0000000000a1', 'd1800000-0000-4000-8000-0000000000f1', u, '2027-03-01'
  from unnest(array['d1800000-0000-4000-8000-0000000000e1', 'd1800000-0000-4000-8000-0000000000e2',
                    'd1800000-0000-4000-8000-0000000000e3']::uuid[]) u;
insert into public.buddy_pairs (id, space_id, family_id, member_a, member_b, kind, started_on) values
  ('d1800000-0000-4000-8000-0000000000b1', 'd1800000-0000-4000-8000-0000000000a1', 'd1800000-0000-4000-8000-0000000000f1',
   'd1800000-0000-4000-8000-0000000000e1', 'd1800000-0000-4000-8000-0000000000e3', 'buddy', '2027-03-01');
insert into public.support_plans (id, space_id, user_id, mentor_id, started_on) values
  ('d1800000-0000-4000-8000-0000000000d1', 'd1800000-0000-4000-8000-0000000000a1', 'd1800000-0000-4000-8000-0000000000e1',
   'd1800000-0000-4000-8000-0000000000e4', '2027-03-01');
insert into public.files (id, space_id, owner_id, kind, mime, size_bytes, duration_seconds) values
  ('d1800000-0000-4000-8000-0000000000c1', 'd1800000-0000-4000-8000-0000000000a1', 'd1800000-0000-4000-8000-0000000000e1', 'journal_note', 'audio/webm', 1000, 40),
  ('d1800000-0000-4000-8000-0000000000c2', 'd1800000-0000-4000-8000-0000000000a1', 'd1800000-0000-4000-8000-0000000000e1', 'journal_note', 'audio/webm', 1000, 50);

create function pg_temp.act_as(p_user text) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
end $$;
-- The days of u1's entries this reader can see, in order.
create function pg_temp.sees(p_user text) returns text language plpgsql as $$
declare v text;
begin
  perform pg_temp.act_as(p_user);
  select coalesce(string_agg(to_char(day, 'DD'), ',' order by day), '') into v
    from public.journal_entries where user_id = 'd1800000-0000-4000-8000-0000000000e1';
  return v;
end $$;

-- u1 closes four days: private (with a voice note), buddy only (with a voice note), family (the old
-- flag), mentor.
select pg_temp.act_as('d1800000-0000-4000-8000-0000000000e1');
select public.save_journal_entry(jsonb_build_object('space_id', 'd1800000-0000-4000-8000-0000000000a1', 'day', '2027-03-07',
  'client_id', gen_random_uuid(), 'gratitude', 'Fajr', 'voice_file_id', 'd1800000-0000-4000-8000-0000000000c1'));
select public.save_journal_entry(jsonb_build_object('space_id', 'd1800000-0000-4000-8000-0000000000a1', 'day', '2027-03-08',
  'client_id', gen_random_uuid(), 'gratitude', 'Rain', 'voice_file_id', 'd1800000-0000-4000-8000-0000000000c2',
  'share_with', jsonb_build_array('buddy', 'nonsense', 'buddy')));
select public.save_journal_entry(jsonb_build_object('space_id', 'd1800000-0000-4000-8000-0000000000a1', 'day', '2027-03-09',
  'client_id', gen_random_uuid(), 'gratitude', 'Family', 'share_with_family', true));
select public.save_journal_entry(jsonb_build_object('space_id', 'd1800000-0000-4000-8000-0000000000a1', 'day', '2027-03-10',
  'client_id', gen_random_uuid(), 'gratitude', 'Help', 'share_with', jsonb_build_array('mentor')));

select results_eq(
  $$ select to_char(day, 'DD'), share_with, share_with_family from public.journal_entries
      where user_id = 'd1800000-0000-4000-8000-0000000000e1' order by day $$,
  $$ values ('07', '{}'::text[], false), ('08', '{buddy}'::text[], false), ('09', '{family}'::text[], true), ('10', '{mentor}'::text[], false) $$,
  'targets saved as given (unknown ones dropped, no repeats); the old flag still means family');
select is(public.my_gratitude_streak('d1800000-0000-4000-8000-0000000000a1'), 4, 'four days of gratitude in a row');

select is(pg_temp.sees('d1800000-0000-4000-8000-0000000000e1'), '07,08,09,10', 'she sees all her entries');
select is(pg_temp.sees('d1800000-0000-4000-8000-0000000000e3'), '08,09', 'her buddy: the buddy entry and the family one (he is family too)');
select is(pg_temp.sees('d1800000-0000-4000-8000-0000000000e2'), '09', 'the family: only the family entry, not the buddy-only one');
select is(pg_temp.sees('d1800000-0000-4000-8000-0000000000e4'), '10', 'her mentor: only the mentor entry');
select is(pg_temp.sees('d1800000-0000-4000-8000-0000000000ea'), '', 'admins never');
select is(pg_temp.sees('d1800000-0000-4000-8000-0000000000ef'), '', 'other members never');

-- Voice notes follow the entry.
select pg_temp.act_as('d1800000-0000-4000-8000-0000000000e3');
select results_eq($$ select id from public.files where kind = 'journal_note' and owner_id = 'd1800000-0000-4000-8000-0000000000e1' $$,
  $$ values ('d1800000-0000-4000-8000-0000000000c2'::uuid) $$, 'her buddy can play the buddy entry''s voice note, not the private one');
select pg_temp.act_as('d1800000-0000-4000-8000-0000000000e2');
select is((select count(*)::int from public.files where kind = 'journal_note' and owner_id = 'd1800000-0000-4000-8000-0000000000e1'), 0,
  'the family can''t play the buddy-only note');

-- Only the CURRENT buddy and mentor.
reset role;
update public.buddy_pairs set ended_on = '2027-03-10' where id = 'd1800000-0000-4000-8000-0000000000b1';
update public.support_plans set ended_on = '2027-03-10' where id = 'd1800000-0000-4000-8000-0000000000d1';
select is(pg_temp.sees('d1800000-0000-4000-8000-0000000000e3'), '09', 'a former buddy no longer sees buddy entries');
select is(pg_temp.sees('d1800000-0000-4000-8000-0000000000e4'), '', 'a former mentor no longer sees mentor entries');

-- Buddies in another Space don't count (review of #60): a pair in Space 2 shows nothing from Space 1.
reset role;
insert into public.spaces (id, slug, name) values ('d1800000-0000-4000-8000-0000000000a2', 'd18-other', 'Other');
insert into public.memberships (space_id, user_id) values
  ('d1800000-0000-4000-8000-0000000000a2', 'd1800000-0000-4000-8000-0000000000e1'),
  ('d1800000-0000-4000-8000-0000000000a2', 'd1800000-0000-4000-8000-0000000000e3');
insert into public.buddy_families (id, space_id, name) values ('d1800000-0000-4000-8000-0000000000f2', 'd1800000-0000-4000-8000-0000000000a2', 'Elsewhere');
insert into public.buddy_family_members (space_id, family_id, user_id, joined_on)
select 'd1800000-0000-4000-8000-0000000000a2', 'd1800000-0000-4000-8000-0000000000f2', u, '2027-03-01'
  from unnest(array['d1800000-0000-4000-8000-0000000000e1', 'd1800000-0000-4000-8000-0000000000e3']::uuid[]) u;
insert into public.buddy_pairs (space_id, family_id, member_a, member_b, kind, started_on) values
  ('d1800000-0000-4000-8000-0000000000a2', 'd1800000-0000-4000-8000-0000000000f2',
   'd1800000-0000-4000-8000-0000000000e1', 'd1800000-0000-4000-8000-0000000000e3', 'buddy', '2027-03-01');
select is(pg_temp.sees('d1800000-0000-4000-8000-0000000000e3'), '09', 'a buddy pair in another Space doesn''t open buddy entries here');

-- Sharing can be changed: the family entry (the 9th) made private again.
select pg_temp.act_as('d1800000-0000-4000-8000-0000000000e1');
select public.save_journal_entry(jsonb_build_object('space_id', 'd1800000-0000-4000-8000-0000000000a1', 'day', '2027-03-09',
  'client_id', gen_random_uuid(), 'gratitude', 'Family', 'share_with', jsonb_build_array()));
select is((select share_with from public.journal_entries where user_id = 'd1800000-0000-4000-8000-0000000000e1' and day = '2027-03-09'),
  '{}'::text[], 'an entry can be made private again');
select is(pg_temp.sees('d1800000-0000-4000-8000-0000000000e2'), '', 'and the family no longer sees it');

select * from finish();
rollback;
